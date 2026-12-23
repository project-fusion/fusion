import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* How far a length is from a whole number of pixels. */
const fraction = (length: number): number => Math.abs(length - Math.round(length))

type Stat = HTMLElement & { updateComplete: Promise<unknown> }

/* The figure's line was 50.4 pixels, and what stands under it took the 0.4. */
if (hasLayout()) {
  describe('the line a figure is set on', () => {
    test('is a whole number of pixels tall', async () => {
      const stat = (await mount('<helix-stat label="Visits">1284</helix-stat>')) as Stat
      await stat.updateComplete
      const value = part(stat, 'value') as HTMLElement
      expect(fraction(Number.parseFloat(getComputedStyle(value).lineHeight))).toBeLessThan(0.02)
    })
  })
}
