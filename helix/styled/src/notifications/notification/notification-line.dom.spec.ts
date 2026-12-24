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

    /* On touch the time and the controls are two columns, which shared the row
       and left the time in its middle. Read as the style, since a spec cannot
       turn a mouse into a finger. */
    test('gathers the time and the controls at the far edge where they drop under the words', async () => {
      const box = await mount(
        '<div style="inline-size: 240px"><helix-notification dismissible>Maya replied</helix-notification></div>',
      )
      const row = box.querySelector('helix-notification') as Notification
      await row.updateComplete
      const trailing = part(row, 'trailing') as HTMLElement
      expect(getComputedStyle(trailing).justifyContent).toBe('end')
      box.style.inlineSize = '400px'
      expect(getComputedStyle(trailing).justifyContent).toBe('normal')
    })
  })
}
