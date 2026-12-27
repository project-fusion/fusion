import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../option/index.js')
})

if (hasLayout()) {
  describe('a control laid over the search row from the header', () => {
    for (const inline of ['', 'inline']) {
      test(`is what a press on it reaches${inline && ', inline'}`, async () => {
        const host = await mount(
          `<helix-command open label="Search" ${inline} style="position: relative">
            <button slot="header" style="block-size: 40px; inline-size: 40px; inset-block-start: 0; inset-inline-end: 0; position: absolute">Close</button>
            <helix-option value="a">Open file</helix-option>
          </helix-command>`,
        )
        const button = host.querySelector('button') as HTMLElement
        /* The palette rises as it opens. */
        for (let frame = 0; frame < 60; frame += 1) {
          await new Promise((done) => requestAnimationFrame(done))
        }
        const box = button.getBoundingClientRect()
        expect(box.width).toBe(40)
        expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)).toBe(
          button,
        )
      })
    }
  })
}
