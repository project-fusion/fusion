import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* How far a length is from a whole number of pixels. */
const fraction = (length: number): number => Math.abs(length - Math.round(length))

type Notification = HTMLElement & { updateComplete: Promise<unknown> }

/* The line was 19.5 pixels, and the time, the media and the controls are all
   centered on it, so each started a quarter of a pixel off. */
if (hasLayout()) {
  describe('the first line of a notification', () => {
    test('is a whole number of pixels, and the controls start on one', async () => {
      const row = (await mount(
        '<helix-notification dismissible>Maya replied</helix-notification>',
      )) as Notification
      await row.updateComplete
      const top = row.getBoundingClientRect().top
      const trailing = (part(row, 'trailing') as HTMLElement).getBoundingClientRect()
      const controls = (part(row, 'controls') as HTMLElement).getBoundingClientRect()
      expect(fraction(trailing.height)).toBeLessThan(0.02)
      expect(fraction(controls.top - top)).toBeLessThan(0.02)
    })
  })
}
