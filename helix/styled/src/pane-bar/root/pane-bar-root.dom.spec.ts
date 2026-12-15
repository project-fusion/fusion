import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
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

  for (const [kind, title] of [
    ['words alone', LONG],
    ['a heading', `<h1 style="font: inherit; margin: 0">${LONG}</h1>`],
  ]) {
    geometry(
      `a long title in ${kind} ends in an ellipsis, and the controls keep their size`,
      async () => {
        const bar = await mount(
          `<helix-pane-bar style="inline-size: 240px">${title}<button slot="end" style="inline-size: 64px">Filter</button></helix-pane-bar>`,
        )
        const slot = part(bar, 'start')?.querySelector('slot') as HTMLSlotElement
        const button = bar.querySelector('button') as HTMLElement
        const clipping = (slot.assignedElements()[0] as HTMLElement | undefined) ?? slot
        expect(button.getBoundingClientRect().width).toBe(64)
        expect(getComputedStyle(clipping).textOverflow).toBe('ellipsis')
        expect(clipping.scrollWidth).toBeGreaterThan(clipping.clientWidth)
        expect(part(bar, 'start')?.getBoundingClientRect().right ?? 0).toBeLessThanOrEqual(
          button.getBoundingClientRect().left,
        )
      },
    )
  }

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
