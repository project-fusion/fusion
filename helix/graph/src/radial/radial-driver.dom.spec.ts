import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { mostArguments } from '@fusion.dev/helix-testing/most-arguments'
import type { GraphLooks, NodeLook } from '../connect-graph/looks.js'

let radialDriver: typeof import('./radial-driver.js').radialDriver
let rowsOf: typeof import('./radial-driver.js').rowsOf

beforeAll(async () => {
  registerDom()
  ;({ radialDriver, rowsOf } = await import('./radial-driver.js'))
})

/* The drawing, after the connector has handed the driver a graph and its
 * groups. The layout is held by `geometry.pure.spec.ts`; what is here is what
 * the driver writes into the page and how it answers the frame. */

const looksOf = (
  over: Partial<Record<string, Partial<NodeLook>>> = {},
  raised: string[] = [],
): GraphLooks => ({
  colorOf: () => 'rgb(40, 120, 200)',
  font: 'Inter',
  ground: 'rgb(250, 250, 250)',
  ink: 'rgb(10, 10, 10)',
  link: (source, target) => ({
    color: 'rgb(0, 0, 255)',
    hidden: false,
    raised: raised.includes(source) || raised.includes(target),
  }),
  node: (id) => ({
    color: 'rgb(40, 120, 200)',
    glow: 0,
    hidden: false,
    label: 'room',
    raised: false,
    selected: false,
    ...over[id],
  }),
  overlay: 'rgb(255, 255, 255)',
  quiet: 'rgb(90, 90, 90)',
})

const nodes = [
  { id: 'trust', label: 'Only a person raises trust', size: 2, x: 0, y: 0 },
  { id: 'hosted', label: 'Hosted team memory', size: 2, x: 0, y: 0 },
  { id: 'border', label: 'Light borders match Helix', size: 1, x: 0, y: 0 },
  { id: 'free', label: 'Free AI is $0.20 a day', size: 1, x: 0, y: 0 },
]

const links = [
  { source: 'trust', target: 'hosted' },
  { source: 'hosted', target: 'border' },
]

const groups = [
  { color: 'rgb(10, 10, 10)', faded: false, ids: ['free'], name: 'Company' },
  { color: 'rgb(200, 60, 60)', faded: false, ids: ['trust', 'hosted'], name: 'Cortex' },
  { color: 'rgb(60, 60, 200)', faded: false, ids: ['border'], name: 'Helix' },
]

const drawn = (over: Partial<Record<string, Partial<NodeLook>>> = {}, raised: string[] = []) => {
  const box = document.createElement('div')
  /* The size of a drawing on a page. In a browser a box with no size is the
     page's width and an SVG's 150 tall, where three pills on the ring do
     touch, and the driver rightly draws two as dots. */
  box.style.cssText = 'width: 640px; height: 480px'
  document.body.append(box)
  const driver = radialDriver(box, { center: 'Company' })
  driver.groups?.(groups)
  driver.draw({ links, nodes })
  driver.look(looksOf(over, raised))
  const svg = box.querySelector('svg') as SVGSVGElement
  const layer = (name: string) => svg.querySelector(`[data-layer="${name}"]`) as SVGGElement
  return { box, driver, layer, svg }
}

/** A press and its release, with no move between. */
const press = (target: Element | null | undefined) => {
  target?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
  target?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
}

describe('radialDriver', () => {
  /* What a reduced motion reset writes. The property stays at `all`, so a size
     set on the measuring text had not arrived when it was read. Only a browser
     measures, so elsewhere both are the estimate. */
  test('a hub is as wide as its name where the page gives everything a short transition', () => {
    const widths = () => {
      const { box, svg } = drawn()
      const out = [...svg.querySelectorAll('[data-hub] rect')].map((rect) =>
        Number(rect.getAttribute('width')),
      )
      box.remove()
      return out
    }
    const plain = widths()
    const sheet = document.createElement('style')
    sheet.textContent = '* { transition-duration: 0.01ms !important; }'
    document.head.append(sheet)
    const reduced = widths()
    sheet.remove()
    expect(plain.length).toBe(3)
    expect(reduced).toEqual(plain)
  })

  test('draws an SVG in the box, hidden from a reader, who reads the frame’s list', () => {
    const { svg } = drawn()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('viewBox')?.split(' ')).toHaveLength(4)
  })

  test('its words keep their own spacing, whatever the page sets', () => {
    const { svg } = drawn()
    expect(svg.getAttribute('letter-spacing')).toBe('normal')
    expect(svg.getAttribute('word-spacing')).toBe('normal')
  })

  test('draws a hub for each group with how many notes it holds, and the center group’s in the middle', () => {
    const { layer } = drawn()
    const hubs = [...layer('hubs').querySelectorAll('[data-hub]')]
    expect(hubs.map((hub) => hub.getAttribute('data-hub')).sort()).toEqual([
      'Company',
      'Cortex',
      'Helix',
    ])
    const cortex = hubs.find((hub) => hub.getAttribute('data-hub') === 'Cortex')
    expect(cortex?.querySelector('[data-count]')?.textContent).toBe('2')
    expect(cortex?.querySelector('text')?.textContent).toContain('Cortex')
    const company = hubs
      .find((hub) => hub.getAttribute('data-hub') === 'Company')
      ?.querySelector('rect')
    const middle = Number(company?.getAttribute('x')) + Number(company?.getAttribute('width')) / 2
    expect(middle).toBeCloseTo(0)
  })

  test('lays its notes out itself, whatever place they came with, each joined to its hub by a spoke', () => {
    const { layer } = drawn()
    const dots = [...layer('notes').querySelectorAll('[data-id]')]
    expect(dots).toHaveLength(4)
    const trust = dots
      .find((dot) => dot.getAttribute('data-id') === 'trust')
      ?.querySelectorAll('circle')[1]
    /* Cortex is the first group on the ring, straight up, so its notes sit above the middle. */
    expect(Number(trust?.getAttribute('cy'))).toBeLessThan(0)
    /* A spoke for each note, and one from the middle to each hub on the ring. */
    expect(layer('spokes').querySelectorAll('line')).toHaveLength(6)
  })

  test('draws no links at rest, and the selection’s links when a note is selected', () => {
    const rest = drawn()
    expect(rest.layer('links').children).toHaveLength(0)
    const selected = drawn({ hosted: { selected: true } }, ['hosted'])
    const paths = selected.layer('links').querySelectorAll('path')
    /* Two links, each a halo of the ground under the line. */
    expect(paths).toHaveLength(4)
    expect(paths[0]?.getAttribute('d')).toBe(paths[1]?.getAttribute('d'))
    expect(Number(paths[0]?.getAttribute('stroke-width'))).toBeGreaterThan(
      Number(paths[1]?.getAttribute('stroke-width')),
    )
    /* Each is a curve, bowed clear of its hub. */
    expect(paths[1]?.getAttribute('d')).toContain('C')
  })

  test('rings the selected note in the page’s ink and names it', () => {
    const { layer } = drawn({ trust: { label: 'always', selected: true } })
    const dot = layer('notes').querySelector('[data-id="trust"]')
    expect(dot?.querySelector('circle[stroke="rgb(10, 10, 10)"]')).not.toBeNull()
    expect(layer('names').textContent).toContain('Only a person raises trust')
  })

  test('rings the selected note in the looks’ mark, where they give one, as the ink palette does', () => {
    const { driver, layer } = drawn({ trust: { label: 'always', selected: true } })
    driver.look({
      ...looksOf({ trust: { label: 'always', selected: true } }),
      mark: 'rgb(0, 90, 220)',
    })
    const dot = layer('notes').querySelector('[data-id="trust"]')
    expect(dot?.querySelector('circle[stroke="rgb(0, 90, 220)"][fill="none"]')).not.toBeNull()
    expect(dot?.querySelector('circle[stroke="rgb(10, 10, 10)"][fill="none"]')).toBeNull()
  })

  test('draws each name with a halo of the ground behind its glyphs, and no plate round it', () => {
    const { layer } = drawn({ trust: { label: 'always', selected: true } })
    const names = [...layer('names').querySelectorAll('text')]
    expect(names.length).toBeGreaterThan(0)
    /* No box of the ground shows round a name on a glass or transparent frame. */
    expect(layer('names').querySelector('rect')).toBeNull()
    for (const name of names) {
      expect(name.getAttribute('stroke')).toBe('rgb(250, 250, 250)')
      expect(Number(name.getAttribute('stroke-width'))).toBeGreaterThan(0)
    }
    expect(layer('names').getAttribute('paint-order')).toBe('stroke')
  })

  test('tells the frame a press on a note, and moves in on a group pressed at its hub', () => {
    const { driver, layer } = drawn()
    const pressed: (string | undefined)[] = []
    driver.onPress?.((id) => pressed.push(id))
    press(layer('notes').querySelector('[data-id="border"] circle'))
    expect(pressed).toEqual(['border'])
    press(layer('hubs').querySelector('[data-hub="Cortex"] rect'))
    expect(driver.focused()).toBe('Cortex')
    /* The hub of the group in view takes its color, and pressing it again goes back to the ring. */
    expect(layer('hubs').querySelector('[data-hub="Cortex"] rect')?.getAttribute('fill')).toBe(
      'rgb(200, 60, 60)',
    )
    press(layer('hubs').querySelector('[data-hub="Cortex"] rect'))
    expect(driver.focused()).toBeUndefined()
  })

  test('in a focused group, a press on a name selects its note', () => {
    const { driver, layer } = drawn()
    const pressed: (string | undefined)[] = []
    driver.onPress?.((id) => pressed.push(id))
    driver.focus('Cortex', false)
    press(layer('names').querySelector('[data-id="hosted"]'))
    expect(pressed).toEqual(['hosted'])
  })

  test('with cooperative gestures, a finger taps a group open and its drag moves nothing', () => {
    const { driver, layer, svg } = drawn()
    driver.gestures?.('cooperative')
    const touch = (kind: string, target: Element | null, x = 0): void => {
      target?.dispatchEvent(
        new PointerEvent(kind, {
          bubbles: true,
          button: 0,
          clientX: x,
          pointerId: 1,
          pointerType: 'touch',
        }),
      )
    }
    const hub = () => layer('hubs').querySelector('[data-hub="Cortex"] rect')
    const before = svg.innerHTML
    touch('pointerdown', svg)
    touch('pointermove', svg, 60)
    touch('pointerup', svg, 60)
    expect(svg.innerHTML).toBe(before)
    touch('pointerdown', hub())
    touch('pointermove', hub(), 60)
    touch('pointerup', hub(), 60)
    expect(driver.focused()).toBeUndefined()
    touch('pointerdown', hub())
    touch('pointerup', hub())
    expect(driver.focused()).toBe('Cortex')
  })

  test('opens a group with a long name with its notes past the end of its pill', () => {
    const { driver, layer } = drawn()
    const long = 'Priya Nair, Engineering and Security'
    driver.groups?.(groups.map((one) => (one.name === 'Cortex' ? { ...one, name: long } : one)))
    driver.draw({ links, nodes })
    driver.look(looksOf())
    driver.focus(long, false)
    const pill = layer('hubs').querySelector(`[data-hub="${long}"] rect`)
    const start = Number(pill?.getAttribute('x'))
    const width = Number(pill?.getAttribute('width'))
    for (const id of ['trust', 'hosted']) {
      const at = Number(
        layer('notes').querySelector(`[data-id="${id}"] circle`)?.getAttribute('cx'),
      )
      expect(at > start + width || at < start).toBe(true)
    }
  })

  test('in a focused group, hides the others and opens its notes as a column, each named after its dot', () => {
    const { driver, layer } = drawn()
    const at = (id: string): string | null | undefined =>
      layer('notes').querySelector(`[data-id="${id}"] circle`)?.getAttribute('cx')
    const ringed = [at('trust'), at('hosted')]
    driver.focus('Cortex', false)
    expect(layer('notes').querySelector('[data-id="border"]')).toBeNull()
    /* Opened beside the hub: the group's notes stand as far from it as each other, in one
       column on a narrow box or mirrored either side of it on a wide one, apart from where
       the ring put them. */
    const pill = layer('hubs').querySelector('[data-hub="Cortex"] rect')
    const hubX = Number(pill?.getAttribute('x')) + Number(pill?.getAttribute('width')) / 2
    expect(Math.abs(Number(at('trust')) - hubX)).toBeCloseTo(
      Math.abs(Number(at('hosted')) - hubX),
      6,
    )
    expect(layer('names').textContent).toContain('Hosted team')
    expect(layer('names').textContent).toContain('Only a person')
    driver.focus(undefined, false)
    expect([at('trust'), at('hosted')]).toEqual(ringed)
  })

  test('highlights a group where the view is: the others step back, and nothing moves', () => {
    const { driver, layer, svg } = drawn()
    const before = svg.getAttribute('viewBox')
    driver.highlight('Cortex')
    expect(driver.highlighted()).toBe('Cortex')
    expect(driver.focused()).toBeUndefined()
    expect(svg.getAttribute('viewBox')).toBe(before)
    const opacity = (id: string) =>
      layer('notes').querySelector(`[data-id="${id}"]`)?.getAttribute('opacity') ?? null
    expect(opacity('trust')).toBeNull()
    expect(opacity('border')).toBe('0.25')
    /* The picked group's pill is filled in its color, as an opened group's is. */
    expect(layer('hubs').querySelector('[data-hub="Cortex"] rect')?.getAttribute('fill')).toBe(
      'rgb(200, 60, 60)',
    )
    driver.highlight(undefined)
    expect(opacity('border')).toBeNull()
    expect(svg.getAttribute('viewBox')).toBe(before)
  })

  test('draws sources in their own layer, under the notes, apart from the frame’s notes', () => {
    const { driver, layer } = drawn()
    driver.sources([
      { backs: ['trust', 'hosted'], id: 'pr-1', label: 'feat: trust', tone: 'accent' },
      { backs: ['border'], id: 'decision-1', label: 'The owner decided' },
      { backs: ['free'], id: 'queue-1', label: 'Row 12', shape: 'ring' },
      { backs: ['gone'], id: 'orphan', label: 'Backs nothing drawn' },
    ])
    const sources = layer('sources')
    expect(sources.querySelectorAll('[data-source]')).toHaveLength(3)
    expect(sources.querySelector('[data-source="orphan"]')).toBeNull()
    expect(layer('notes').querySelector('[data-source]')).toBeNull()
    /* A queue row's is a ring; the others are filled. */
    const dotOf = (id: string) => sources.querySelector(`[data-source="${id}"] circle:nth-child(2)`)
    expect(dotOf('queue-1')?.getAttribute('fill')).toBe('none')
    expect(dotOf('pr-1')?.getAttribute('fill')).not.toBe('none')
    /* Sources sit under the notes they back. */
    const order = [...(layer('notes').parentElement?.children ?? [])].map((one) =>
      one.getAttribute('data-layer'),
    )
    expect(order.indexOf('sources')).toBeLessThan(order.indexOf('notes'))
  })

  test('picks a source: rings it, names it and joins it to the notes it backs', () => {
    const { driver, layer } = drawn()
    const pressed: string[] = []
    driver.onSource((id) => pressed.push(id))
    driver.sources([
      { backs: ['trust', 'hosted'], id: 'pr-1', label: 'feat: trust', tone: 'accent' },
    ])
    expect(layer('sources').querySelectorAll('line')).toHaveLength(0)
    driver.pickSource('pr-1')
    expect(layer('sources').querySelectorAll('line')).toHaveLength(2)
    expect(layer('sources').textContent).toContain('feat: trust')
    const dot = layer('sources').querySelector('[data-source="pr-1"] circle')
    dot?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    dot?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
    expect(pressed).toEqual(['pr-1'])
    driver.pickSource(undefined)
    expect(layer('sources').querySelectorAll('line')).toHaveLength(0)
  })

  test('draws a ring note hollow in its own color, and a dashed ring with a dashed ring outside its dot', () => {
    const { layer } = drawn({ border: { shape: 'dashed-ring' }, trust: { shape: 'ring' } })
    const dot = (id: string) =>
      layer('notes').querySelector(`[data-id="${id}"] circle:nth-child(2)`)
    expect(dot('trust')?.getAttribute('fill')).toBe('rgb(250, 250, 250)')
    expect(dot('trust')?.getAttribute('stroke-width')).toBe('1.4')
    expect(
      layer('notes').querySelector('[data-id="border"] circle[stroke-dasharray]'),
    ).not.toBeNull()
    expect(layer('notes').querySelector('[data-id="trust"] circle[stroke-dasharray]')).toBeNull()
  })

  test('offers a way back to every group on the canvas while a group is focused', () => {
    const { box, driver } = drawn()
    const back = box.querySelector('[data-radial-back]') as HTMLButtonElement
    expect(back.hidden).toBe(true)
    driver.focus('Cortex', false)
    expect(back.hidden).toBe(false)
    expect(back.textContent).toBe('Back to All Groups')
    back.click()
    expect(driver.focused()).toBeUndefined()
    expect(back.hidden).toBe(true)
  })

  /* At a larger text size the controls reach past the drawing's middle, and the lowest pill stood under them. */
  test('on a phone, frames the ring clear of the zoom controls however wide they are', () => {
    const lowest = (controlsWide: number): number => {
      const frame = document.createElement('helix-headless-graph')
      const chrome = frame.shadowRoot ?? frame.attachShadow({ mode: 'open' })
      const controls = document.createElement('div')
      controls.setAttribute('part', 'controls')
      controls.getBoundingClientRect = () =>
        new DOMRect(330 - 12 - controlsWide, 310, controlsWide, 58)
      chrome.replaceChildren(controls)
      const box = document.createElement('div')
      frame.append(box)
      document.body.append(frame)
      const driver = radialDriver(box, { center: 'Company' })
      const svg = box.querySelector('svg') as SVGSVGElement
      const rect = () => new DOMRect(0, 0, 330, 380)
      svg.getBoundingClientRect = rect
      box.getBoundingClientRect = rect
      driver.groups?.(groups)
      driver.draw({ links, nodes })
      driver.look({ ...looksOf(), textScale: 1.25 })
      const [, top = 0, , tall = 1] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number)
      const ends = [...svg.querySelectorAll('[data-hub] rect')].map(
        (pill) =>
          ((Number(pill.getAttribute('y')) + Number(pill.getAttribute('height')) - top) / tall) *
          380,
      )
      driver.stop?.()
      frame.remove()
      return Math.max(...ends)
    }
    expect(lowest(140)).toBeLessThanOrEqual(310)
    expect(lowest(200)).toBeCloseTo(lowest(140), 1)
  })

  /* A touch sends its click to what is under the finger once it lifts, and at a
     larger text size the way back is drawn there. */
  test('keeps a group open through the click of the tap that opened it', () => {
    const { box, driver, layer } = drawn()
    const back = box.querySelector('[data-radial-back]') as HTMLButtonElement
    const click = () => back.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    press(layer('hubs').querySelector('[data-hub="Cortex"] rect'))
    click()
    expect(driver.focused()).toBe('Cortex')
    back.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2 }))
    click()
    expect(driver.focused()).toBeUndefined()
    press(layer('hubs').querySelector('[data-hub="Cortex"] rect'))
    back.click()
    expect(driver.focused()).toBeUndefined()
  })

  test('on a phone, a selection opens its group with its links from other groups below it', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company' })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 390, 300)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf({ border: { raised: true }, hosted: { selected: true } }, ['hosted']))
    const layer = (name: string) => svg.querySelector(`[data-layer="${name}"]`) as SVGGElement
    expect(driver.focused()).toBe('Cortex')
    const y = (id: string): number =>
      Number(layer('notes').querySelector(`[data-id="${id}"] circle`)?.getAttribute('cy'))
    /* The linked note from Helix joins the column below Cortex's own, named, with its link drawn. */
    expect(layer('notes').querySelector('[data-id="border"]')).not.toBeNull()
    expect(y('border')).toBeGreaterThan(Math.max(y('trust'), y('hosted')))
    expect(layer('names').textContent).toContain('Light borders')
    expect(layer('links').querySelectorAll('path').length).toBeGreaterThan(0)
    /* The links are the only lines while they are drawn, and the spokes come back without them. */
    expect(layer('spokes').querySelectorAll('line')).toHaveLength(0)
    driver.look(looksOf({}))
    expect(layer('spokes').querySelectorAll('line').length).toBeGreaterThan(0)
  })

  test('on a phone with more groups than its ring draws, leaves rest to the list, and a long opened group to it too', () => {
    const frame = document.createElement('helix-graph')
    const box = document.createElement('div')
    frame.append(box)
    document.body.append(frame)
    const driver = radialDriver(box, { center: 'Company', phoneColumnUpTo: 1, phoneRingUpTo: 1 })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 390, 300)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf())
    const layer = (name: string) => svg.querySelector(`[data-layer="${name}"]`) as SVGGElement
    /* Two groups on the ring, more than the one it draws: nothing drawn, and the frame told. */
    expect(frame.getAttribute('data-radial-rest')).toBe('groups')
    expect(layer('hubs').childElementCount).toBe(0)
    expect(layer('notes').childElementCount).toBe(0)
    /* A selection opens Cortex, whose two notes are more than its column draws: the way back alone. */
    driver.look(looksOf({ hosted: { selected: true } }))
    expect(driver.focused()).toBe('Cortex')
    expect(frame.getAttribute('data-radial-rest')).toBe('group')
    expect(layer('hubs').childElementCount).toBe(0)
    expect(layer('notes').childElementCount).toBe(0)
    expect(layer('names').textContent).toBe('')
    /* Back to every group, and a ring with room for both draws them again. */
    const roomy = radialDriver(box, { center: 'Company', phoneRingUpTo: 6 })
    roomy.groups?.(groups)
    roomy.draw({ links, nodes })
    roomy.look(looksOf())
    expect(frame.hasAttribute('data-radial-rest')).toBe(false)
    driver.stop?.()
    roomy.stop?.()
  })

  test('on a phone, opens a group as the list where its column would run past the drawing', () => {
    const frame = document.createElement('helix-graph')
    const box = document.createElement('div')
    frame.append(box)
    document.body.append(frame)
    const driver = radialDriver(box, { center: 'Company', phoneColumnUpTo: 40 })
    const svg = box.querySelector('svg') as SVGSVGElement
    /* Room for one row of a column and no more: Cortex's two notes do not fit, though they are under 40. */
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 390, 130)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf({ hosted: { selected: true } }))
    expect(driver.focused()).toBe('Cortex')
    expect(frame.getAttribute('data-radial-rest')).toBe('group')
    driver.stop?.()
  })

  test('on a phone, a long column closes its rows to fit, and one longer still starts below the way back and fades out', () => {
    /* Where each note's dot is down the drawing, in pixels, once a group of `count` is opened. */
    const downOf = (
      count: number,
      chosen?: string,
      height = 480,
      textScale = 1,
    ): { fades: boolean; first: number; last: number; picked: number; row: number } => {
      const box = document.createElement('div')
      document.body.append(box)
      const driver = radialDriver(box, { center: 'Company' })
      const svg = box.querySelector('svg') as SVGSVGElement
      const rect = () => new DOMRect(0, 0, 390, height)
      svg.getBoundingClientRect = rect
      box.getBoundingClientRect = rect
      const many = Array.from({ length: count }, (_, at) => ({
        id: `note-${at}`,
        label: `Note ${at}`,
        size: 1,
        x: 0,
        y: 0,
      }))
      driver.groups?.([
        { color: 'rgb(200, 60, 60)', faded: false, ids: many.map(({ id }) => id), name: 'Cortex' },
      ])
      driver.draw({ links: [], nodes: many })
      driver.look({ ...looksOf(chosen ? { [chosen]: { selected: true } } : {}), textScale })
      driver.focus('Cortex', false)
      const [, top = 0, , tall = 1] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number)
      const at = [...svg.querySelectorAll('[data-layer="notes"] [data-id]')]
        .map((note) => Number(note.querySelector('circle')?.getAttribute('cy')))
        .map((y) => ((y - top) / tall) * height)
        .sort((one, other) => one - other)
      const fades = svg.style.maskImage !== ''
      driver.stop?.()
      box.remove()
      const ring = svg.querySelector(`[data-layer="notes"] [data-id="${chosen}"] circle`)
      const picked = ((Number(ring?.getAttribute('cy')) - top) / tall) * height
      return {
        fades,
        first: at[0] ?? 0,
        last: at.at(-1) ?? 0,
        picked,
        row: (at[1] ?? 0) - (at[0] ?? 0),
      }
    }
    /* The way back ends 44 pixels down, and a two-line name reaches 16 above its dot. */
    const fitted = downOf(11)
    expect(fitted.row).toBeLessThan(42)
    expect(fitted.row).toBeGreaterThanOrEqual(32)
    expect(fitted.first).toBeGreaterThanOrEqual(60)
    expect(fitted.last).toBeLessThanOrEqual(464)
    expect(fitted.fades).toBe(false)
    /* Four in a short drawing, the last name's end above the band kept at the bottom. */
    const four = downOf(4, undefined, 230)
    expect(four.fades).toBe(false)
    expect(four.row).toBeCloseTo(42, 1)
    expect(four.last).toBeLessThanOrEqual(230 - 24 - 12)
    /* Names half as large again take rows half as tall again, and close no nearer than their two lines. */
    const large = downOf(8, undefined, 480, 1.5)
    expect(large.row).toBeLessThan(63)
    expect(large.row).toBeGreaterThanOrEqual(48)
    expect(large.fades).toBe(false)
    /* The way back is half as large again too, so it ends 60 pixels down, and a name reaches 24 above its dot. */
    expect(large.first).toBeGreaterThanOrEqual(84)
    expect(downOf(30, undefined, 480, 1.5).row).toBeCloseTo(63, 1)
    const longer = downOf(30)
    expect(longer.row).toBeCloseTo(42, 1)
    expect(longer.fades).toBe(true)
    /* A note picked in the list far down the column is brought into the part that shows. */
    const { picked } = downOf(30, 'note-29')
    expect(picked).toBeGreaterThanOrEqual(60)
    expect(picked).toBeLessThanOrEqual(456)
    expect(longer.first).toBeGreaterThanOrEqual(60)
  })

  test('tints the middle group’s pill in its color, and fills the ring’s with the ground', () => {
    const { layer } = drawn()
    const fill = (name: string) =>
      layer('hubs').querySelector(`[data-hub="${name}"] rect`)?.getAttribute('fill')
    expect(fill('Company')).toContain('color-mix(in srgb, rgb(10, 10, 10)')
    expect(fill('Cortex')).toBe('rgb(250, 250, 250)')
  })

  test('past namesUpTo notes, names at rest only the selection and what it links to', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company', namesUpTo: 2 })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf())
    const names = () => (svg.querySelector('[data-layer="names"]') as SVGGElement).textContent ?? ''
    expect(names()).toBe('')
    driver.look(looksOf({ trust: { label: 'always', selected: true } }, ['trust']))
    expect(names()).toContain('Only a person raises trust')
    expect(names()).not.toContain('Free AI')
  })

  test('past namesUpTo notes, names the note focused from the keyboard', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company', namesUpTo: 2 })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf({ hosted: { keyed: true } }))
    const names = () => (svg.querySelector('[data-layer="names"]') as SVGGElement).textContent ?? ''
    expect(names()).toContain('Hosted team memory')
    expect(names()).not.toContain('Free AI')
    driver.stop?.()
  })

  test('with namesByZoom, past namesUpTo, names more as the view zooms in, the largest first', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company', namesByZoom: true, namesUpTo: 1 })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf())
    const names = () => (svg.querySelector('[data-layer="names"]') as SVGGElement).textContent ?? ''
    expect(names()).toBe('')
    driver.zoomBy?.(1, false)
    const once = names()
    expect(once).not.toBe('')
    driver.zoomBy?.(1, false)
    driver.zoomBy?.(1, false)
    expect(names().length).toBeGreaterThanOrEqual(once.length)
    driver.zoomBy?.(-1, false)
    driver.zoomBy?.(-1, false)
    driver.zoomBy?.(-1, false)
    expect(names()).toBe('')
    driver.stop?.()
  })

  test('without namesByZoom, past namesUpTo, zooming in names nothing more', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company', namesUpTo: 1 })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf())
    driver.zoomBy?.(1, false)
    expect((svg.querySelector('[data-layer="names"]') as SVGGElement).textContent ?? '').toBe('')
    driver.stop?.()
  })

  test('a fact added keeps a zoom the reader chose, and frames the ring again while it is the driver’s own', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company' })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf())
    const framedBox = svg.getAttribute('viewBox')
    /* As connectGraph adds a note: update with it, then settle where it goes. */
    const add = (id: string) => {
      driver.update?.(
        {
          addLinks: [],
          addNodes: [{ id, label: id, size: 1, x: 0, y: 0 }],
          changeNodes: [],
          removeLinks: [],
          removeNodes: [],
        },
        false,
      )
      driver.settle?.(new Set([id]), () => {})
      driver.look(looksOf())
    }
    add('late')
    expect(svg.getAttribute('viewBox'), 'at rest the ring is framed again').toBe(framedBox)
    driver.zoomBy?.(1, false)
    const zoomed = svg.getAttribute('viewBox')
    expect(zoomed).not.toBe(framedBox)
    add('later')
    expect(svg.getAttribute('viewBox'), 'a reader’s zoom is kept').toBe(zoomed)
    driver.draw({ links, nodes })
    expect(svg.getAttribute('viewBox'), 'a graph drawn whole is framed afresh').toBe(framedBox)
    driver.stop?.()
  })

  test('at sixty groups, draws a pill only where it fits, from the most notes down, and a dot for the rest', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company' })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900)
    /* Sixty groups of sixteen notes down to one, the first the largest, and
       about five hundred notes in all: sixty to one was 1,830 notes, which
       took over the five seconds a spec has on a CI runner. */
    const many = Array.from({ length: 60 }, (_, group) => ({
      color: `rgb(${group * 4}, 80, 160)`,
      faded: false,
      ids: Array.from(
        { length: 1 + Math.floor((59 - group) / 4) },
        (_, note) => `g${group}-${note}`,
      ),
      name: group === 0 ? 'Company' : `group ${group}`,
    }))
    const manyNodes = many.flatMap((group) =>
      group.ids.map((id) => ({ id, label: id, size: 1, x: 0, y: 0 })),
    )
    driver.groups?.(many)
    driver.draw({ links: [], nodes: manyNodes })
    driver.look(looksOf())
    const layer = (name: string) => svg.querySelector(`[data-layer="${name}"]`) as SVGGElement
    const pillsDrawn = () =>
      [...layer('hubs').querySelectorAll('[data-hub]:not([data-hub-dot]) rect')].map((rect) => ({
        bottom: Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')),
        left: Number(rect.getAttribute('x')),
        name: rect.parentElement?.getAttribute('data-hub') ?? '',
        right: Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')),
        top: Number(rect.getAttribute('y')),
      }))
    const pills = pillsDrawn()
    const dots = [...layer('hubs').querySelectorAll('[data-hub-dot]')]
    /* Every group is drawn, as a pill or a dot, and some as dots: sixty pills do not fit. */
    expect(pills.length + dots.length).toBe(60)
    expect(dots.length).toBeGreaterThan(0)
    /* No two pills drawn overlap. */
    for (const [index, one] of pills.entries()) {
      for (const other of pills.slice(index + 1)) {
        const overlap =
          one.left < other.right &&
          other.left < one.right &&
          one.top < other.bottom &&
          other.top < one.bottom
        expect(overlap ? `${one.name} over ${other.name}` : '').toBe('')
      }
    }
    /* The middle and the largest groups keep their pills, and the smallest is a dot. */
    const names = pills.map((pill) => pill.name)
    expect(names).toContain('Company')
    expect(names).toContain('group 1')
    expect(dots.map((dot) => dot.getAttribute('data-hub'))).toContain('group 59')
    /* Selecting the smallest group's note draws its pill, last, over the rest. */
    driver.look(looksOf({ 'g59-0': { selected: true } }))
    const asked = pillsDrawn()
    expect(asked.at(-1)?.name).toBe('group 59')
    expect(layer('hubs').querySelector('[data-hub-dot][data-hub="group 59"]')).toBeNull()
    driver.stop?.()
  })

  test('pings a note with a flash and two rings in the color it is given', async () => {
    const { driver, layer } = drawn()
    driver.ping?.('trust', 'rgb(220, 60, 60)', true)
    const rings = layer('pings').querySelectorAll('[data-ping="trust"] circle[fill="none"]')
    /* Two rings a beat apart, as a radar's, and the note's flash in the same color. */
    expect(rings).toHaveLength(2)
    expect(rings[0]?.getAttribute('stroke')).toBe('rgb(220, 60, 60)')
    expect(
      layer('pings').querySelector('[data-ping="trust"] circle[fill="rgb(220, 60, 60)"]'),
    ).not.toBeNull()
  })

  test('pings a note again by starting its ring over, never by stacking a second', () => {
    const { driver, layer } = drawn()
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    driver.ping?.('trust', 'rgb(220, 60, 60)', true)
    const rings = layer('pings').querySelectorAll('[data-ping="trust"]')
    expect(rings).toHaveLength(1)
    expect(rings[0]?.querySelector('circle[fill="none"]')?.getAttribute('stroke')).toBe(
      'rgb(220, 60, 60)',
    )
  })

  test('keeps at most twelve pings, dropping the oldest, so a burst does not strobe', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company' })
    const many = Array.from({ length: 20 }, (_, at) => ({
      id: `n${at}`,
      label: `n${at}`,
      size: 1,
      x: 0,
      y: 0,
    }))
    driver.groups?.([
      { color: 'rgb(10, 10, 10)', faded: false, ids: many.map((one) => one.id), name: 'Company' },
    ])
    driver.draw({ links: [], nodes: many })
    driver.look(looksOf())
    for (const one of many) {
      driver.ping?.(one.id, 'rgb(0, 90, 220)', true)
    }
    const pings = box.querySelector('[data-layer="pings"]') as SVGGElement
    expect(pings.children).toHaveLength(12)
    expect(pings.querySelector('[data-ping="n0"]')).toBeNull()
    expect(pings.querySelector('[data-ping="n19"]')).not.toBeNull()
    driver.stop?.()
  })

  test('without motion, rings a note wider where it stands and only fades it', () => {
    const { driver, layer } = drawn()
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    const moving = Number(layer('pings').querySelector('circle[fill="none"]')?.getAttribute('r'))
    driver.ping?.('trust', 'rgb(0, 90, 220)', false)
    const rings = layer('pings').querySelectorAll('circle')
    /* One ring, no flash, wider than a spreading ring starts. */
    expect(rings).toHaveLength(1)
    expect(Number(rings[0]?.getAttribute('r'))).toBeGreaterThan(moving)
  })

  test('pings nothing for a note it does not hold, or one the frame hides', () => {
    const { driver, layer } = drawn({ border: { hidden: true } })
    driver.ping?.('missing', 'rgb(0, 90, 220)', true)
    driver.ping?.('border', 'rgb(0, 90, 220)', true)
    expect(layer('pings').children).toHaveLength(0)
  })

  test('a press on a note while it rings still selects the note', () => {
    const { driver, layer } = drawn()
    const pressed: (string | undefined)[] = []
    driver.onPress?.((id) => pressed.push(id))
    driver.ping?.('border', 'rgb(0, 90, 220)', true)
    expect(layer('pings').getAttribute('pointer-events')).toBe('none')
    const dot = layer('notes').querySelector('[data-id="border"] circle')
    dot?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    dot?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
    expect(pressed).toEqual(['border'])
  })

  test('takes its pings away when it draws again, opens a group, or stops', () => {
    const { driver, layer } = drawn()
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    driver.draw({ links, nodes })
    expect(layer('pings').children).toHaveLength(0)
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    driver.focus('Cortex', false)
    expect(layer('pings').children).toHaveLength(0)
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    driver.stop?.()
    expect(layer('pings').children).toHaveLength(0)
  })

  test('pings nothing while a phone rests on its legend and list', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company', phoneRingUpTo: 1 })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 390, 300)
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.look(looksOf())
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    expect(svg.querySelector('[data-layer="pings"]')?.children).toHaveLength(0)
    driver.stop?.()
  })

  test('pings nothing before it knows how the notes look', () => {
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Company' })
    driver.groups?.(groups)
    driver.draw({ links, nodes })
    driver.ping?.('trust', 'rgb(0, 90, 220)', true)
    expect(box.querySelector('[data-layer="pings"]')?.children).toHaveLength(0)
    driver.stop?.()
  })

  test('never focuses the center group, which is the ring’s middle', () => {
    const { driver } = drawn()
    driver.focus('Company', false)
    expect(driver.focused()).toBeUndefined()
  })

  test('a name that must show never covers a group’s pill, however long both names are', () => {
    const long = [
      'Office',
      'Warehouse and Fulfillment',
      'Customer Support Operations',
      'Finance and Administration',
      'Product Engineering',
      'Marketing Communications',
      'Legal and Compliance',
      'Field Installation Crews',
    ].map((name, at) => ({
      color: 'rgb(200, 60, 60)',
      faded: false,
      ids: Array.from({ length: 6 }, (_, one) => `${at}-${one}`),
      name,
    }))
    const all = long.flatMap(({ ids, name }) =>
      ids.map((id, at) => ({
        id,
        label: `Quarterly inventory reconciliation for ${name} ${at}`,
        size: 1 + (at % 3),
        x: 0,
        y: 0,
      })),
    )
    const box = document.createElement('div')
    document.body.append(box)
    const driver = radialDriver(box, { center: 'Office' })
    const svg = box.querySelector('svg') as SVGSVGElement
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 640)
    driver.groups?.(long)
    driver.draw({ links: [], nodes: all })
    const shown = all.filter((_, at) => at % 3 === 0)
    driver.look(looksOf(Object.fromEntries(shown.map(({ id }) => [id, { label: 'always' }]))))

    const read = (one: Element, name: string) => Number(one.getAttribute(name))
    const pills = [...svg.querySelectorAll('[data-hub] rect')].map((rect) => ({
      bottom: read(rect, 'y') + read(rect, 'height'),
      left: read(rect, 'x'),
      right: read(rect, 'x') + read(rect, 'width'),
      top: read(rect, 'y'),
    }))
    expect(pills.length).toBeGreaterThan(3)
    /* The middle of a name's first line, a point inside it whatever the face. */
    const covering = [...svg.querySelectorAll('[data-layer="names"] text')].filter((text) => {
      const size = read(text, 'font-size')
      const half = ((text.textContent ?? '').length * size * 0.5) / 2
      const side = { end: -1, middle: 0, start: 1 }[text.getAttribute('text-anchor') as 'end']
      const x = read(text, 'x') + half * side
      const y = read(text, 'y') - size * 0.35
      return pills.some((one) => x > one.left && x < one.right && y > one.top && y < one.bottom)
    })
    expect(svg.querySelectorAll('[data-layer="names"] text').length).toBeGreaterThanOrEqual(16)
    expect(covering.map((text) => text.textContent)).toEqual([])
    box.remove()
  })

  test('draws its names and its pills larger, at rest and in an opened group, where the looks ask for larger names', () => {
    const { box, driver, svg } = drawn()
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 640)
    driver.draw({ links, nodes })
    /* A name's size and a pill's height, in pixels. */
    const at = (textScale: number): number[] => {
      driver.look({ ...looksOf({ trust: { label: 'always' } }), textScale })
      const across = Number(svg.getAttribute('viewBox')?.split(' ')[2])
      return [
        svg.querySelector('[data-layer="names"] text')?.getAttribute('font-size'),
        svg.querySelector('[data-hub="Cortex"] rect')?.getAttribute('height'),
      ].map((size) => Math.round((Number(size) * 1000) / across))
    }
    expect(at(1)).toEqual([12, 26])
    expect(at(1.5)).toEqual([18, 39])
    driver.focus?.('Cortex', false)
    expect(at(1.5)).toEqual([23, 39])
    const back = box.querySelector('[data-radial-back]') as HTMLButtonElement
    expect([back.style.fontSize, back.style.blockSize]).toEqual(['19.5px', '48px'])
    expect(at(1)).toEqual([15, 26])
    expect([back.style.fontSize, back.style.blockSize]).toEqual(['13px', '32px'])
    driver.stop?.()
    box.remove()
  })

  test('tells the frame where it put every note once it has laid them out', async () => {
    const { driver } = drawn()
    const told = await new Promise<ReadonlyMap<string, { x: number; y: number }>>((done) => {
      driver.settle?.(new Set(['free']), (positions) => done(positions))
    })
    expect([...told.keys()].sort()).toEqual(['border', 'free', 'hosted', 'trust'])
  })

  test('takes itself out of the box when it stops', () => {
    const { box, driver } = drawn()
    driver.stop?.()
    expect(box.querySelector('svg')).toBeNull()
  })
})

describe('rowsOf', () => {
  test('keeps a short name on one row, and breaks a long one between words into two', () => {
    expect(rowsOf('Hosted team memory', 400)).toEqual(['Hosted team memory'])
    const rows = rowsOf(
      'Only a person at the terminal can raise trust, and consolidation reads each level apart',
      200,
    )
    expect(rows).toHaveLength(2)
    expect(rows[1]?.endsWith('…')).toBe(true)
  })
})

/* A list spread into one call throws past an engine's limit. */
test('a large graph, and a large group opened, are not passed as arguments', async () => {
  const many = Array.from({ length: 400 }, (_, at) => ({
    id: `n${at}`,
    label: 'Note',
    size: 1,
    x: 0,
    y: 0,
  }))
  const box = document.createElement('div')
  box.style.cssText = 'width: 640px; height: 480px'
  document.body.append(box)
  const most = await mostArguments(() => {
    const driver = radialDriver(box, { center: 'Company' })
    driver.groups?.([
      { color: 'rgb(0, 0, 0)', faded: false, ids: many.map(({ id }) => id), name: 'All' },
    ])
    driver.draw({ links: [], nodes: many })
    driver.look(looksOf())
    driver.focus('All', false)
  })
  expect(most).toBeLessThan(100)
})
