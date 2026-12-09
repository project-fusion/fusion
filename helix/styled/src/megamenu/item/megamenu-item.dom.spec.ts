import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, idle, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../icon/index.js')
})

/* The stylesheet the item adopts, as text. happy-dom resolves no cascade, so
   what can be held here is that a rule exists rather than that it applied. */
const sheet = (): string => {
  const declared = (customElements.get('helix-megamenu-item') as unknown as { styles: unknown })
    .styles
  return (Array.isArray(declared) ? declared : [declared])
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
    .replace(/\s+/g, ' ')
}

describe('megamenu item', () => {
  test('draws a row with a description or an icon as a grid, and a bare name as a plain link', () => {
    const css = sheet()
    expect(css).toContain(':host(:state(has-description)) [part="link"]')
    expect(css).toContain('grid-template-columns: auto minmax(0, 1fr)')
    expect(css).toMatch(/\[part="link"\] ?\{ ?align-items: ?center/)
  })

  test('marks the current page with a dot on a row with no icon', () => {
    expect(sheet()).toContain(
      ':host([current="page"]:state(has-description):not(:state(has-icon))) [part="link"]::before',
    )
  })

  if (hasLayout()) {
    test('in a browser, puts the icon beside the name and the line under the name', async () => {
      const item = await mount(`<helix-megamenu-item href="#a">
        <helix-icon name="cube" slot="icon"></helix-icon>
        Projects
        <span slot="description">Plan and track work.</span>
      </helix-megamenu-item>`)
      await idle()
      const icon = item.querySelector('helix-icon') as HTMLElement
      const name = (part(item, 'name') as HTMLElement).getBoundingClientRect()
      const line = (
        item.querySelector('[slot="description"]') as HTMLElement
      ).getBoundingClientRect()
      expect(icon.getBoundingClientRect().right).toBeLessThanOrEqual(name.left)
      expect(line.top).toBeGreaterThanOrEqual(name.bottom)
      expect(Math.round(line.left)).toBe(Math.round(name.left))
    })
  }
})
