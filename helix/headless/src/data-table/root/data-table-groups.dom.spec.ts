import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, internalsOf, mount, registerDom } from '@fusion.dev/helix-testing/dom'
import type { DataTableGroup } from '../group.js'

/* Grouped rows: a band leading each group, under one row of headings, and
   every behavior of the table held across the groups. The grouping itself,
   its keys, order and counts, is held by `group.pure.spec.ts`. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

interface Table extends HTMLElement {
  expanded: string
  filter: string
  groupKey: ((row: Record<string, unknown>) => unknown) | undefined
  groups: readonly DataTableGroup[]
  page: number
  rows: readonly Record<string, unknown>[]
  selected: string
  sort: string
  updateComplete: Promise<unknown>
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

const table = async (
  attrs = 'group-by="status"',
  rows: readonly Record<string, unknown>[] = TASKS,
): Promise<Table> => {
  const element = (await mount(`<helix-headless-data-table row-key="id" label="Tasks" ${attrs}>
    <helix-headless-table-column field="name" sortable>Name</helix-headless-table-column>
    <helix-headless-table-column field="size" type="number" sortable>Size</helix-headless-table-column>
  </helix-headless-data-table>`)) as Table
  element.rows = rows
  await settle(element)
  return element
}

const root = (element: Table): ShadowRoot => element.shadowRoot as ShadowRoot

/** Each band's name and count, and the names of the rows under it, in order. */
const layout = (element: Table): string[][] =>
  [...root(element).querySelectorAll('[part="group"]')].map((group) => [
    `${group.querySelector('[part="band-name"]')?.textContent?.trim()} (${group
      .querySelector('[part="band-count"]')
      ?.textContent?.trim()})`,
    ...[...group.querySelectorAll('[part~="row"]')].map(
      (row) => row.querySelector('[part~="cell"]')?.textContent?.trim() ?? '',
    ),
  ])

describe('a grouped table', () => {
  test('leads each group with a band of its name and its count, in the order the groups arrive', async () => {
    const element = await table()
    expect(layout(element)).toEqual([
      ['todo (2 rows)', 'Write the brief', 'Read the notes'],
      ['doing (2 rows)', 'Fix the build', 'Answer the review'],
      ['done (1 row)', 'Ship the release'],
    ])
    expect(hasState(element, 'grouped')).toBe(true)
  })

  test('draws one row of headings for every group', async () => {
    const element = await table()
    expect(root(element).querySelectorAll('[part="head"]')).toHaveLength(1)
    expect(element.querySelectorAll('helix-headless-table-column')).toHaveLength(2)
  })

  test('names and orders the groups by `groups`', async () => {
    const element = await table()
    element.groups = [
      { key: 'doing', label: 'In progress' },
      { key: 'todo', label: 'To do' },
    ]
    await settle(element)
    expect(layout(element).map((group) => group[0])).toEqual([
      'In progress (2 rows)',
      'To do (2 rows)',
      'done (1 row)',
    ])
  })

  test('names the rows with no value by `ungrouped-label`', async () => {
    const element = await table('group-by="status" ungrouped-label="Unsorted"', [
      ...TASKS,
      { id: 't6', name: 'Plan the week', size: 4 },
    ])
    expect(layout(element).at(-1)).toEqual(['Unsorted (1 row)', 'Plan the week'])
  })

  test('groups by `groupKey` over `group-by`', async () => {
    const element = await table()
    element.groupKey = (row) => ((row.size as number) > 2 ? 'Large' : 'Small')
    await settle(element)
    expect(layout(element)).toEqual([
      ['Large (3 rows)', 'Write the brief', 'Ship the release', 'Read the notes'],
      ['Small (2 rows)', 'Fix the build', 'Answer the review'],
    ])
  })

  test('sorts within each group, and the groups keep their order', async () => {
    const element = await table('group-by="status" sort="size:desc"')
    expect(layout(element)).toEqual([
      ['todo (2 rows)', 'Read the notes', 'Write the brief'],
      ['doing (2 rows)', 'Answer the review', 'Fix the build'],
      ['done (1 row)', 'Ship the release'],
    ])
  })

  test('hides a group a search leaves empty, and counts what it left', async () => {
    const element = await table()
    element.filter = 'the b'
    await settle(element)
    expect(layout(element)).toEqual([
      ['todo (1 row)', 'Write the brief'],
      ['doing (1 row)', 'Fix the build'],
    ])
  })

  test('draws no bands once the grouping is taken away', async () => {
    const element = await table()
    element.removeAttribute('group-by')
    await settle(element)
    expect(root(element).querySelectorAll('[part="group"], [part="band"]')).toHaveLength(0)
    expect(root(element).querySelectorAll('[part~="row"]')).toHaveLength(5)
    expect(root(element).querySelector('[part="table"]')?.getAttribute('role')).toBe('rowgroup')
    expect(hasState(element, 'grouped')).toBe(false)
  })

  test('is not grouped as a tree grid', async () => {
    const element = await table('group-by="status" child-field="children"')
    expect(root(element).querySelectorAll('[part="band"]')).toHaveLength(0)
  })
})

describe('the accessibility tree of a grouped table', () => {
  test('makes each group a rowgroup, named by its band', async () => {
    const element = await table()
    const table_ = root(element).querySelector('[part="table"]') as HTMLElement
    expect(table_.getAttribute('role')).toBe('presentation')
    const groups = [...root(element).querySelectorAll<HTMLElement>('[part="group"]')]
    expect(groups.map((group) => group.getAttribute('role'))).toEqual([
      'rowgroup',
      'rowgroup',
      'rowgroup',
    ])
    for (const group of groups) {
      const named = root(element).getElementById(group.getAttribute('aria-labelledby') ?? '')
      expect(named?.getAttribute('part')).toBe('band-cell')
      expect(group.contains(named)).toBe(true)
    }
  })

  test('draws the band as a row with one header cell across every column', async () => {
    const element = await table('group-by="status" selectable')
    const band = root(element).querySelector('[part="band"]') as HTMLElement
    expect(band.getAttribute('role')).toBe('row')
    const cells = [...band.children]
    expect(cells).toHaveLength(1)
    expect(cells[0]?.getAttribute('role')).toBe('rowheader')
    /* The checkbox column and the two columns. */
    expect(cells[0]?.getAttribute('aria-colspan')).toBe('3')
    expect(cells[0]?.hasAttribute('tabindex')).toBe(false)
  })

  test('counts the bands in the row indices and the row count', async () => {
    const element = await table()
    const indices = [...root(element).querySelectorAll('[part="band"], [part~="row"]')].map(
      (row) => `${row.getAttribute('part')?.split(' ')[0]} ${row.getAttribute('aria-rowindex')}`,
    )
    expect(indices).toEqual([
      'band 2',
      'row 3',
      'row 4',
      'band 5',
      'row 6',
      'row 7',
      'band 8',
      'row 9',
    ])
    /* The headings, three bands and five rows. */
    expect(internalsOf(element).ariaRowCount).toBe('9')
  })

  test('draws a band again on a page its group runs onto, at its own index', async () => {
    const element = await table('group-by="status" page-size="3"')
    element.page = 2
    await settle(element)
    expect(layout(element)).toEqual([
      ['doing (2 rows)', 'Answer the review'],
      ['done (1 row)', 'Ship the release'],
    ])
    const indices = [...root(element).querySelectorAll('[part="band"], [part~="row"]')].map((row) =>
      row.getAttribute('aria-rowindex'),
    )
    expect(indices).toEqual(['5', '7', '8', '9'])
  })
})

describe('the keys and the rows of a grouped table', () => {
  const focused = (element: Table): HTMLElement | null =>
    (root(element).activeElement as HTMLElement | null) ?? null

  const press = async (element: Table, key: string, init: KeyboardEventInit = {}) => {
    focused(element)?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, composed: true, key, ...init }),
    )
    await settle(element)
  }

  const start = async (attrs: string): Promise<Table> => {
    const element = await table(attrs)
    ;(root(element).querySelector('[part="table"] [tabindex="0"]') as HTMLElement).focus()
    await settle(element)
    return element
  }

  const rowName = (cell: HTMLElement | null): string =>
    cell?.parentElement?.querySelector('[part~="cell"]')?.textContent?.trim() ?? ''

  test('moves from the last row of a group to the first row of the next, past the band', async () => {
    const element = await start('group-by="status"')
    expect(rowName(focused(element))).toBe('Write the brief')
    await press(element, 'ArrowDown')
    expect(rowName(focused(element))).toBe('Read the notes')
    await press(element, 'ArrowDown')
    expect(rowName(focused(element))).toBe('Fix the build')
    await press(element, 'ArrowUp')
    expect(rowName(focused(element))).toBe('Read the notes')
  })

  test('selects across groups with Shift and the arrows, by key', async () => {
    const element = await start('group-by="status" selectable')
    await press(element, 'ArrowDown')
    await press(element, ' ')
    await press(element, 'ArrowDown', { shiftKey: true })
    expect(element.selected).toBe('t5,t2')
  })

  test('selects every row of every group from the heading', async () => {
    const element = await table('group-by="status" selectable')
    const all = root(element).querySelector('[part="select-all"] [part="checkbox"]') as HTMLElement
    all.dispatchEvent(
      new CustomEvent('helix-before-check', { bubbles: true, cancelable: true, composed: true }),
    )
    await settle(element)
    expect(element.selected.split(',').sort()).toEqual(['t1', 't2', 't3', 't4', 't5'])
  })

  test('turns the row grips off, as a sort does', async () => {
    const element = await table('group-by="status" reorderable-rows')
    const grips = [...root(element).querySelectorAll('[part="row-grip-button"]')]
    expect(grips).toHaveLength(5)
    expect(grips.every((grip) => grip.getAttribute('aria-disabled') === 'true')).toBe(true)
  })

  test('draws every row of its page while windowed', async () => {
    const element = await table('group-by="status" windowed')
    expect(root(element).querySelectorAll('[part~="row"]')).toHaveLength(5)
    expect(root(element).querySelectorAll('[part="before"], [part="after"]')).toHaveLength(0)
  })
})
