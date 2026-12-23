import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* Only a browser places a box. */
const run = hasLayout() ? test : (): void => {}

/* Every family that relies on its host to hold the region. The others hold it
   in a part of their own that is positioned. */
const FAMILIES: Record<string, string> = {
  carousel:
    '<helix-carousel label="L"><helix-carousel-slide>A</helix-carousel-slide></helix-carousel>',
  chat: '<helix-chat label="L"></helix-chat>',
  'data-table': '<helix-data-table label="L"></helix-data-table>',
  empty: '<helix-empty>Nothing yet</helix-empty>',
  find: '<helix-find open></helix-find>',
  listbox: '<helix-listbox label="L"><helix-option value="a">A</helix-option></helix-listbox>',
  log: '<helix-log label="L"></helix-log>',
  notifications: '<helix-notifications label="L"></helix-notifications>',
  pagination: '<helix-pagination label="L" total="50"></helix-pagination>',
  'table-export': '<helix-table-export></helix-table-export>',
  tree: '<helix-tree label="L"><helix-tree-item value="a">A</helix-tree-item></helix-tree>',
}

beforeAll(async () => {
  registerDom()
  await import('../../index.js')
})

describe('the region a page does not draw', () => {
  for (const [family, markup] of Object.entries(FAMILIES)) {
    run(`is placed in ${family} and not in the page`, async () => {
      const host = await mount(markup)
      host.style.marginBlockStart = '120px'
      host.style.marginInlineStart = '80px'
      const line = (part(host, 'live') as HTMLElement).getBoundingClientRect()
      const box = host.getBoundingClientRect()
      const border = getComputedStyle(host)
      expect(Math.round(line.top - box.top - Number.parseFloat(border.borderTopWidth))).toBe(0)
      expect(Math.round(line.left - box.left - Number.parseFloat(border.borderLeftWidth))).toBe(0)
    })
  }
})
