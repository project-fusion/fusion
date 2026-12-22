import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount as mountMarkup, registerDom } from '@fusion.dev/helix-testing/dom'

/* The arranged result is held between renders. Counted by how often a sort
   reads a column, and checked against everything that changes the order. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

type Row = Record<string, unknown>
interface Table extends HTMLElement {
  editCell: (row: Row, field: string) => boolean
  filter: string
  matched: number
  requestUpdate: () => void
  rows: readonly Row[]
  sort: string
  updateComplete: Promise<unknown>
}
interface Column extends HTMLElement {
  compare: ((row: Row) => unknown) | undefined
}

const COUNT = 200
const table = async (): Promise<Table> => {
  const element = (await mountMarkup(`<helix-headless-data-table
      label="People" row-key="id" page-size="3" sort="name:asc" selectable>
    <helix-headless-table-column field="name" sortable editable>Name</helix-headless-table-column>
    <helix-headless-table-column field="size" type="number">Size</helix-headless-table-column>
  </helix-headless-data-table>`)) as Table
  element.rows = Array.from({ length: COUNT }, (_, at) => ({
    id: String(at),
    name: `n${(at * 37) % COUNT}`,
    size: at,
  }))
  await element.updateComplete
  return element
}
const names = (element: Table): string[] =>
  [...(element.shadowRoot?.querySelectorAll<HTMLElement>('[data-row]') ?? [])].map((row) =>
    String((row.querySelector('[part="editor"]') as HTMLElement & { value: string }).value),
  )

describe('the arranged result', () => {
  test('is sorted once, however often the table renders', async () => {
    const element = await table()
    let reads = 0
    const column = element.querySelector('[field="name"]') as Column
    column.compare = (row) => {
      reads += 1
      return row.name
    }
    element.requestUpdate()
    await element.updateComplete
    reads = 0
    element.requestUpdate()
    await element.updateComplete
    /* One read of each row to see that nothing changed, and those of the cells drawn. */
    expect(reads).toBeLessThan(COUNT * 2)
  })

  test('follows new rows, a sort, a filter, and a value saved in a cell', async () => {
    const element = await table()
    expect(names(element)).toEqual(['n0', 'n1', 'n2'])
    element.sort = 'name:desc'
    await element.updateComplete
    expect(names(element)).toEqual(['n199', 'n198', 'n197'])
    element.filter = 'n19'
    await element.updateComplete
    expect(element.matched).toBe(11)
    element.filter = ''
    element.rows = [...element.rows, { id: 'z', name: 'z', size: 0 }]
    await element.updateComplete
    expect(names(element)[0]).toBe('z')
  })

  test('follows a row changed in place, once an update is asked for', async () => {
    const element = await table()
    ;(element.rows[5] as Row).name = 'a first'
    element.requestUpdate()
    await element.updateComplete
    expect(names(element)[0]).toBe('a first')
    ;(element.rows as Row[]).push({ id: 'y', name: 'a before', size: 0 })
    element.requestUpdate()
    await element.updateComplete
    expect(names(element).slice(0, 2)).toEqual(['a before', 'a first'])
  })

  test("follows a column's compare", async () => {
    const element = await table()
    const column = element.querySelector('[field="name"]') as Column
    column.compare = (row) => -(row.size as number)
    element.requestUpdate()
    await element.updateComplete
    expect(names(element)[0]).toBe(String(element.rows[COUNT - 1]?.name))
  })
})
