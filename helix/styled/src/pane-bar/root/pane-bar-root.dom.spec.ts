import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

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

describe('pane bar', () => {
  test('puts what the pane shows at the start and its controls at the end', async () => {
    const bar = await mount(
      '<helix-pane-bar>Inbox<button slot="end">Filter</button></helix-pane-bar>',
    )
    const start = part(bar, 'start')?.querySelector('slot') as HTMLSlotElement
    const end = part(bar, 'end')?.querySelector('slot') as HTMLSlotElement
    expect(start.name).toBe('')
    expect(end.name).toBe('end')
  })

  test('is no landmark: a pane bar is chrome inside a page', async () => {
    const bar = await mount('<helix-pane-bar>Inbox</helix-pane-bar>')
    expect(bar.getAttribute('role')).toBeNull()
    expect(bar.shadowRoot?.querySelector('header, [role]')).toBeNull()
  })

  test('the start gives way with an ellipsis, and the end keeps its size', async () => {
    const bar = await mount('<helix-pane-bar>Inbox</helix-pane-bar>')
    const css = sheet(bar)
    expect(css).toMatch(/\[part="start"\] \{[^}]*text-overflow: ellipsis/)
    expect(css).toMatch(/\[part="end"\] \{[^}]*flex: none/)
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
