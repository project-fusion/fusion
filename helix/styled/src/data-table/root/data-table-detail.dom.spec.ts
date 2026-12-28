import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, mount, registerDom } from '@fusion.dev/helix-testing/dom'
import rowsWithADetail from '../.examples/rows-with-a-detail.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

/* Browser only: every claim here is where a box is drawn. */
const run = hasLayout() ? test : (): void => {}

type Table = HTMLElement & {
  expanded: string
  rowDetail: (row: Record<string, unknown>) => unknown
  rows: readonly Record<string, unknown>[]
}

const settle = async (): Promise<void> => {
  await idle()
  await new Promise((resolve) => setTimeout(resolve, 80))
}

const table = async (attrs: string, width: string, count: number): Promise<Table> => {
  const box = await mount(`<div style="inline-size:${width}">
    <helix-data-table label="Rows" row-key="id" ${attrs}>
      <helix-table-column field="name" width="200px">Name</helix-table-column>
      <helix-table-column field="id" width="200px">Id</helix-table-column>
    </helix-data-table></div>`)
  const element = box.querySelector('helix-data-table') as Table
  element.rowDetail = () => {
    const block = document.createElement('div')
    block.style.blockSize = '200px'
    return block
  }
  element.rows = Array.from({ length: count }, (_, index) => ({
    id: String(index),
    name: `Row ${index}`,
  }))
  await settle()
  return element
}

const part = (element: Table, name: string): HTMLElement =>
  element.shadowRoot?.querySelector(`[part~="${name}"]`) as HTMLElement

describe('an open detail', () => {
  run('stays in view while a wide table scrolls sideways', async () => {
    const element = await table('default-expanded="0"', '260px', 3)
    const box = part(element, 'table')
    const before = part(element, 'detail-cell').getBoundingClientRect()
    expect(Math.round(before.width)).toBe(260)
    box.scrollLeft = 120
    await settle()
    expect(box.scrollLeft).toBeGreaterThan(60)
    expect(
      Math.abs(part(element, 'detail-cell').getBoundingClientRect().left - before.left),
    ).toBeLessThanOrEqual(9)
  })

  run('counts in the height of a windowed table, and closing takes it back', async () => {
    const element = await table('windowed', '600px', 500)
    const box = part(element, 'table')
    /* Rows not drawn yet are guessed from the ones measured, so a figure here
       moves by a few tens of pixels as more are. */
    const shut = box.scrollHeight
    element.expanded = '1'
    await settle()
    expect(box.scrollHeight - shut).toBeGreaterThan(160)
    expect(box.scrollHeight - shut).toBeLessThan(260)
    /* Out of the window and back, the row that opened is where it was. */
    box.scrollTop = 6000
    let place = -1
    for (let turn = 0; turn < 10 && place !== box.scrollTop; turn += 1) {
      place = box.scrollTop
      await settle()
    }
    expect(box.scrollTop).toBe(place)
    expect(box.scrollHeight - shut).toBeGreaterThan(160)
    box.scrollTop = 0
    await settle()
    /* The rows drawn on the way are measured now, so against that. */
    const open = box.scrollHeight
    element.expanded = ''
    await settle()
    expect(open - box.scrollHeight).toBeGreaterThan(160)
    expect(open - box.scrollHeight).toBeLessThan(260)
  })

  run('in the example, a press opens a row', async () => {
    await example(rowsWithADetail)
    await settle()
    const element = document.getElementById('orders') as Table
    const buttons = [
      ...(element.shadowRoot?.querySelectorAll<HTMLElement>('[part="expand-button"]') ?? []),
    ]
    expect(buttons).toHaveLength(3)
    buttons[1]?.click()
    await settle()
    expect(element.expanded).toBe('1042,1041')
  })
})
