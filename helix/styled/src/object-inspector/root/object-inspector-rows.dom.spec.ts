import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* How far a length is from a whole number of pixels. */
const fraction = (length: number): number => Math.abs(length - Math.round(length))

type Inspector = HTMLElement & { updateComplete: Promise<unknown>; value: unknown }

/* A row was 19.5 pixels, so every other one started on a half. */
if (hasLayout()) {
  describe('the rows of a tree', () => {
    test('are each a whole number of pixels tall, the caret by the middle', async () => {
      const tree = (await mount(
        '<helix-object-inspector label="Order"></helix-object-inspector>',
      )) as Inspector
      tree.value = { id: 'A-1', lines: [{ sku: 'x' }], paid: true }
      await tree.updateComplete
      const rows = [...(tree.shadowRoot?.querySelectorAll('[part~="row"]') ?? [])]
      expect(rows.length).toBeGreaterThan(1)
      for (const row of rows) {
        expect(fraction(row.getBoundingClientRect().height)).toBeLessThan(0.02)
        const caret = row.querySelector('[part="toggle"]')?.getBoundingClientRect()
        if (caret) {
          const box = row.getBoundingClientRect()
          const off = caret.top + caret.height / 2 - (box.top + box.height / 2)
          expect(off).toBeLessThanOrEqual(0)
          expect(off).toBeGreaterThan(-1.2)
        }
      }
    })
  })
}
