import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  example,
  hasLayout,
  idle,
  mount,
  part,
  registerDom,
  type Updatable,
  unweighted,
} from '@fusion.dev/helix-testing/dom'
import reordering from '../.examples/reordering.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* The stylesheets the two elements adopt, as text. happy-dom resolves no
   cascade, so what can be held here is that a rule exists rather than that it
   applied. The list and item roles, `kind` and the anchor are the base tier's
   and are tested there. */
const sheet = (tag: 'helix-list' | 'helix-list-item'): string => {
  const declared = (customElements.get(tag) as unknown as { styles: unknown }).styles
  return unweighted(
    (Array.isArray(declared) ? declared : [declared])
      .flat(Number.POSITIVE_INFINITY)
      .map((one) => String((one as { cssText?: string }).cssText ?? ''))
      .join('\n'),
  )
}

/** The declarations of the first rule written for `selector`, in either sheet. */
const rule = (tag: 'helix-list' | 'helix-list-item', selector: string): string =>
  sheet(tag).split(`${selector} {`)[1]?.split('}')[0] ?? ''

describe('list', () => {
  test('divided and marker reflect, and rest on nothing', async () => {
    const host = (await mount(
      '<helix-list label="Steps"><helix-list-item>One</helix-list-item></helix-list>',
    )) as Updatable & { divided: boolean; marker?: string }
    expect(host.hasAttribute('divided')).toBe(false)
    expect(host.hasAttribute('marker')).toBe(false)
    host.divided = true
    host.marker = 'rail'
    await host.updateComplete
    expect(host.hasAttribute('divided')).toBe(true)
    expect(host.getAttribute('marker')).toBe('rail')
  })

  test('a rule goes between rows and not around them', () => {
    // The first and last edges stay open, so the list reads as one object.
    expect(rule('helix-list', ':host([divided]) ::slotted(*:not(:first-child))')).toContain(
      'border-block-start: var(--helix-border-thin) solid var(--helix-color-border)',
    )
  })

  test("the markers are the platform's, hung outside into a gutter of our own", () => {
    /* Never `inside`: an inside marker is laid out as the first inline box
       within the principal box, and the next thing in that box is the row's
       grid, which put the row 23px below the item. */
    const list = sheet('helix-list')
    expect(rule('helix-list', ':host([kind="ordered"]) ::slotted(*)')).toContain(
      'list-style-type: decimal',
    )
    expect(rule('helix-list', ':host([kind="ordered"][type="i"]) ::slotted(*)')).toContain(
      'list-style-type: lower-roman',
    )
    expect(list).toContain('list-style-position: outside')
    expect(list).toContain('padding-inline-start: var(--list-marker-gutter, var(--helix-space-md))')
  })

  test('each list counts its own rows, whatever containment is above it', () => {
    /* The rows are numbered by the `list-item` counter, which, with no `<ol>`
       to own them, a size container above made one count for every list under
       it: four steps after three lists of three came out 10 to 13. */
    expect(rule('helix-list', ':host([kind="ordered"]), :host([kind="unordered"])')).toContain(
      'contain: style',
    )
  })

  test("the rail is the list's counter, handed to each row through two hooks", () => {
    /* Nothing in a row knows its own index, and the alternative is the list
       writing a number onto the consumer's markup, which a server and a client
       can disagree about. */
    const railed = rule('helix-list', ':host([marker="rail"]) ::slotted(*)')
    expect(railed).toContain(
      '--list-item-rail-content: counter(list-rail, var(--list-rail-style, decimal-leading-zero))',
    )
    expect(railed).toContain('--list-item-rail-display: block')
    expect(railed).toContain('counter-increment: list-rail')
    expect(rule('helix-list', ':host([marker="rail"]) ::slotted(*)')).not.toContain('list-style')
    // And the platform's marker goes when the rail arrives.
    expect(sheet('helix-list')).toContain(':host([kind="ordered"][marker="rail"]) ::slotted(*)')
  })

  test('a row always renders its rail cell and draws it only when the list says so', async () => {
    /* Absent and not empty: an empty box is free to layout and is not free to
       the native marker, which aligns to the first line box it can see. */
    const item = await mount('<helix-list-item>One</helix-list-item>')
    expect(part(item, 'rail')).not.toBeNull()
    expect(rule('helix-list-item', '[part="rail"]')).toContain(
      'display: var(--list-item-rail-display, none)',
    )
    expect(rule('helix-list-item', '[part="rail"]::before')).toContain(
      'content: var(--list-item-rail-content, "")',
    )
  })

  test('a row that navigates holds an anchor that does not look like one', async () => {
    const item = await mount('<helix-list-item href="#one">One</helix-list-item>')
    expect(part(item, 'link')?.tagName).toBe('A')
    expect(rule('helix-list-item', '[part="link"]')).toContain('text-decoration: none')
    expect(rule('helix-list-item', '[part="link"]')).toContain('color: inherit')
    /* The row's own tracks, so the link lines its regions up as a row with no
       link does, and leaves the fourth to `end`. */
    expect(rule('helix-list-item', '[part="link"]')).toContain('grid-template-columns: subgrid')
  })

  test('the hooks the docs name are what the sheets read', () => {
    for (const hook of ['--list-gap', '--list-marker-gutter', '--list-rail-style']) {
      expect(sheet('helix-list')).toMatch(new RegExp(`var\\(\\s*${hook},`))
    }
    for (const hook of [
      '--list-item-current-background-color',
      '--list-item-disabled-opacity',
      '--list-item-padding',
      '--list-item-rail-content',
      '--list-item-rail-display',
      '--list-item-selected-background-color',
      '--list-item-term-weight',
      '--list-rail-inline-size',
    ]) {
      expect(sheet('helix-list-item')).toMatch(new RegExp(`var\\(\\s*${hook},`))
    }
  })

  /* The `list-item` counter cannot be reset from the list, and `counter-set`
     on the first row moves it, measured in Chromium, where the markers read
     5, 6 for `start="5"` and 3, 2, 1 for a reversed list of three. */
  test('an ordered list counts from what its slot says, and the rail does too', () => {
    expect(rule('helix-list', ':host([kind="ordered"]) ::slotted(*:first-child)')).toContain(
      'counter-set: list-item var(--list-first)',
    )
    expect(sheet('helix-list')).toContain('counter-increment: list-item var(--list-step, 1)')
    expect(rule('helix-list', ':host([marker="rail"]) ::slotted(*:first-child)')).toContain(
      'counter-set: list-rail var(--list-first)',
    )
  })

  test('a current row and a selected row are drawn from their part and their state', () => {
    expect(rule('helix-list-item', '[part~="row"][part~="row-current"]')).toContain(
      'background-color',
    )
    expect(rule('helix-list-item', ':host(:state(selected)) [part~="row"]')).toContain(
      'background-color',
    )
    expect(rule('helix-list-item', '[part~="row"]:focus-visible')).toContain('outline')
  })
})

describe('a reorderable list', () => {
  test('clips its live region out of sight and keeps it in the accessibility tree', () => {
    expect(rule('helix-list', '[part="live"]')).toContain('clip-path: inset(50%)')
  })

  test('puts the grip in a track of its own after end, which takes no room without one', () => {
    expect(rule('helix-list-item', '[part~="row"]')).toContain(
      'grid-template-columns: auto auto minmax(0, 1fr) auto auto',
    )
    const grip = rule('helix-list-item', '[part="grip"]')
    expect(grip).toContain('grid-column: 5')
    expect(grip).toContain('cursor: grab')
    expect(grip).toContain('touch-action: none')
    /* First, so it resets the button and none of the declarations after it. */
    expect(grip.trim().startsWith('all: unset')).toBe(true)
  })

  test('fades the row being moved and draws a line where it lands, through the family hooks', () => {
    expect(rule('helix-list-item', ':host(:state(dragging)) [part~="row"]')).toContain(
      'opacity: var(--list-item-dragging-opacity, 0.5)',
    )
    expect(rule('helix-list-item', ':host(:state(drop-before)) [part~="row"]')).toContain(
      'var(--list-item-drop-indicator-color, var(--helix-color-primary))',
    )
    expect(rule('helix-list-item', ':host(:state(drop-after)) [part~="row"]')).toContain('* -1)')
  })

  test('draws the grip and says each step in the styled tier too', async () => {
    const host = (await mount(
      '<helix-list label="Steps" reorderable><helix-list-item value="a">One</helix-list-item><helix-list-item value="b">Two</helix-list-item></helix-list>',
    )) as Updatable & { rows: (Updatable & HTMLElement)[] }
    for (let round = 0; round < 3; round += 1) {
      await host.updateComplete
      await Promise.all(host.rows.map((row) => row.updateComplete))
    }
    const grip = part(host.rows[0] as HTMLElement, 'grip') as HTMLElement
    expect(grip.getAttribute('aria-label')).toBe('Move One')
    grip.click()
    await new Promise((done) => requestAnimationFrame(() => done(undefined)))
    await host.updateComplete
    expect(part(host, 'live')?.textContent).toBe('Picked up One')
    host.remove()
  })
})

/* Browser only: happy-dom does not run a script inserted by script. */
const run = hasLayout() ? test : (): void => {}

describe('the reordering example', () => {
  run(
    'a click picks up the first step, Down moves it, and a second click drops it there',
    async () => {
      await example(reordering)
      await idle()
      const steps = document.getElementById('steps') as HTMLElement
      const grip = part(steps.children[0] as HTMLElement, 'grip') as HTMLElement
      grip.click()
      grip.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: 'ArrowDown',
        }),
      )
      grip.click()
      await idle()
      expect([...steps.children].map((row) => row.getAttribute('value'))).toEqual([
        'notes',
        'freeze',
        'tag',
        'announce',
      ])
    },
  )
})

describe('the drag preview of a reorderable list', () => {
  /* The copy a pointer drags is drawn in the list's own shadow root, so its
     sheet gives it its look. Nothing in it is animated, so it follows the
     pointer the same way whatever the reader's motion setting. */
  test('raises the copy over the page through the family hooks', () => {
    const preview = sheet('helix-list').split('[part="drag-preview"] {')[1]?.split('}')[0] ?? ''
    expect(preview).toContain(
      'background-color: var(--list-drag-preview-background-color, var(--helix-color-surface-raised))',
    )
    expect(preview).toContain(
      'border: var(--list-drag-preview-border-width, var(--helix-border-floating)) solid',
    )
    expect(preview).toContain(
      'border-radius: var(--list-drag-preview-radius, var(--helix-radii-floating))',
    )
    expect(preview).toContain(
      'box-shadow: var(--list-drag-preview-shadow, var(--helix-shadow-floating))',
    )
    expect(preview).toContain('opacity: var(--list-drag-preview-opacity, 0.9)')
    expect(preview).not.toContain('transition')
  })
})

/* A list with `selection-mode` is pressed to select or act on, so its rows
   take a button's pointer and keep their words from a text selection. A list
   a reader reads keeps both of the browser's own. */
describe('the cursor over a row', () => {
  test('a row of a list that selects takes the pointer and no text selection', () => {
    const choosable = rule('helix-list-item', '[part~="row"][role="gridcell"]')
    expect(choosable).toContain('cursor: pointer')
    expect(choosable).toContain('user-select: none')
    const plain = rule('helix-list-item', '[part~="row"]')
    expect(plain).not.toContain('cursor')
    expect(plain).not.toContain('user-select')
  })

  for (const [what, attrs, cursor, select] of [
    ['a list that selects', 'selection-mode="single"', 'pointer', 'none'],
    ['a list a reader reads', '', 'auto', 'auto'],
  ] as const) {
    run(`over the words, in ${what}`, async () => {
      const host = (await mount(
        `<helix-list label="Files" ${attrs}><helix-list-item value="report"><span>Report</span></helix-list-item></helix-list>`,
      )) as Updatable
      await idle()
      const item = host.querySelector('helix-list-item') as HTMLElement & Updatable
      await item.updateComplete
      const row = part(item, 'row') as HTMLElement
      expect(getComputedStyle(item.querySelector('span') as HTMLElement).cursor).toBe(cursor)
      expect(getComputedStyle(row).userSelect).toBe(select)
      host.remove()
    })
  }
})
