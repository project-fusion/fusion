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

    test('open and close over time, and the rows below move with them', async () => {
      const tree = (await mount(
        '<helix-object-inspector style="--object-inspector-open-duration: 400ms; --object-inspector-open-easing: linear"></helix-object-inspector>',
      )) as Inspector
      tree.value = { lines: [1, 2, 3, 4], paid: true }
      await tree.updateComplete
      const box = tree.shadowRoot?.querySelector('[part="tree"]') as HTMLElement
      const branch = tree.shadowRoot?.querySelector('[data-index="1"]') as HTMLElement
      const height = () => box.getBoundingClientRect().height
      const moves = () =>
        box.getAnimations({ subtree: true }).filter((one) => !('transitionProperty' in one))
      const at = (time: number) => {
        for (const move of moves()) {
          move.pause()
          move.currentTime = time
        }
      }
      const shut = height()
      const row = branch.getBoundingClientRect().height
      branch.click()
      await tree.updateComplete
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        expect(moves()).toHaveLength(0)
        return
      }
      at(200)
      expect(Math.abs(height() - (shut + row * 2))).toBeLessThan(1)
      for (const move of moves()) {
        move.finish()
      }
      expect(Math.abs(height() - (shut + row * 4))).toBeLessThan(1)
      branch.click()
      await tree.updateComplete
      expect(box.querySelectorAll('[data-index]')).toHaveLength(3)
      expect(box.querySelector('[inert]')?.getAttribute('aria-hidden')).toBe('true')
      at(100)
      expect(Math.abs(height() - (shut + row * 3))).toBeLessThan(1)
      for (const move of moves()) {
        move.finish()
      }
      await new Promise((done) => setTimeout(done, 50))
      expect(box.querySelector('[inert]')).toBe(null)
      expect(Math.abs(height() - shut)).toBeLessThan(1)
    })
    test('go on closing while another branch closes, or the same paths are written', async () => {
      const tree = (await mount(
        '<helix-object-inspector style="--object-inspector-open-duration: 400ms"></helix-object-inspector>',
      )) as Inspector & { expanded: readonly string[] }
      tree.value = { one: [1, 2], two: [3, 4] }
      await tree.updateComplete
      const box = tree.shadowRoot?.querySelector('[part="tree"]') as HTMLElement
      const press = async (key: string) => {
        const rows = [...box.querySelectorAll<HTMLElement>('[data-index]')]
        rows.find((row) => row.textContent?.trim().startsWith(key))?.click()
        await tree.updateComplete
      }
      await press('one')
      await press('two')
      for (const move of box.getAnimations({ subtree: true })) {
        move.finish()
      }
      const copies = () => [...box.querySelectorAll('[inert]')]
      await press('one')
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        expect(copies()).toHaveLength(0)
        return
      }
      const [first] = copies()
      expect(first).toBeDefined()
      tree.expanded = [...tree.expanded]
      await tree.updateComplete
      expect(copies()).toHaveLength(1)
      expect(copies()[0] === first).toBe(true)
      await press('two')
      expect(copies()).toHaveLength(2)
      expect(copies()[0] === first).toBe(true)
      await press('one')
      expect(copies()[0] === first).toBe(false)
      expect(copies()).toHaveLength(1)
      tree.value = { other: 1 }
      await tree.updateComplete
      expect(copies()).toHaveLength(0)
    })
  })
}
