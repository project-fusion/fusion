import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mount as mountMarkup, registerDom } from '@fusion.dev/helix-testing/dom'

/* A range of cells to select and copy. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

afterEach(() => {
  document.dir = ''
})

type Row = Record<string, unknown>
interface Table extends HTMLElement {
  rows: readonly Row[]
  sort: string
  updateComplete: Promise<unknown>
}

const ROWS: readonly Row[] = [
  { a: 1, b: '=2', c: 3, id: 'x' },
  { a: 4, b: 5, c: 6, id: 'y' },
  { a: 7, b: 8, c: 9, id: 'z' },
]

const settle = async (element: Table): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) {
    await element.updateComplete
    await new Promise((resolve) => setTimeout(resolve))
  }
}

const table = async (attrs = 'selectable-cells'): Promise<Table> => {
  const element =
    (await mountMarkup(`<helix-headless-data-table ${attrs} label="Numbers" row-key="id">
    <helix-headless-table-column field="a" sortable>A</helix-headless-table-column>
    <helix-headless-table-column field="b">B</helix-headless-table-column>
    <helix-headless-table-column field="c">C</helix-headless-table-column>
  </helix-headless-data-table>`)) as Table
  element.rows = ROWS
  await settle(element)
  return element
}

const cell = (element: Table, row: number, column: number): HTMLElement =>
  element.shadowRoot?.querySelector(
    `[part~="row"][data-row="${row}"] > [data-column="${column}"]`,
  ) as HTMLElement
const ranged = (element: Table): string =>
  [...(element.shadowRoot?.querySelectorAll('[part~="cell-ranged"]') ?? [])]
    .map((one) => one.textContent?.trim())
    .join(' ')
const key = async (element: Table, name: string, init: KeyboardEventInit = {}): Promise<void> => {
  element.shadowRoot?.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: name,
      ...init,
    }),
  )
  await settle(element)
}
const point = async (
  element: Table,
  type: string,
  at: HTMLElement,
  init: PointerEventInit = {},
): Promise<void> => {
  at.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      cancelable: true,
      composed: true,
      pointerType: 'mouse',
      ...init,
    }),
  )
  await settle(element)
}
const copied = async (element: Table): Promise<string> => {
  let text = ''
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (value: string) => {
        text = value
        return Promise.resolve()
      },
    },
  })
  await key(element, 'c', { ctrlKey: true })
  return text
}
const shift = { shiftKey: true }

describe('a range of cells', () => {
  test('grows and shrinks with Shift and the arrows, and a plain move clears it', async () => {
    const element = await table()
    cell(element, 0, 1).focus()
    await key(element, 'ArrowDown', shift)
    await key(element, 'ArrowRight', shift)
    expect(ranged(element)).toBe('=2 3 5 6')
    await key(element, 'ArrowUp', shift)
    expect(ranged(element)).toBe('=2 3')
    expect(cell(element, 0, 1).getAttribute('aria-selected')).toBe('true')
    expect(cell(element, 1, 1).getAttribute('aria-selected')).toBe('false')
    await key(element, 'ArrowDown')
    expect(ranged(element)).toBe('')
  })

  test('is copied as TSV without headings, with a formula written as text', async () => {
    const element = await table()
    cell(element, 1, 2).focus()
    await key(element, 'ArrowUp', shift)
    await key(element, 'ArrowLeft', shift)
    expect(await copied(element)).toBe("'=2\t3\r\n5\t6")
  })

  test('says its fields and keys, and both empty once Escape clears it', async () => {
    const element = await table()
    const heard: unknown[] = []
    element.addEventListener('helix-cell-select', (event) =>
      heard.push((event as CustomEvent).detail),
    )
    cell(element, 0, 0).focus()
    await key(element, 'ArrowDown', shift)
    await key(element, 'Escape')
    expect(heard).toEqual([
      { fields: ['a'], keys: ['x', 'y'] },
      { fields: [], keys: [] },
    ])
  })

  test('takes every cell with Control and A, and stops at the headings', async () => {
    const element = await table()
    cell(element, 0, 0).focus()
    await key(element, 'a', { ctrlKey: true })
    expect(ranged(element)).toBe('1 =2 3 4 5 6 7 8 9')
    await key(element, 'Escape')
    cell(element, 1, 0).focus()
    for (let press = 0; press < 3; press += 1) {
      await key(element, 'ArrowUp', shift)
    }
    expect(ranged(element)).toBe('1 4')
  })

  test('is drawn by a mouse, and grows from there with Shift', async () => {
    const element = await table()
    cell(element, 0, 0).focus()
    await point(element, 'pointerdown', cell(element, 0, 0))
    await point(element, 'pointermove', cell(element, 0, 0))
    expect(ranged(element)).toBe('')
    await point(element, 'pointermove', cell(element, 1, 1))
    await point(element, 'pointerup', cell(element, 1, 1))
    await point(element, 'pointermove', cell(element, 2, 2))
    expect(ranged(element)).toBe('1 =2 4 5')
    await key(element, 'ArrowRight', shift)
    expect(ranged(element)).toBe('1 =2 3 4 5 6')
    await point(element, 'pointerdown', cell(element, 2, 0), shift)
    expect(ranged(element)).toBe('1 4 7')
    await point(element, 'pointerdown', cell(element, 2, 0))
    expect(ranged(element)).toBe('')
  })

  test('a finger draws none', async () => {
    const element = await table()
    await point(element, 'pointerdown', cell(element, 0, 0), { pointerType: 'touch' })
    await point(element, 'pointermove', cell(element, 1, 1), { pointerType: 'touch' })
    expect(ranged(element)).toBe('')
  })

  test('stays with its rows when they are set again, and goes with a sort', async () => {
    const element = await table()
    cell(element, 1, 0).focus()
    await key(element, 'ArrowDown', shift)
    element.rows = [{ a: 0, b: 0, c: 0, id: 'new' }, ...ROWS]
    await settle(element)
    expect(ranged(element)).toBe('4 7')
    const heard: unknown[] = []
    element.addEventListener('helix-cell-select', (event) =>
      heard.push((event as CustomEvent).detail),
    )
    element.sort = 'a:desc'
    await settle(element)
    expect(ranged(element)).toBe('')
    expect(heard).toEqual([{ fields: [], keys: [] }])
  })

  test('says the rows it covers when they change, and goes with a corner', async () => {
    const element = await table()
    cell(element, 0, 0).focus()
    await key(element, 'ArrowDown', shift)
    const heard: { fields: string[]; keys: string[] }[] = []
    element.addEventListener('helix-cell-select', (event) =>
      heard.push((event as CustomEvent).detail),
    )
    const [first, ...others] = ROWS as [(typeof ROWS)[number], ...(typeof ROWS)[number][]]
    element.rows = [first, { a: 0, b: 0, c: 0, id: 'new' }, ...others]
    await settle(element)
    expect(heard.map((one) => one.keys.length)).toEqual([3])
    element.rows = others
    await settle(element)
    expect(ranged(element)).toBe('')
    expect(heard.at(-1)).toEqual({ fields: [], keys: [] })
    expect(heard).toHaveLength(2)
  })

  test('with no `row-key`, goes when the rows are set again', async () => {
    const element = await table()
    element.removeAttribute('row-key')
    await settle(element)
    cell(element, 0, 0).focus()
    await key(element, 'ArrowDown', shift)
    expect(ranged(element)).not.toBe('')
    element.rows = [...ROWS]
    await settle(element)
    expect(ranged(element)).toBe('')
  })

  test('a drag let go where nothing heard it ends at the next move', async () => {
    const element = await table()
    await point(element, 'pointerdown', cell(element, 0, 0))
    await point(element, 'pointermove', cell(element, 1, 1), { buttons: 0 })
    expect(ranged(element)).toBe('')
    await point(element, 'pointermove', cell(element, 1, 1))
    expect(ranged(element)).toBe('')
  })

  test('is off by default, and where rows are selected', async () => {
    for (const attrs of ['', 'selectable selectable-cells']) {
      const element = await table(attrs)
      cell(element, 0, 1).focus()
      await key(element, 'ArrowRight', shift)
      expect(ranged(element)).toBe('')
      expect(cell(element, 0, 1).hasAttribute('aria-selected')).toBe(false)
    }
  })
})
