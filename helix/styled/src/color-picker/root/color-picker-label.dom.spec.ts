import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* How far a length is from a whole number of pixels. */
const fraction = (length: number): number => Math.abs(length - Math.round(length))

type Picker = HTMLElement & { updateComplete: Promise<unknown> }

/* The name was 15.6 pixels tall, and every row of the picker sits under it. */
if (hasLayout()) {
  describe("a color picker's name", () => {
    test('is a whole number of pixels tall', async () => {
      const picker = (await mount(
        '<helix-color-picker label="Accent"></helix-color-picker>',
      )) as Picker
      await picker.updateComplete
      const label = (part(picker, 'label') as HTMLElement).getBoundingClientRect()
      expect(label.height).toBeGreaterThan(0)
      expect(fraction(label.height)).toBeLessThan(0.02)
    })
  })
}
