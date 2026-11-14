import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import type { GraphLink, GraphNode } from '@fusion.dev/helix-core/graph'
import {
  hasLayout,
  hasState,
  mount,
  notYetDefined,
  part,
  registerDom,
  settle,
  slotted,
} from '@fusion.dev/helix-testing/dom'

/** The native button inside a control, which is what a screen reader is on. */
const inner = async (control: Element | null | undefined): Promise<HTMLButtonElement | null> => {
  await (control as { updateComplete?: Promise<unknown> } | null | undefined)?.updateComplete
  return control?.shadowRoot?.querySelector('button') ?? null
}

/**
 * The height the headless tier does not choose, and the list cannot draw only
 * what is in view without.
 */
const LIST = `helix-headless-graph::part(list) {
  block-size: 12rem;
}`

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  const sheet = document.createElement('style')
  sheet.textContent = LIST
  document.head.append(sheet)
})

type Graph = HTMLElement & {
  active: string
  depth?: number | undefined
  drawn(whole?: boolean): void
  links: readonly GraphLink[]
  nodes: readonly GraphNode[]
  ready: boolean
  updateComplete: Promise<boolean>
}

const nodes: GraphNode[] = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Bravo' },
  { id: 'c', label: 'Charlie' },
  { id: 'd', label: 'Delta' },
  { id: 'e', label: 'Echo' },
]
const links: GraphLink[] = [
  { source: 'a', target: 'b' },
  { source: 'c', target: 'a' },
  { source: 'd', target: 'e' },
]

const graph = async (extra = '', notes = nodes, between = links): Promise<Graph> => {
  const host = (await mount(
    `<helix-headless-graph label="Research notes" ${extra}><canvas></canvas></helix-headless-graph>`,
  )) as Graph
  host.nodes = notes
  host.links = between
  await settle(host)
  return host
}

const rows = (host: Graph): HTMLElement[] => [
  ...(host.shadowRoot?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
]
const names = (host: Graph): string[] =>
  rows(host).map((row) => row.querySelector('[part="note-name"]')?.textContent ?? '')
const list = (host: Graph): HTMLElement => part(host, 'list') as HTMLElement
const key = (target: Element, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, key: name }))
}

describe('graph frame', () => {
  test('every control’s glyph is a slot a page fills with its own icon, and the glyph stays where it does not', async () => {
    const host = await graph('controls="pan zoom fullscreen"')
    const plus = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    plus.setAttribute('slot', 'zoom-in-icon')
    host.append(plus)
    await settle(host)
    for (const name of [
      'fullscreen',
      'pan-down',
      'pan-end',
      'pan-start',
      'pan-up',
      'zoom-in',
      'zoom-out',
    ]) {
      expect(part(host, name)?.querySelector(`slot[name="${name}-icon"]`)).not.toBeNull()
    }
    const zoomIn = part(host, 'zoom-in')?.querySelector('slot') as HTMLSlotElement
    expect(zoomIn.assignedElements()).toEqual([plus as Element])
    /* The glyph a slot falls back to is drawn from the icon set. */
    expect(part(host, 'zoom-out')?.querySelector('slot > svg[data-glyph]')).not.toBeNull()
  })

  test('is a named region with a named list of every note', async () => {
    const host = await graph()
    expect(part(host, 'region')?.getAttribute('aria-label')).toBe('Research notes')
    expect(list(host).getAttribute('role')).toBe('listbox')
    expect(list(host).getAttribute('aria-label')).toBe('Notes')
    expect(names(host)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'])
    expect(part(host, 'count')?.textContent).toBe('5 notes')
  })

  test('lists the selected note first, then its links and backlinks, each said', async () => {
    const host = await graph('default-active="a"')
    expect(names(host)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'])
    const [selected, to, from] = rows(host)
    expect(selected?.getAttribute('aria-selected')).toBe('true')
    expect(selected?.getAttribute('part')).toContain('note-selected')
    /* Described by the words drawn beside the name, by reference, which
       every screen reader reads, where `aria-description` is a draft. */
    const said = (row?: HTMLElement): string | undefined =>
      host.shadowRoot?.getElementById(row?.getAttribute('aria-describedby') ?? '')?.textContent ??
      undefined
    expect(said(to)).toBe('Linked from Alpha')
    expect(said(from)).toBe('Links to Alpha')
    expect(to?.hasAttribute('aria-description')).toBe(false)
    expect(to?.getAttribute('part')).toContain('note-linked')
    expect(rows(host)[3]?.hasAttribute('aria-describedby')).toBe(false)
  })

  /* A row could only ever say a note's name. */
  test('noteContent draws each row, and the row is still named by the note', async () => {
    const host = await graph('default-active="a"')
    ;(host as Graph & { noteContent?: (node: GraphNode) => unknown }).noteContent = (node) =>
      `${node.label} (${node.id})`
    await host.updateComplete
    const [selected, to] = rows(host)
    expect(selected?.querySelector('[part="note-name"]')?.textContent).toBe('Alpha (a)')
    expect(selected?.getAttribute('aria-label')).toBe('Alpha')
    expect(to?.getAttribute('aria-describedby')).not.toBeNull()
    const plain = await graph()
    expect(rows(plain)[0]?.hasAttribute('aria-label')).toBe(false)
  })

  test('moves a neighbor ahead of notes that sort before it', async () => {
    const host = await graph('default-active="e"')
    expect(names(host)).toEqual(['Echo', 'Delta', 'Alpha', 'Bravo', 'Charlie'])
  })

  test('a press on a note selects it and says so', async () => {
    const host = await graph()
    const told: string[] = []
    host.addEventListener('helix-activate', (event) => told.push(event.detail.value))
    rows(host)[2]?.click()
    await settle(host)
    expect(host.active).toBe('c')
    expect(told).toEqual(['c'])
    expect(names(host)[0]).toBe('Charlie')
  })

  test('a page that cancels the request keeps the selection where it was', async () => {
    const host = await graph('default-active="a"')
    host.addEventListener('helix-before-activate', (event) => event.preventDefault())
    rows(host)[2]?.click()
    await settle(host)
    expect(host.active).toBe('a')
  })

  test('the arrows move through the list, and Enter selects, without moving the drawing', async () => {
    const host = await graph()
    const panned: unknown[] = []
    host.addEventListener('helix-graph-pan', (event) => panned.push(event.detail))
    key(list(host), 'ArrowDown')
    key(list(host), 'ArrowDown')
    await settle(host)
    const scope = host.shadowRoot as ShadowRoot
    const current = scope.getElementById(list(host).getAttribute('aria-activedescendant') ?? '')
    expect(current?.getAttribute('part')).toContain('note-cursor')
    expect(current?.textContent).toContain('Charlie')
    key(list(host), 'End')
    await settle(host)
    expect(
      scope.getElementById(list(host).getAttribute('aria-activedescendant') ?? '')?.textContent,
    ).toContain('Echo')
    key(list(host), 'Enter')
    await settle(host)
    expect(host.active).toBe('e')
    expect(panned).toEqual([])
  })

  /* The list draws a window of its rows. End and Page Down pointed the active
     descendant at rows that were not drawn, wherever rows were not the 32
     pixels the window guessed, so a screen reader heard nothing. */
  const tall = Object.getOwnPropertyDescriptor(window, 'innerHeight')
  afterEach(() => {
    if (tall) {
      Object.defineProperty(window, 'innerHeight', tall)
    }
  })

  test('the row the keys are on is drawn wherever the window is', async () => {
    /* A page is the rows that fit, less one. happy-dom lays nothing out, so
       the list does not scroll, the window is the room, and a row is the
       32 pixel estimate: eleven fit in 352, and a page is ten. */
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 352 })
    const many = Array.from({ length: 500 }, (_, at) => ({ id: `n${at}`, label: `Note ${at}` }))
    const host = await graph('', many, [])
    const scope = host.shadowRoot as ShadowRoot
    for (const name of ['End', 'Home', 'PageDown', 'PageDown', 'PageDown']) {
      key(list(host), name)
      await settle(host)
      const id = list(host).getAttribute('aria-activedescendant') ?? ''
      expect(scope.getElementById(id)).not.toBeNull()
    }
    if (!hasLayout()) {
      expect(list(host).getAttribute('aria-activedescendant')).toBe('note-30')
    }
    const spacers = ['before', 'after'].map((name) => part(host, name)?.getAttribute('role'))
    expect(spacers).toEqual(['presentation', 'presentation'])
  })

  test('says what it shows as custom states: selected, local, searching and empty', async () => {
    const host = await graph()
    const states = (): string[] =>
      ['empty', 'local', 'searching', 'selected'].filter((name) => hasState(host, name))
    expect(states()).toEqual([])
    host.active = 'a'
    host.depth = 1
    await settle(host)
    expect(states()).toEqual(['local', 'selected'])
    const field = part(host, 'search-field') as HTMLInputElement
    field.value = 'zzz'
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }))
    await settle(host)
    expect(states()).toEqual(['empty', 'local', 'searching', 'selected'])
  })

  test('a letter moves to the next note whose name starts with it', async () => {
    const host = await graph()
    key(list(host), 'd')
    await settle(host)
    const scope = host.shadowRoot as ShadowRoot
    expect(
      scope.getElementById(list(host).getAttribute('aria-activedescendant') ?? '')?.textContent,
    ).toContain('Delta')
  })

  test('the arrows on the frame pan the drawing', async () => {
    const host = await graph()
    const panned: unknown[] = []
    host.addEventListener('helix-graph-pan', (event) => panned.push(event.detail))
    key(part(host, 'region') as HTMLElement, 'ArrowRight')
    expect(panned.length).toBe(1)
  })

  test('the zoom buttons ask the page to zoom', async () => {
    const host = await graph()
    const zoomed: unknown[] = []
    host.addEventListener('helix-graph-zoom', (event) => zoomed.push(event.detail))
    ;(part(host, 'zoom-in') as HTMLElement).click()
    expect(zoomed.length).toBe(1)
  })

  test('says which way the drawing went once it has moved, and nothing before', async () => {
    const host = (await graph()) as Graph & { moved(): void }
    const region = part(host, 'region') as HTMLElement
    const live = () => part(host, 'live')?.textContent
    key(region, 'ArrowRight')
    await settle(host)
    expect(live()).toBe('')
    host.moved()
    await settle(host)
    expect(live()).toBe('Moved right')
    /* The same words again, which a region only reads when its text changes. */
    key(region, 'ArrowRight')
    host.moved()
    await settle(host)
    expect(live()).toBe('Moved right\u00a0')
    key(region, 'ArrowUp')
    host.moved()
    await settle(host)
    expect(live()).toBe('Moved up')
    ;(part(host, 'zoom-out') as HTMLElement).click()
    host.moved()
    await settle(host)
    expect(live()).toBe('Zoomed out')
    key(region, '=')
    host.moved()
    await settle(host)
    expect(live()).toBe('Zoomed in')
    /* A move nobody asked for is not said. */
    host.moved()
    await settle(host)
    expect(live()).toBe('Zoomed in')
  })

  test('a note arriving keeps the keys on the note they were on', async () => {
    const host = await graph()
    const current = () =>
      host.shadowRoot
        ?.getElementById(list(host).getAttribute('aria-activedescendant') ?? '')
        ?.querySelector('[part="note-name"]')?.textContent
    key(list(host), 'ArrowDown')
    key(list(host), 'ArrowDown')
    await settle(host)
    expect(current()).toBe('Charlie')
    host.nodes = [...nodes, { id: 'aa', label: 'Able' }]
    host.links = [...links, { source: 'aa', target: 'b' }]
    await settle(host)
    expect(names(host)[3]).toBe('Charlie')
    expect(current()).toBe('Charlie')
  })

  test('a note taken away leaves the keys on the row that took its place', async () => {
    const host = await graph()
    const current = () =>
      host.shadowRoot
        ?.getElementById(list(host).getAttribute('aria-activedescendant') ?? '')
        ?.querySelector('[part="note-name"]')?.textContent
    key(list(host), 'ArrowDown')
    key(list(host), 'ArrowDown')
    await settle(host)
    host.nodes = nodes.filter((node) => node.id !== 'c')
    await settle(host)
    expect(current()).toBe('Delta')
    host.nodes = nodes.filter((node) => node.id === 'a')
    await settle(host)
    expect(current()).toBe('Alpha')
  })

  test('a selection a reader makes is said, with how many notes the local graph holds', async () => {
    const host = await graph('depth="1"')
    const live = () => part(host, 'live')?.textContent
    /* The first row, whose id the keys stay on once it is selected. */
    key(list(host), 'Enter')
    await settle(host)
    expect(host.active).toBe('a')
    expect(live()).toBe('Alpha, selected. 3 notes')
    /* From the drawing, through the same request `connectGraph` makes. */
    ;(host as Graph & { requestActive(id: string): boolean }).requestActive('d')
    await settle(host)
    expect(live()).toBe('Delta, selected. 2 notes')
    /* A selection the page writes is the page's to say. */
    host.active = 'b'
    await settle(host)
    expect(live()).toBe('Delta, selected. 2 notes')
  })

  test('a new selection still reads the list from its top', async () => {
    const host = await graph()
    key(list(host), 'End')
    await settle(host)
    host.active = 'c'
    await settle(host)
    expect(list(host).getAttribute('aria-activedescendant')).toBe('note-0')
    expect(names(host)[0]).toBe('Charlie')
  })

  test('a search keeps the notes whose names hold it, and says how many', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    field.value = 'ha'
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }))
    await settle(host)
    expect(names(host)).toEqual(['Alpha', 'Charlie'])
    expect(part(host, 'count')?.textContent).toBe('2 notes')
    expect(part(host, 'live')?.textContent).toBe('2 notes')
  })

  test('Escape empties a search, and the list holds every note again', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    field.value = 'ha'
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }))
    await settle(host)
    key(field, 'Escape')
    await settle(host)
    expect(field.value).toBe('')
    expect(names(host).length).toBe(5)
  })

  test('the search field is a combobox over the list, and the frame keeps its keys', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    const panned: unknown[] = []
    host.addEventListener('helix-graph-pan', (event) => panned.push(event.detail))
    expect(field.getAttribute('role')).toBe('combobox')
    expect(field.getAttribute('aria-autocomplete')).toBe('list')
    expect(field.getAttribute('aria-controls')).toBe(list(host).id)
    expect(field.getAttribute('aria-expanded')).toBe('true')
    expect(field.hasAttribute('aria-activedescendant')).toBe(false)
    field.focus()
    key(field, 'ArrowDown')
    await settle(host)
    expect(field.getAttribute('aria-activedescendant')).toBe('note-0')
    key(field, 'ArrowDown')
    await settle(host)
    /* The focus stays in the field, which names the note the keys are on. */
    expect(host.shadowRoot?.activeElement).toBe(field)
    expect(field.getAttribute('aria-activedescendant')).toBe('note-1')
    expect(host.shadowRoot?.getElementById('note-1')?.textContent).toContain('Bravo')
    key(field, 'ArrowLeft')
    await settle(host)
    expect(field.hasAttribute('aria-activedescendant')).toBe(false)
    expect(panned).toEqual([])
  })

  test('Up in the search starts on the last note, and Enter selects the note the keys are on', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    key(field, 'ArrowUp')
    await settle(host)
    expect(field.getAttribute('aria-activedescendant')).toBe('note-4')
    key(field, 'Enter')
    await settle(host)
    expect(host.active).toBe('e')
    expect(names(host)[0]).toBe('Echo')
  })

  test('typing and Escape let go of the note, and a second Escape empties the search', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    key(field, 'ArrowDown')
    await settle(host)
    field.value = 'a'
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }))
    await settle(host)
    expect(field.hasAttribute('aria-activedescendant')).toBe(false)
    key(field, 'ArrowDown')
    await settle(host)
    expect(field.getAttribute('aria-activedescendant')).toBe('note-0')
    key(field, 'Escape')
    await settle(host)
    expect(field.hasAttribute('aria-activedescendant')).toBe(false)
    expect(field.value).toBe('a')
    key(field, 'Escape')
    await settle(host)
    expect(field.value).toBe('')
  })

  test('the field says it controls nothing open while the list holds no notes', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    field.value = 'zz'
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }))
    await settle(host)
    expect(field.getAttribute('aria-expanded')).toBe('false')
    key(field, 'ArrowDown')
    await settle(host)
    expect(field.hasAttribute('aria-activedescendant')).toBe(false)
  })

  test('depth keeps the notes near the selected one, and shows every note without it', async () => {
    const host = await graph('default-active="a" depth="1"')
    expect(names(host)).toEqual(['Alpha', 'Bravo', 'Charlie'])
    host.depth = undefined
    await settle(host)
    expect(names(host).length).toBe(5)
  })

  test('legend names each group in the order of its name, pressed while its notes are shown', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
      { group: 'work', id: 'c', label: 'Charlie', tone: 'danger' },
      { group: 'alerts', id: 'd', label: 'Delta', tone: 'danger' },
      { id: 'e', label: 'Echo' },
    ]
    const host = await graph('legend', grouped)
    const legend = part(host, 'legend') as HTMLElement
    expect(legend.getAttribute('role')).toBe('toolbar')
    expect(legend.getAttribute('aria-label')).toBe('Groups')
    const items = [...legend.querySelectorAll('button')]
    expect(items.map((item) => item.textContent?.trim())).toEqual(['alerts', 'home', 'work'])
    expect(items.every((item) => item.getAttribute('aria-pressed') === 'true')).toBe(true)
    /* A tone every note in the group shares, which the drawing colors them by. */
    expect(items.map((item) => item.dataset.tone)).toEqual(['danger', undefined, undefined])
  })

  test('the legend marks the group a renderer has moved in on as current', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
    ]
    const host = (await graph('legend', grouped)) as Graph & { focusedGroup?: string | undefined }
    const item = (name: string) =>
      [...(part(host, 'legend')?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent?.trim() === name,
      )
    expect(item('work')?.hasAttribute('aria-current')).toBe(false)
    host.focusedGroup = 'work'
    await settle(host)
    expect(item('work')?.getAttribute('aria-current')).toBe('true')
    expect(item('work')?.getAttribute('part')).toBe('legend-item legend-item-focused')
    expect(item('home')?.hasAttribute('aria-current')).toBe(false)
    host.focusedGroup = undefined
    await settle(host)
    expect(item('work')?.hasAttribute('aria-current')).toBe(false)
  })

  test('the list holds only the group a renderer has moved in on, and the drawing keeps every note', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
      { group: 'work', id: 'c', label: 'Charlie' },
    ]
    const host = (await graph('legend', grouped)) as Graph & {
      focusedGroup?: string | undefined
      shown?: ReadonlySet<string>
    }
    host.focusedGroup = 'work'
    await settle(host)
    expect(names(host)).toEqual(['Alpha', 'Charlie'])
    expect(host.shown).toBeUndefined()
    host.focusedGroup = undefined
    await settle(host)
    expect(names(host)).toEqual(['Alpha', 'Bravo', 'Charlie'])
  })

  test('a focused list keeps the selected note’s links from other groups', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
      { group: 'work', id: 'c', label: 'Charlie' },
      { group: 'home', id: 'd', label: 'Delta' },
    ]
    const host = (await graph('legend', grouped, [{ source: 'a', target: 'b' }])) as Graph & {
      focusedGroup?: string | undefined
    }
    host.focusedGroup = 'work'
    host.active = 'a'
    await settle(host)
    expect([...names(host)].sort()).toEqual(['Alpha', 'Bravo', 'Charlie'])
  })

  test('groupOrder lists its groups first, each keeping its palette slot', async () => {
    const grouped: GraphNode[] = [
      { group: 'site', id: 'a', label: 'Alpha' },
      { group: 'Organization', id: 'b', label: 'Bravo' },
      { group: 'billing', id: 'c', label: 'Charlie' },
    ]
    const host = (await graph('legend', grouped)) as Graph & { groupOrder: readonly string[] }
    const legend = () =>
      [...(part(host, 'legend')?.querySelectorAll('[part~="legend-item"]') ?? [])].map(
        (item) => `${item.textContent?.trim()}:${item.getAttribute('data-series')}`,
      )
    expect(legend()).toEqual(['Organization:1', 'billing:2', 'site:3'])
    host.groupOrder = ['site']
    await settle(host)
    expect(legend()).toEqual(['site:3', 'Organization:1', 'billing:2'])
  })

  test('a press on a group hides its notes from the list and the drawing, and says so first', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
      { group: 'work', id: 'c', label: 'Charlie' },
      { id: 'd', label: 'Delta' },
    ]
    const host = (await graph('legend', grouped)) as Graph & {
      hiddenGroups: readonly string[]
      shown?: ReadonlySet<string>
    }
    const told: (readonly string[])[] = []
    host.addEventListener('helix-before-graph-filter', (event) => told.push(event.detail.hidden))
    const after: string[] = []
    host.addEventListener('helix-graph-filter', (event) =>
      after.push(`${event.detail.hidden.join(',')}@${host.hiddenGroups.join(',')}`),
    )
    const work = () =>
      [...(part(host, 'legend')?.querySelectorAll('button') ?? [])].find(
        (item) => item.textContent?.trim() === 'work',
      )
    work()?.click()
    await settle(host)
    expect(told).toEqual([['work']])
    expect(after).toEqual(['work@work'])
    expect(host.hiddenGroups).toEqual(['work'])
    expect(names(host)).toEqual(['Bravo', 'Delta'])
    expect([...(host.shown ?? [])].sort()).toEqual(['b', 'd'])
    expect(work()?.getAttribute('aria-pressed')).toBe('false')
    expect(work()?.getAttribute('part')).toBe('legend-item legend-item-hidden')
    /* How many notes are left, which the list no longer says on its own. */
    expect(part(host, 'live')?.textContent).toBe('2 notes')
    work()?.click()
    await settle(host)
    expect(host.hiddenGroups).toEqual([])
    expect(names(host).length).toBe(4)
    expect(part(host, 'live')?.textContent).toBe('4 notes')
  })

  test('the legend is one tab stop, and the arrows, Home, End and letters move along it without panning', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
      { group: 'alerts', id: 'c', label: 'Charlie' },
    ]
    const host = await graph('legend', grouped)
    const panned: unknown[] = []
    host.addEventListener('helix-graph-pan', (event) => panned.push(event))
    const items = (): HTMLButtonElement[] => [
      ...(part(host, 'legend') as HTMLElement).querySelectorAll('button'),
    ]
    const stops = (): string[] => items().map((item) => item.getAttribute('tabindex') ?? '')
    const focused = (): string => host.shadowRoot?.activeElement?.textContent?.trim() ?? ''
    expect(stops()).toEqual(['0', '-1', '-1'])
    items()[0]?.focus()
    key(items()[0] as HTMLElement, 'ArrowRight')
    await settle(host)
    expect(focused()).toBe('home')
    expect(stops()).toEqual(['-1', '0', '-1'])
    key(items()[1] as HTMLElement, 'End')
    await settle(host)
    expect(focused()).toBe('work')
    key(items()[2] as HTMLElement, 'ArrowRight')
    await settle(host)
    expect(focused()).toBe('alerts')
    key(items()[0] as HTMLElement, 'h')
    await settle(host)
    expect(focused()).toBe('home')
    expect(panned).toEqual([])
  })

  test('a page that cancels the filter keeps every group as it was', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a' },
      { group: 'home', id: 'b' },
    ]
    const host = (await graph('legend', grouped)) as Graph & { hiddenGroups: readonly string[] }
    host.addEventListener('helix-before-graph-filter', (event) => event.preventDefault())
    part(host, 'legend')?.querySelector('button')?.click()
    await settle(host)
    expect(host.hiddenGroups).toEqual([])
    expect(names(host).length).toBe(2)
  })

  test('draws no legend for one group, or without legend', async () => {
    const one = await graph('legend', [{ group: 'work', id: 'a' }, { id: 'b' }])
    expect(part(one, 'legend')).toBeNull()
    const off = await graph('', [
      { group: 'work', id: 'a' },
      { group: 'home', id: 'b' },
    ])
    expect(part(off, 'legend')).toBeNull()
  })

  test('no-panel leaves the search and the list out, behind a button that opens them', async () => {
    const host = await graph('no-panel')
    const panel = part(host, 'panel') as HTMLElement
    const toggle = part(host, 'notes-toggle') as HTMLButtonElement
    expect(panel.hidden).toBe(true)
    expect((await inner(toggle))?.getAttribute('aria-label')).toBe('Notes')
    expect((await inner(toggle))?.getAttribute('aria-expanded')).toBe('false')
    expect(host.shadowRoot?.getElementById(toggle.getAttribute('aria-controls') ?? '')).toBe(panel)
    toggle.click()
    await settle(host)
    expect(panel.hidden).toBe(false)
    expect((await inner(toggle))?.getAttribute('aria-expanded')).toBe('true')
    expect(hasState(host, 'panel-open')).toBe(true)
    expect(host.shadowRoot?.activeElement).toBe(part(host, 'search-field'))
    key(part(host, 'search-field') as HTMLElement, 'Escape')
    await settle(host)
    expect(panel.hidden).toBe(true)
    expect(hasState(host, 'panel-open')).toBe(false)
    expect(host.shadowRoot?.activeElement).toBe(toggle)
  })

  test('without no-panel the list is beside the drawing and there is no button for it', async () => {
    const host = await graph()
    expect((part(host, 'panel') as HTMLElement).hidden).toBe(false)
    expect(part(host, 'notes-toggle')).toBeNull()
  })

  test('depth keeps nothing out once the selected note is taken away', async () => {
    const host = await graph('default-active="a" depth="1"')
    host.nodes = host.nodes.filter((node) => node.id !== 'a')
    await settle(host)
    expect(names(host).length).toBe(4)
  })

  test('cooperative: a plain wheel over the drawing is the page’s, and the frame says how to zoom', async () => {
    const host = await graph('gestures="cooperative"')
    const wheel = new WheelEvent('wheel', { bubbles: true, composed: true, deltaY: 40 })
    host.querySelector('canvas')?.dispatchEvent(wheel)
    await host.updateComplete
    const shown = part(host, 'gesture-hint') as HTMLElement
    expect(shown.hidden).toBe(false)
    expect(shown.textContent).toMatch(/^Use (Ctrl|⌘) and scroll to zoom the graph$/)
    expect((host as Graph & { gestureMode: string }).gestureMode).toBe('cooperative')
  })

  test('activate: the renderer takes nothing until the drawing is pressed, and a press on the list does not count', async () => {
    const host = (await graph('gestures="activate"')) as Graph & { gestureMode: string }
    const press = (on: Element): void => {
      on.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    }
    expect(host.gestureMode).toBe('off')
    press(rows(host)[0] as HTMLElement)
    await host.updateComplete
    expect(host.gestureMode).toBe('off')
    press(host.querySelector('canvas') as HTMLCanvasElement)
    await host.updateComplete
    expect(host.gestureMode).toBe('free')
    expect(hasState(host, 'using')).toBe(true)
  })

  test('says it is drawn once, and again only after it was not', async () => {
    const host = await graph()
    let told = 0
    host.addEventListener('helix-graph-ready', () => told++)
    expect(host.ready).toBe(false)
    host.drawn()
    host.drawn()
    expect(told).toBe(1)
    expect(host.ready).toBe(true)
    expect(hasState(host, 'ready')).toBe(true)
    host.drawn(false)
    expect(hasState(host, 'ready')).toBe(false)
    host.drawn()
    expect(told).toBe(2)
  })

  test('draws a bounded number of rows however many notes there are', async () => {
    const many = Array.from({ length: 10000 }, (_, at) => ({ id: `n${at}`, label: `Note ${at}` }))
    const host = await graph('', many, [])
    expect(rows(host).length).toBeGreaterThan(0)
    expect(rows(host).length).toBeLessThan(100)
    expect(rows(host)[0]?.getAttribute('aria-setsize')).toBe('10000')
    expect(part(host, 'count')?.textContent).toBe('10,000 notes')
  })
})

/**
 * What the console was warned while `markup` mounted and settled. The
 * warning is in development builds only: `test:dom` passes
 * `--conditions helix-development`, which core's `#audit-name` reads.
 */
const warnedOn = async (markup: string): Promise<string[]> => {
  const warnings: string[] = []
  const original = console.warn
  console.warn = (message: string) => warnings.push(message)
  try {
    await mount(markup)
    await new Promise((done) => setTimeout(done, 5))
  } finally {
    console.warn = original
  }
  return warnings
}

describe('a graph with no name', () => {
  test('is reported once, by its tag', async () => {
    const warnings = (await warnedOn('<helix-headless-graph></helix-headless-graph>')).filter(
      (warning) => warning.includes('accessible name'),
    )
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('<helix-headless-graph> has no accessible name')
  })

  test('and one named by `label` or `aria-label` is not', async () => {
    for (const markup of [
      '<helix-headless-graph label="Research notes"></helix-headless-graph>',
      '<helix-headless-graph aria-label="Research notes"></helix-headless-graph>',
    ]) {
      const warnings = await warnedOn(markup)
      expect([
        markup,
        ...warnings.filter((warning) => warning.includes('accessible name')),
      ]).toEqual([markup])
    }
  })
})

describe('the events a graph sends', () => {
  /* The names Graph keeps, which follow Map's. A rename fails here before it
     reaches a page listening for the old name. */
  test('keep their names, and only the requests and news for a page leave the frame', async () => {
    const grouped: GraphNode[] = [
      { group: 'work', id: 'a', label: 'Alpha' },
      { group: 'home', id: 'b', label: 'Bravo' },
    ]
    const host = (await graph('legend', grouped)) as Graph & {
      laidOut(positions: Record<string, { x: number; y: number }>): void
      signal(from: string, to: string): void
    }
    const sent: [string, boolean, boolean, boolean][] = []
    const kinds = [
      'helix-before-graph-filter',
      'helix-graph-layout',
      'helix-graph-pan',
      'helix-graph-part-change',
      'helix-graph-ready',
      'helix-graph-signal',
      'helix-graph-zoom',
    ]
    for (const name of kinds) {
      host.addEventListener(name, (event) => {
        sent.push([event.type, event.bubbles, event.composed, event.cancelable])
        event.preventDefault()
      })
    }
    part(host, 'legend')?.querySelector('button')?.click()
    host.laidOut({ a: { x: 0, y: 0 } })
    key(part(host, 'region') as HTMLElement, 'ArrowRight')
    host.links = []
    await settle(host)
    host.drawn()
    host.signal('a', 'b')
    ;(part(host, 'zoom-in') as HTMLElement).click()
    expect(sent).toEqual([
      ['helix-before-graph-filter', true, true, true],
      ['helix-graph-layout', true, true, false],
      ['helix-graph-pan', true, true, false],
      ['helix-graph-part-change', false, false, false],
      ['helix-graph-ready', true, true, false],
      ['helix-graph-signal', false, false, false],
      ['helix-graph-zoom', true, true, false],
    ])
  })
})

describe('a list with no notes', () => {
  /* A search that found nothing left an empty box under the field, with the
     count the only word on it. */
  test('says so in the panel, in words a page can replace, and not in the listbox', async () => {
    const host = (await graph()) as Graph & { query: string }
    expect(part(host, 'empty')).toBeNull()
    const field = part(host, 'search-field') as HTMLInputElement
    field.value = 'nothing at all'
    field.dispatchEvent(new Event('input'))
    await settle(host)
    const empty = part(host, 'empty') as HTMLElement
    expect(empty.textContent?.trim()).toBe('No notes')
    expect(empty.querySelector('slot[name="empty"]')).not.toBeNull()
    expect(list(host).contains(empty)).toBe(false)
    expect(rows(host)).toHaveLength(0)
  })

  /* A graph whose notes were still on their way said it had none. */
  test('says it is loading in place of empty, and the list is busy, while loading is set', async () => {
    const host = (await graph('loading', [], [])) as Graph & { loading: boolean }
    expect(part(host, 'loading')?.textContent?.trim()).toBe('Loading notes')
    expect(part(host, 'empty')).toBeNull()
    expect(list(host).getAttribute('aria-busy')).toBe('true')
    expect(hasState(host, 'loading')).toBe(true)
    host.loading = false
    await host.updateComplete
    expect(part(host, 'loading')).toBeNull()
    expect(part(host, 'empty')).not.toBeNull()
    expect(list(host).hasAttribute('aria-busy')).toBe(false)
  })

  /* The frame's keys pan and zoom, which are its commands. The list's arrows
     are a listbox's own moves, which `aria-keyshortcuts` is not for, and its
     walk along the links is a command of its own. */
  test('lists its pan and zoom keys on the frame, and only the walk on the list', async () => {
    const host = await graph()
    expect(part(host, 'region')?.getAttribute('aria-keyshortcuts')).toContain('Plus')
    expect(list(host).getAttribute('aria-keyshortcuts')?.split(' ')).toEqual([
      'Alt+ArrowRight',
      'Alt+ArrowLeft',
      'Alt+ArrowDown',
      'Alt+ArrowUp',
    ])
  })
})

/* The guide's order: the frame is in the page, the import defines it, and the
   page makes its renderer in the box on the next line, with no await between.
   A renderer measures its box as it is made, and Sigma throws on one with no
   width. */
describe('a graph defined after its markup', () => {
  test('slots the box for the renderer as it is defined, so the box has a size in the same turn', () => {
    const late = notYetDefined('helix-headless-graph')
    Object.assign(late.element, { label: 'Research notes' })
    const box = document.createElement('div')
    box.style.blockSize = '200px'
    late.element.append(box)
    document.body.replaceChildren(late.element)
    late.define()
    expect(slotted(late.element).includes(box)).toBe(true)
    if (hasLayout()) {
      expect(box.getBoundingClientRect().width).toBeGreaterThan(0)
      expect(box.getBoundingClientRect().height).toBe(200)
    }
  })
})

/* A screen reader called the frame a group, which says nothing of what is in
   it. A named one is called by what it is. */
describe('what a screen reader calls a graph', () => {
  test('is the graph word, where it has a name, and the role alone where it does not', async () => {
    const named = (await mount(
      '<helix-headless-graph label="Release plan"></helix-headless-graph>',
    )) as HTMLElement & { updateComplete: Promise<boolean> }
    await named.updateComplete
    expect(part(named, 'region')?.getAttribute('aria-roledescription')).toBe('graph')
    const unnamed = (await mount(
      '<helix-headless-graph></helix-headless-graph>',
    )) as HTMLElement & {
      updateComplete: Promise<boolean>
    }
    await unnamed.updateComplete
    expect(part(unnamed, 'region')?.hasAttribute('aria-roledescription')).toBe(false)
  })
})

/* The list was the only keyboard path through the notes, in the order of
   their names, so a reader could not follow the lines the drawing shows. */
describe('a walk along the links', () => {
  const alt = (target: Element, name: string): void => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { altKey: true, bubbles: true, composed: true, key: name }),
    )
  }
  const live = (host: Graph): string => (part(host, 'live')?.textContent ?? '').trim()
  const on = (host: Graph): string =>
    host.shadowRoot
      ?.getElementById(list(host).getAttribute('aria-activedescendant') ?? '')
      ?.querySelector('[part="note-name"]')?.textContent ?? ''

  test('follows a link from the note the keys are on, and says how it stands', async () => {
    const host = await graph()
    list(host).focus()
    alt(list(host), 'ArrowRight')
    await settle(host)
    expect(on(host)).toBe('Bravo')
    expect(live(host)).toBe('Bravo. Linked from Alpha. 1 of 2')
  })

  test('moves among the links of the note the step came from, wrapping, and goes back', async () => {
    const host = await graph()
    list(host).focus()
    alt(list(host), 'ArrowRight')
    alt(list(host), 'ArrowDown')
    await settle(host)
    expect(on(host)).toBe('Charlie')
    expect(live(host)).toBe('Charlie. Links to Alpha. 2 of 2')
    alt(list(host), 'ArrowDown')
    await settle(host)
    expect(on(host)).toBe('Bravo')
    alt(list(host), 'ArrowUp')
    await settle(host)
    expect(on(host)).toBe('Charlie')
    alt(list(host), 'ArrowLeft')
    await settle(host)
    expect(on(host)).toBe('Alpha')
    expect(live(host)).toBe('Alpha. 2 links')
  })

  test('steps on from the note it reached, and back along the way it came', async () => {
    const host = await graph()
    list(host).focus()
    key(list(host), 'End')
    alt(list(host), 'ArrowRight')
    await settle(host)
    expect(on(host)).toBe('Delta')
    expect(live(host)).toBe('Delta. Links to Echo. 1 of 1')
    alt(list(host), 'ArrowRight')
    await settle(host)
    expect(on(host)).toBe('Echo')
    alt(list(host), 'ArrowLeft')
    alt(list(host), 'ArrowLeft')
    await settle(host)
    expect(on(host)).toBe('Echo')
  })

  test('says a note has no links, and stays on it', async () => {
    const host = await graph('', [...nodes, { id: 'f', label: 'Foxtrot' }])
    list(host).focus()
    key(list(host), 'End')
    alt(list(host), 'ArrowRight')
    await settle(host)
    expect(on(host)).toBe('Foxtrot')
    expect(live(host)).toBe('Foxtrot. No links')
  })

  test('follows with Alt+Left on a right-to-left page', async () => {
    const host = await graph('dir="rtl"')
    list(host).focus()
    alt(list(host), 'ArrowLeft')
    await settle(host)
    expect(on(host)).toBe('Bravo')
  })

  test('walks from the search field once its keys are on a note', async () => {
    const host = await graph()
    const field = part(host, 'search-field') as HTMLInputElement
    key(field, 'ArrowDown')
    alt(field, 'ArrowRight')
    await settle(host)
    expect(field.getAttribute('aria-activedescendant')).toBe('note-1')
    expect(live(host)).toBe('Bravo. Linked from Alpha. 1 of 2')
  })

  test('tells the drawing which note the keys are on, and that a walk reached it', async () => {
    const host = (await graph()) as Graph & {
      keyed?: { id: string; walked: boolean } | undefined
    }
    const told: string[] = []
    host.addEventListener('helix-graph-part-change', (event) =>
      told.push((event as CustomEvent<{ kind: string }>).detail.kind),
    )
    expect(host.keyed).toBeUndefined()
    list(host).focus()
    await settle(host)
    expect(host.keyed).toEqual({ id: 'a', walked: false })
    expect(told).toEqual(['focus'])
    alt(list(host), 'ArrowRight')
    await settle(host)
    expect(host.keyed).toEqual({ id: 'b', walked: true })
    key(list(host), 'ArrowDown')
    await settle(host)
    expect(host.keyed).toEqual({ id: 'c', walked: false })
    list(host).blur()
    await settle(host)
    expect(host.keyed).toBeUndefined()
    expect(told).toEqual(['focus', 'focus', 'focus', 'focus'])
  })
})
