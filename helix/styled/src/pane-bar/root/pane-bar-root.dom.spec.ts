import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../text/index.js')
})

type Bar = Updatable & { separation?: string }

/** The element's own stylesheet, as text. */
const sheet = (bar: HTMLElement): string =>
  [...(bar.shadowRoot?.adoptedStyleSheets ?? [])]
    .flatMap((one) => [...one.cssRules].map((rule) => rule.cssText))
    .join('\n')

/* Browser only: happy-dom lays nothing out. */
const geometry = hasLayout() ? test : (): void => {}

const LONG = 'A title far too long for the narrow bar it has been given here'

describe('pane bar', () => {
  test('puts what the pane shows at the start and its controls at the end', async () => {
    const bar = await mount(
      '<helix-pane-bar><span>Inbox</span><button slot="end">Filter</button></helix-pane-bar>',
    )
    const start = part(bar, 'start')?.querySelector('slot') as HTMLSlotElement
    const end = part(bar, 'end')?.querySelector('slot') as HTMLSlotElement
    expect(start.assignedElements().map((one) => one.textContent)).toEqual(['Inbox'])
    expect(end.assignedElements().map((one) => one.textContent)).toEqual(['Filter'])
  })

  test('an empty end takes no room, and one that fills takes it back', async () => {
    const bar = (await mount('<helix-pane-bar>Inbox</helix-pane-bar>')) as Bar
    expect(part(bar, 'end')?.hasAttribute('data-empty')).toBe(true)
    const button = document.createElement('button')
    button.slot = 'end'
    bar.append(button)
    await new Promise((settle) => setTimeout(settle, 0))
    await bar.updateComplete
    expect(part(bar, 'end')?.hasAttribute('data-empty')).toBe(false)
  })

  test('is no landmark: a pane bar is chrome inside a page', async () => {
    const bar = await mount('<helix-pane-bar>Inbox</helix-pane-bar>')
    expect(bar.getAttribute('role')).toBeNull()
    expect(bar.shadowRoot?.querySelector('header, [role]')).toBeNull()
  })

  /**
   * Whether the title's words are laid out past the room they show in: wider
   * on one line, or onto lines past the first where a line count hides them.
   */
  const overflows = (bar: Element, room: DOMRect): boolean => {
    const range = document.createRange()
    range.selectNodeContents(bar)
    const end = bar.querySelector('[slot="end"]')
    if (end) {
      range.setEndBefore(end)
    }
    const laid = range.getBoundingClientRect()
    return laid.width > room.width + 1 || laid.height > room.height + 1
  }

  for (const [kind, title] of [
    ['words alone', LONG],
    ['a heading', `<h1 style="font: inherit; margin: 0">${LONG}</h1>`],
    ['Text with one line', `<helix-text as="h1" lines="1">${LONG}</helix-text>`],
  ]) {
    geometry(
      `a long title in ${kind} is cut short before the controls, which keep their size`,
      async () => {
        const bar = await mount(
          `<helix-pane-bar style="inline-size: 240px">${title}<button slot="end" style="inline-size: 64px">Filter</button></helix-pane-bar>`,
        )
        await customElements.whenDefined('helix-text')
        const start = part(bar, 'start') as HTMLElement
        const button = bar.querySelector('button') as HTMLElement
        expect(button.getBoundingClientRect().width).toBe(64)
        expect(start.getBoundingClientRect().right).toBeLessThanOrEqual(
          button.getBoundingClientRect().left,
        )
        // The words are longer than the room, so what shows of them is cut short.
        expect(overflows(bar, start.getBoundingClientRect())).toBe(true)
      },
    )
  }

  geometry('the cut is an ellipsis, for words alone and for a heading', async () => {
    for (const title of [LONG, `<h1 style="font: inherit; margin: 0">${LONG}</h1>`]) {
      const bar = await mount(
        `<helix-pane-bar style="inline-size: 240px">${title}</helix-pane-bar>`,
      )
      const slot = part(bar, 'start')?.querySelector('slot') as HTMLSlotElement
      const clipping = (slot.assignedElements()[0] as HTMLElement | undefined) ?? slot
      expect(getComputedStyle(clipping).textOverflow).toBe('ellipsis')
      expect(getComputedStyle(clipping).overflowX).toBe('clip')
    }
  })

  test('every Icon Button in it takes one size, the tight control', async () => {
    const bar = await mount('<helix-pane-bar>Inbox</helix-pane-bar>')
    expect(sheet(bar)).toContain(
      '--icon-button-size: var(--pane-bar-control-size, var(--helix-size-control-tight))',
    )
  })

  test('draws a hairline under it unless the separation is plain', async () => {
    const bar = (await mount('<helix-pane-bar>Inbox</helix-pane-bar>')) as Bar
    expect(bar.hasAttribute('separation')).toBe(false)
    expect(sheet(bar)).toContain(':host([separation="plain"])')
    bar.separation = 'plain'
    await bar.updateComplete
    expect(bar.getAttribute('separation')).toBe('plain')
  })
})
