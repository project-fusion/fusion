import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Panel = HTMLElement & { updateComplete: Promise<unknown> }

const panelIn = async (style: string): Promise<{ column: HTMLElement; panel: Panel }> => {
  const column = await mount(
    `<div style="${style}"><helix-table-export for="none"></helix-table-export></div>`,
  )
  const panel = column.querySelector('helix-table-export') as Panel
  await panel.updateComplete
  return { column, panel }
}

/* 280 was the panel's least width whatever held it, so a 280 pixel page with
   24 pixels of padding scrolled sideways. */
if (hasLayout()) {
  describe('how wide the panel is', () => {
    test('is its column, where the column is narrower than 280', async () => {
      const { column, panel } = await panelIn('inline-size: 232px')
      expect(panel.getBoundingClientRect().width).toBeCloseTo(232, 0)
      expect(column.scrollWidth).toBe(232)
    })

    test('is 280 where the panel sizes what holds it, as a popover does', async () => {
      const { column, panel } = await panelIn('inline-size: fit-content')
      expect(panel.getBoundingClientRect().width).toBeCloseTo(280, 0)
      expect(column.getBoundingClientRect().width).toBeCloseTo(280, 0)
    })

    test('starts its first group at the top of the panel', async () => {
      const { panel } = await panelIn('inline-size: 320px')
      const first = panel.shadowRoot?.querySelector('[part="rows"]') as HTMLElement
      expect(first.getBoundingClientRect().top).toBeCloseTo(panel.getBoundingClientRect().top, 0)
    })
  })
}
