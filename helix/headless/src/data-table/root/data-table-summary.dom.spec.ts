import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { internalsOf, mount, registerDom } from '@fusion.dev/helix-testing/dom'
import type { ColumnSummaryContext } from '../../table/column/column-summary.js'

/* The summary row and the totals in a group's band. The arithmetic is held by
   `summary.pure.spec.ts`. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

interface Table extends HTMLElement {
  csv(): string
  filter: string
  page: number
  rows: readonly Record<string, unknown>[]
  selected: string
  sort: string
  updateComplete: Promise<unknown>
}

interface Column extends HTMLElement {
  hidden: boolean
  summary: unknown
}

const TASKS = [
  { id: 't1', name: 'Write the brief', size: 3, status: 'todo' },
  { id: 't2', name: 'Fix the build', size: 1, status: 'doing' },
  { id: 't3', name: 'Ship the release', size: 5, status: 'done' },
  { id: 't4', name: 'Answer the review', size: 2, status: 'doing' },
  { id: 't5', name: 'Read the notes', size: 8, status: 'todo' },
]

const settle = async (element: Table): Promise<void> => {
  for (let turn = 0; turn < 3; turn += 1) {
    await element.updateComplete
    await new Promise((resolve) => setTimeout(resolve))
  }
}

const table = async (attrs = '', columns = COLUMNS, rows = TASKS): Promise<Table> => {
  const element = (await mount(
    `<helix-headless-data-table row-key="id" label="Tasks" ${attrs}>${columns}</helix-headless-data-table>`,
  )) as Table
  element.rows = rows
  await settle(element)
  return element
}

const column = (field: string, attrs = ''): string =>
  `<helix-headless-table-column field="${field}" sortable ${attrs}>${field}</helix-headless-table-column>`

const COLUMNS = column('name') + column('status') + column('size', 'summary="sum"')

const root = (element: Table): ShadowRoot => element.shadowRoot as ShadowRoot
const words = (cell: Element): string => cell.textContent?.replace(/\s+/g, ' ').trim() ?? ''
const cells = (element: Table, part: string): string[] =>
  [...root(element).querySelectorAll(`[part="${part}"] > *`)].map(words)
const total = (element: Table): string[] => cells(element, 'summary')
const sized = (element: Table): Column =>
  element.querySelector('[field="size"]') as unknown as Column

describe('the summary row', () => {
  test('names itself across the columns before the first answer, and sums under the column', async () => {
    const element = await table()
    expect(total(element)).toEqual(['Total', '19'])
    const row = root(element).querySelector('[part="summary"]') as HTMLElement
    expect(row.getAttribute('role')).toBe('row')
    const [name, sum] = [...row.children] as HTMLElement[]
    expect(name?.getAttribute('role')).toBe('rowheader')
    expect(name?.getAttribute('aria-colspan')).toBe('2')
    expect(sum?.getAttribute('role')).toBe('gridcell')
    /* The headings, five rows, and this one, the last. */
    expect(internalsOf(element).ariaRowCount).toBe('7')
    expect(row.getAttribute('aria-rowindex')).toBe('7')
  })

  test('is not drawn where no column asks, where there are no rows, or in a tree grid', async () => {
    expect(total(await table('', column('name') + column('size')))).toEqual([])
    expect(total(await table('', COLUMNS, []))).toEqual([])
    expect(total(await table('child-field="items"'))).toEqual([])
    expect(internalsOf(await table('', column('name'))).ariaRowCount).toBe('6')
  })

  test('counts what passes the search, on every page, whatever the sort and the selection', async () => {
    const element = await table('page-size="2" selectable')
    expect(total(element)).toEqual(['Total', '19'])
    element.page = 3
    element.sort = 'size:desc'
    element.selected = 't1'
    await settle(element)
    expect(total(element)).toEqual(['Total', '19'])
    element.filter = 'the re'
    await settle(element)
    expect(total(element)).toEqual(['Total', '7'])
    element.filter = 'nothing'
    await settle(element)
    expect(total(element)).toEqual([])
  })

  test('shares the first cell where the first column adds up', async () => {
    const element = await table('', column('size', 'summary="sum"') + column('name'))
    expect(root(element).querySelector('[part="summary-value"]')?.textContent).toBe('19')
    expect(total(element)).toHaveLength(2)
  })

  test('takes a function, which can name its own sum or say nothing', async () => {
    const element = await table()
    sized(element).summary = ({ count, rows, sum }: ColumnSummaryContext) =>
      `${sum} in ${count} of ${rows.length}`
    await settle(element)
    expect(total(element)).toEqual(['Total', '19 in 5 of 5'])
    sized(element).summary = () => undefined
    await settle(element)
    expect(total(element)).toEqual([])
  })

  test('drops the answer with a hidden column, and follows changed rows', async () => {
    const element = await table()
    element.rows = TASKS.slice(0, 2)
    await settle(element)
    expect(total(element)).toEqual(['Total', '4'])
    sized(element).hidden = true
    await settle(element)
    expect(total(element)).toEqual([])
  })

  test('adds nothing up in server mode, where a function draws the answer it knows', async () => {
    const element = await table('mode="server" total="90"')
    expect(total(element)).toEqual([])
    sized(element).summary = ({ group }: ColumnSummaryContext) =>
      group === undefined ? 4210 : undefined
    await settle(element)
    expect(total(element)).toEqual(['Total', '4210'])
  })

  test('is left out of an export', async () => {
    const element = await table()
    expect(element.csv()).not.toContain('Total')
    expect(element.csv().split('\r\n')).toHaveLength(6)
  })

  test('is reached by the arrow keys after the last row, its name one stop', async () => {
    const element = await table('load-more')
    /* A function draws while more rows wait, and a named sum does not. */
    const size = element.querySelector('[field="size"]') as Column
    size.summary = ({ sum }: ColumnSummaryContext) => sum
    await settle(element)
    const press = async (key: string, extra: KeyboardEventInit = {}): Promise<string> => {
      const from = root(element).activeElement as HTMLElement
      from.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key,
          ...extra,
        }),
      )
      await settle(element)
      return words(root(element).activeElement as HTMLElement)
    }
    ;(root(element).querySelector('[data-row="4"] > [data-column="2"]') as HTMLElement).focus()
    await settle(element)
    await press('ArrowDown')
    expect(root(element).activeElement?.getAttribute('part')).toBe('more-cell')
    expect(await press('ArrowDown')).toBe('Total')
    expect(await press('ArrowRight')).toBe('19')
    expect(await press('ArrowLeft')).toBe('Total')
    expect(await press('End')).toBe('19')
    expect(await press('ArrowDown')).toBe('19')
    expect(root(element).querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    await press('ArrowUp')
    expect(root(element).activeElement?.getAttribute('part')).toBe('more-cell')
  })
})

describe("a group's band", () => {
  const band = (element: Table): string[][] =>
    [...root(element).querySelectorAll('[part="band"]')].map((one) => [...one.children].map(words))

  test('holds the total of its group, on every page, and the row holds them all', async () => {
    const element = await table('group-by="status" page-size="1"')
    expect(band(element)).toEqual([['todo 2 rows', '11']])
    element.page = 3
    await settle(element)
    expect(band(element)).toEqual([['doing 2 rows', '3']])
    expect(total(element)).toEqual(['Total', '19'])
  })

  test('is one cell across every column where nothing adds up', async () => {
    const element = await table('group-by="status"', column('name') + column('size'))
    expect(band(element)[0]).toEqual(['todo 2 rows'])
    expect(root(element).querySelector('[part="band-cell"]')?.getAttribute('aria-colspan')).toBe(
      '2',
    )
  })

  test('tells a function which group it is', async () => {
    const element = await table('group-by="status"')
    sized(element).summary = ({ group }: ColumnSummaryContext) => group ?? 'all'
    await settle(element)
    expect(band(element).map((one) => one[1])).toEqual(['todo', 'doing', 'done'])
    expect(total(element)).toEqual(['Total', 'all'])
  })

  test('names its group by its words alone where the first column adds up', async () => {
    const element = await table(
      'group-by="status"',
      column('size', 'summary="sum"') + column('name'),
    )
    const group = root(element).querySelector('[part="group"]') as HTMLElement
    const named = (group.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => words(root(element).getElementById(id) as HTMLElement))
    expect(named).toEqual(['todo', '2 rows'])
    expect(group.querySelector('[part="summary-value"]')?.textContent).toBe('11')
  })
})

describe('a total', () => {
  const total = (element: Table): string[] =>
    [...root(element).querySelectorAll('[part="summary"] > *')].map(words)

  test('waits while more rows are behind the button', async () => {
    expect(total(await table('load-more'))).toEqual([])
    expect(total(await table())).toEqual(['Total', '19'])
  })

  test('is copied from the cell with focus', async () => {
    const wrote: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => wrote.push(text) },
    })
    const element = await table()
    const cell = root(element).querySelector('[part="summary-cell"]') as HTMLElement
    cell.focus()
    cell.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        ctrlKey: true,
        key: 'c',
      }),
    )
    expect(wrote).toEqual(['19'])
  })
})
