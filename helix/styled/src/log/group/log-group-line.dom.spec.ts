import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* How far a length is from a whole number of pixels. */
const fraction = (length: number): number => Math.abs(length - Math.round(length))

type Group = HTMLElement & { updateComplete: Promise<unknown> }

/* The heading's line was 19.5 pixels, so its caret and its status mark, each
   centered on it, started a quarter of a pixel off. */
if (hasLayout()) {
  describe("a group's heading", () => {
    test('is a whole number of pixels tall, and so are the marks in it', async () => {
      const log = (await mount(
        `<helix-log label="Build"><helix-log-group heading="Install">
          <helix-log-line>Done</helix-log-line>
        </helix-log-group></helix-log>`,
      )) as Group
      const group = log.querySelector('helix-log-group') as Group
      await group.updateComplete
      const summary = (part(group, 'summary') as HTMLElement).getBoundingClientRect()
      const mark = (part(group, 'mark') as HTMLElement).getBoundingClientRect()
      expect(fraction(summary.height)).toBeLessThan(0.02)
      expect(fraction(mark.top - summary.top)).toBeLessThan(0.02)
    })
  })
}
