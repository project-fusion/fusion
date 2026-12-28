import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount as mountMarkup, registerDom } from '@fusion.dev/helix-testing/dom'

/* Rows that open to a detail. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

type Row = Record<string, unknown>
interface Table extends HTMLElement {
  expanded: string
  rowDetail: ((row: Row) => unknown) | undefined
  rows: readonly Row[]
  updateComplete: Promise<unknown>
}

const ROWS: readonly Row[] = [
  { id: 'a', name: 'Alpha', note: 'First note' },
  { id: 'b', name: 'Bravo' },
  { id: 'c', name: 'Charlie', note: 'Third note' },
]

const settle = async (element: Table): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) {
    await element.updateComplete
    await new Promise((resolve) => setTimeout(resolve))
  }
}

const table = async (attrs = '', rowDetail = (row: Row): unknown => row.note): Promise<Table> => {
  const element =
    (await mountMarkup(`<helix-headless-data-table ${attrs} label="Notes" row-key="id">
    <helix-headless-table-column field="name" sortable>Name</helix-headless-table-column>
    <helix-headless-table-column field="id">Id</helix-headless-table-column>
  </helix-headless-data-table>`)) as Table
  element.rowDetail = rowDetail
  element.rows = ROWS
  await settle(element)
  return element
}

const all = (element: Table, selector: string): HTMLElement[] => [
  ...(element.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
]
const buttons = (element: Table): HTMLElement[] => all(element, '[part="expand-button"]')
const details = (element: Table): string[] =>
  all(element, '[part="detail-cell"]').map((cell) => cell.textContent?.trim() ?? '')
const focused = (element: Table): Element | null | undefined => element.shadowRoot?.activeElement
const key = async (element: Table, name: string): Promise<void> => {
  focused(element)?.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: name }),
  )
  await settle(element)
}

describe('a row that opens to a detail', () => {
  test('leads with a button named for it, and one with nothing to show has none', async () => {
    const element = await table()
    expect(buttons(element).map((button) => button.getAttribute('aria-label'))).toEqual([
      'Expand Alpha',
      'Expand Charlie',
    ])
    expect(all(element, '[part="expand"]')).toHaveLength(3)
    expect(details(element)).toEqual([])
  })

  test('asks, opens, and tells, and closes again', async () => {
    const element = await table()
    const heard: string[] = []
    for (const name of ['helix-before-expand', 'helix-expand']) {
      element.addEventListener(name, (event) =>
        heard.push(`${name} ${(event as CustomEvent<{ value: string }>).detail.value}`),
      )
    }
    buttons(element)[1]?.click()
    buttons(element)[0]?.click()
    await settle(element)
    expect(heard).toEqual([
      'helix-before-expand c',
      'helix-expand c',
      'helix-before-expand a,c',
      'helix-expand a,c',
    ])
    expect(details(element)).toEqual(['First note', 'Third note'])
    expect(buttons(element)[0]?.getAttribute('aria-expanded')).toBe('true')
    buttons(element)[0]?.click()
    await settle(element)
    expect(element.expanded).toBe('c')
  })

  test('stays shut where the page refuses', async () => {
    const element = await table()
    element.addEventListener('helix-before-expand', (event) => event.preventDefault())
    buttons(element)[0]?.click()
    await settle(element)
    expect(element.expanded).toBe('')
  })

  test('is counted as a row, and moves the ones after it', async () => {
    const element = await table('default-expanded="a,c"')
    const said = all(element, '[part~="row"], [part~="detail"]').map((row) =>
      row.getAttribute('aria-rowindex'),
    )
    expect(said).toEqual(['2', '3', '4', '5', '6'])
    expect(all(element, '[part="detail-cell"]')[0]?.getAttribute('aria-colspan')).toBe('3')
  })

  test('keeps its place under its row through a sort and a page', async () => {
    const element = await table('default-expanded="c" default-sort="name:desc" page-size="2"')
    const parts = all(element, '[part~="row"], [part~="detail"]').map(
      (row) => row.getAttribute('part')?.split(' ')[0],
    )
    expect(parts).toEqual(['row', 'detail', 'row'])
  })

  test('is nothing in a tree grid', async () => {
    const element = await table('child-field="kids"')
    expect(buttons(element)).toHaveLength(0)
  })
})

describe('the keys over an open detail', () => {
  const start = async (rowDetail?: (row: Row) => unknown): Promise<Table> => {
    const element = await table('', rowDetail)
    all(element, '[part="expand"]')[0]?.focus()
    await key(element, 'Enter')
    return element
  }

  test('Enter opens it from the cell, and focus stays', async () => {
    const element = await start()
    expect(details(element)).toEqual(['First note'])
    expect(focused(element)?.getAttribute('part')).toBe('expand')
  })

  test('Down and Up pass through it and keep the column', async () => {
    const element = await start()
    await key(element, 'ArrowRight')
    await key(element, 'ArrowDown')
    expect(focused(element)?.getAttribute('part')).toBe('detail-cell')
    await key(element, 'ArrowDown')
    expect(focused(element)?.textContent).toContain('Bravo')
    await key(element, 'ArrowUp')
    expect(focused(element)?.getAttribute('part')).toBe('detail-cell')
    await key(element, 'ArrowUp')
    expect(focused(element)?.textContent).toContain('Alpha')
    expect(all(element, '[tabindex="0"]')).toHaveLength(1)
  })

  test('Enter goes to its first control, and Escape comes back', async () => {
    const element = await start(() => {
      const button = document.createElement('button')
      button.textContent = 'Reply'
      return button
    })
    await key(element, 'ArrowDown')
    await key(element, 'Enter')
    expect(focused(element)?.textContent).toBe('Reply')
    await key(element, 'ArrowDown')
    expect(focused(element)?.textContent).toBe('Reply')
    await key(element, 'Escape')
    expect(focused(element)?.getAttribute('part')).toBe('detail-cell')
  })

  test('a detail that closes gives focus back to its row', async () => {
    const element = await start()
    await key(element, 'ArrowDown')
    element.expanded = ''
    await settle(element)
    expect(focused(element)?.getAttribute('part')).toBe('expand')
  })

  test('needs a `row-key`, and leads with nothing without one', async () => {
    const element = await table()
    element.removeAttribute('row-key')
    await settle(element)
    expect(all(element, '[part="expand"]')).toHaveLength(0)
  })

  test('Up from a detail selects the row it reaches, where the keys select', async () => {
    const element = await table('expanded="a" selectable selection-behavior="replace"')
    const row = (index: number): HTMLElement =>
      element.shadowRoot?.querySelector(
        `[part~="row"][data-row="${index}"] [part~="cell"]`,
      ) as HTMLElement
    row(1).focus()
    await key(element, 'ArrowUp')
    await key(element, 'ArrowUp')
    expect((element as unknown as { selected: string }).selected).toBe('a')
  })
})
