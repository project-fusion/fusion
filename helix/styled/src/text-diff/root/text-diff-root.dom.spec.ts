import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Browser only: happy-dom resolves no cascade. */
const cascade = hasLayout() ? test : (): void => {}

const styleOf = (host: HTMLElement, name: string): CSSStyleDeclaration =>
  getComputedStyle(part(host, name) as HTMLElement)

const mounted = async (html: string): Promise<HTMLElement> => (await mount(html)) as HTMLElement

describe('styled text diff', () => {
  test('is the headless element under the styled tag', async () => {
    const diff = await mounted('<helix-text-diff from="One" to="Two"></helix-text-diff>')
    expect(part(diff, 'removed')?.textContent).toContain('One')
  })

  cascade('strikes what went, and marks what came by a wash and no line', async () => {
    const diff = await mounted(
      '<helix-text-diff from="We are open on weekdays." to="We are open every day."></helix-text-diff>',
    )
    expect(styleOf(diff, 'removed').textDecorationLine).toBe('line-through')
    expect(styleOf(diff, 'added').textDecorationLine).toBe('none')
    expect(styleOf(diff, 'added').color).toBe(styleOf(diff, 'text').color)
    expect(styleOf(diff, 'added').display).toBe('inline')
  })

  cascade('stacks a text replaced whole, the old one over the new', async () => {
    const diff = await mounted('<helix-text-diff from="Monday" to="Tuesday"></helix-text-diff>')
    const [went, came] = ['removed', 'added'].map((name) =>
      (part(diff, name) as HTMLElement).getBoundingClientRect(),
    ) as [DOMRect, DOMRect]
    expect(came.top).toBeGreaterThanOrEqual(went.bottom)
    expect(came.left).toBe(went.left)
  })

  cascade('takes the size of the text around it', async () => {
    const cell = await mounted(
      '<p style="font-size: 13px"><helix-text-diff from="Open today" to="Open now"></helix-text-diff></p>',
    )
    const diff = cell.querySelector('helix-text-diff') as HTMLElement
    expect(styleOf(diff, 'text').fontSize).toBe('13px')
  })
})
