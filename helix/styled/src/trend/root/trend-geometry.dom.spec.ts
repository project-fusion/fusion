import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* How far a length is from a whole number of pixels. */
const fraction = (length: number): number => Math.abs(length - Math.round(length))

type Trend = HTMLElement & { updateComplete: Promise<unknown> }

/* The line was 15.6 pixels, so the arrow centered on it started off the grid. */
if (hasLayout()) {
  describe('the line a trend is set on', () => {
    test('is a whole number of pixels tall, and the arrow starts on one', async () => {
      const trend = (await mount(
        '<helix-trend value="12.4" direction="up"></helix-trend>',
      )) as Trend
      await trend.updateComplete
      const host = trend.getBoundingClientRect()
      const icon = (part(trend, 'icon') as HTMLElement).getBoundingClientRect()
      expect(icon.height).toBeGreaterThan(0)
      expect(fraction(host.height)).toBeLessThan(0.02)
      expect(fraction(icon.top - host.top)).toBeLessThan(0.02)
    })
  })
}
