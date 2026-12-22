import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount as mountMarkup, registerDom } from '@fusion.dev/helix-testing/dom'
import type { CellCommitDetail } from '../index.js'

/* Editable cells: the keys that open, save and put back a cell, the rules,
   the requests a page can refuse or hold, booleans in place, and batch edits. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

interface Table extends HTMLElement {
  batchEdits: boolean
  commitEdit: (rows?: number, columns?: number) => Promise<boolean>
  discardEdits: () => void
  editCell: (row: Record<string, unknown>, field: string, typed?: string) => boolean
  rows: readonly Record<string, unknown>[]
  saveEdits: () => void
  unsavedCount: number
  updateComplete: Promise<unknown>
}

const table = async (attrs = ''): Promise<Table> => {
  const element =
    (await mountMarkup(`<helix-headless-data-table label="Invoices" row-key="id" ${attrs}>
    <helix-headless-table-column field="id">Invoice</helix-headless-table-column>
    <helix-headless-table-column field="owner" editable required>Owner</helix-headless-table-column>
    <helix-headless-table-column field="amount" type="number" editable min="0">Amount</helix-headless-table-column>
    <helix-headless-table-column field="paid" type="boolean" editable>Paid</helix-headless-table-column>
  </helix-headless-data-table>`)) as Table
  element.rows = [
    { amount: 8250, id: 'A', owner: 'Ada', paid: false },
    { amount: 600, id: 'B', owner: 'Lin', paid: true },
  ]
  await settle(element)
  return element
}

const settle = async (element: Table): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) {
    await element.updateComplete
    await new Promise((resolve) => setTimeout(resolve))
  }
}

const cell = (element: Table, row: number, column: number): HTMLElement =>
  element.shadowRoot?.querySelector(
    `[data-row="${row}"] > [data-column="${column}"]`,
  ) as HTMLElement
const editor = (element: Table): (HTMLElement & { value: unknown }) | null =>
  element.shadowRoot?.querySelector('[part~="cell-editing"] [part="editor"]') ?? null
const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, composed: true, key, ...init }),
  )
}
const type = async (element: Table, value: string): Promise<void> => {
  const field = editor(element) as HTMLElement & { value: unknown }
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  await settle(element)
}

describe('an editable cell', () => {
  test('is marked, and a cell of a column that is not editable is not', async () => {
    const element = await table()
    expect(cell(element, 0, 1).getAttribute('part')).toContain('cell-editable')
    expect(cell(element, 0, 0).getAttribute('part')).not.toContain('cell-editable')
  })

  test('is its field at rest, in every row, and only an open cell is marked open', async () => {
    const element = await table()
    expect(cell(element, 0, 1).querySelector('[part="editor"]')?.localName).toBe(
      'helix-headless-input',
    )
    expect(cell(element, 1, 2).querySelector('[part="editor"]')?.localName).toBe(
      'helix-headless-number-input',
    )
    expect(cell(element, 0, 1).getAttribute('part')).toContain('cell-field')
    expect(cell(element, 0, 1).getAttribute('part')).not.toContain('cell-editing')
    expect(cell(element, 0, 0).querySelector('[part="editor"]')).toBeNull()
  })

  test('opens when its field is reached, asking first, and a refusal puts focus on the cell', async () => {
    const element = await table()
    const heard: string[] = []
    element.addEventListener('helix-before-cell-edit', (event) => {
      heard.push(event.detail.field)
      event.preventDefault()
    })
    cell(element, 0, 1)
      .querySelector('[part="editor"]')
      ?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    await settle(element)
    expect(heard).toEqual(['owner'])
    expect(editor(element)).toBeNull()
  })

  test('saves the cell it leaves when another is reached', async () => {
    const element = await table()
    element.editCell(element.rows[0] as Record<string, unknown>, 'owner')
    await settle(element)
    await type(element, 'Mae')
    cell(element, 1, 2)
      .querySelector('[part="editor"]')
      ?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    await settle(element)
    expect(element.rows[0]?.owner).toBe('Mae')
    expect(cell(element, 1, 2).getAttribute('part')).toContain('cell-editing')
  })

  test('opens with Enter in the field its type picks, and Enter saves and moves down', async () => {
    const element = await table()
    let saved: CellCommitDetail | undefined
    element.addEventListener('helix-cell-commit', (event) => (saved = event.detail))
    cell(element, 0, 2).focus()
    press(cell(element, 0, 2), 'Enter')
    await settle(element)
    expect(editor(element)?.localName).toBe('helix-headless-number-input')
    expect(cell(element, 0, 2).getAttribute('part')).toContain('cell-editing')
    await type(element, '9100')
    press(editor(element) as HTMLElement, 'Enter')
    await settle(element)
    expect(editor(element)).toBeNull()
    expect(element.rows[0]?.amount).toBe(9100)
    expect(saved).toMatchObject({ field: 'amount', key: 'A', previous: 8250, value: 9100 })
    expect(element.shadowRoot?.activeElement).toBe(cell(element, 1, 2))
  })

  test('opens on a typed character, which replaces the value', async () => {
    const element = await table()
    cell(element, 0, 1).focus()
    press(cell(element, 0, 1), 'Z')
    await settle(element)
    expect(editor(element)?.value).toBe('Z')
  })

  test('puts the old value back with Escape', async () => {
    const element = await table()
    element.editCell(element.rows[0] as Record<string, unknown>, 'owner')
    await settle(element)
    await type(element, 'Mae')
    press(editor(element) as HTMLElement, 'Escape')
    await settle(element)
    expect(editor(element)).toBeNull()
    expect(element.rows[0]?.owner).toBe('Ada')
  })

  test('saves with Tab and moves to the next cell', async () => {
    const element = await table()
    element.editCell(element.rows[1] as Record<string, unknown>, 'owner')
    await settle(element)
    await type(element, 'Mae')
    press(editor(element) as HTMLElement, 'Tab')
    await settle(element)
    expect(element.rows[1]?.owner).toBe('Mae')
    expect(element.shadowRoot?.activeElement).toBe(cell(element, 1, 2))
  })

  test('stays open on a value a rule refuses, with the message', async () => {
    const element = await table()
    element.editCell(element.rows[0] as Record<string, unknown>, 'amount')
    await settle(element)
    await type(element, '-40')
    press(editor(element) as HTMLElement, 'Enter')
    await settle(element)
    expect(editor(element)).not.toBeNull()
    expect(cell(element, 0, 2).getAttribute('part')).toContain('cell-invalid')
    expect(element.shadowRoot?.querySelector('[part="cell-message"]')?.textContent).toBe(
      'Enter 0 or more.',
    )
    expect(editor(element)?.getAttribute('aria-describedby')).toBe('edit-message')
  })

  test('asks first, and a refused edit never opens', async () => {
    const element = await table()
    element.addEventListener('helix-before-cell-edit', (event) => event.preventDefault())
    expect(element.editCell(element.rows[0] as Record<string, unknown>, 'owner')).toBe(false)
  })

  test('waits on a check the page passes, shows it saving, and stays open on its message', async () => {
    const element = await table()
    let settleCheck: (message: string | undefined) => void = () => undefined
    element.addEventListener('helix-before-cell-commit', (event) =>
      event.detail.waitUntil(new Promise((resolve) => (settleCheck = resolve))),
    )
    element.editCell(element.rows[0] as Record<string, unknown>, 'owner')
    await settle(element)
    await type(element, 'Taken')
    const saving = element.commitEdit()
    await settle(element)
    expect(cell(element, 0, 1).getAttribute('part')).toContain('cell-saving')
    expect(
      (cell(element, 0, 1).querySelector('[part="editor"]') as HTMLElement & { value: string })
        .value,
    ).toBe('Taken')
    settleCheck('That owner has left.')
    expect(await saving).toBe(false)
    await settle(element)
    expect(element.shadowRoot?.querySelector('[part="cell-message"]')?.textContent).toBe(
      'That owner has left.',
    )
    expect(element.rows[0]?.owner).toBe('Ada')
  })
})

test('the Enter that ends a composed word saves nothing and keeps the cell open', async () => {
  const element = await table()
  cell(element, 0, 1).focus()
  press(cell(element, 0, 1), 'Enter')
  await settle(element)
  await type(element, '東京')
  const field = editor(element) as HTMLElement
  press(field, 'Enter', { isComposing: true })
  await settle(element)
  expect(editor(element) !== null).toBe(true)
  press(field, 'Enter')
  await settle(element)
  expect(editor(element) === null).toBe(true)
})

describe('what opens a cell with the pointer', () => {
  test('a single click, by default', async () => {
    const element = await table()
    cell(element, 0, 1).click()
    await settle(element)
    expect(editor(element)).not.toBeNull()
  })

  test('a double click under edit-on="double-click", and a single click does not', async () => {
    const element = await table('edit-on="double-click"')
    cell(element, 0, 1).click()
    await settle(element)
    expect(editor(element)).toBeNull()
    cell(element, 0, 1).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))
    await settle(element)
    expect(editor(element)).not.toBeNull()
  })

  test('a click on the open field stays in it', async () => {
    const element = await table()
    cell(element, 0, 1).click()
    await settle(element)
    await type(element, 'Mae')
    ;(editor(element) as HTMLElement).click()
    await settle(element)
    expect(editor(element)?.value).toBe('Mae')
  })
})

test('a boolean toggles in place, with Space, and no field opens', async () => {
  const element = await table()
  cell(element, 0, 3).focus()
  press(cell(element, 0, 3), ' ')
  await settle(element)
  expect(editor(element)).toBeNull()
  expect(element.rows[0]?.paid).toBe(true)
})

test('under batch-edits, a saved cell is held unsaved until Save', async () => {
  const element = await table('batch-edits')
  element.editCell(element.rows[0] as Record<string, unknown>, 'owner')
  await settle(element)
  await type(element, 'Mae')
  await element.commitEdit()
  await settle(element)
  expect(element.rows[0]?.owner).toBe('Ada')
  expect(cell(element, 0, 1).getAttribute('part')).toContain('cell-unsaved')
  expect(element.shadowRoot?.querySelector('[part="edits-count"]')?.textContent).toBe(
    '1 unsaved change',
  )
  element.shadowRoot?.querySelector<HTMLElement>('[part="edits-save"]')?.click()
  await settle(element)
  expect(element.rows[0]?.owner).toBe('Mae')
  expect(element.unsavedCount).toBe(0)
})

/* Two edits of one row. Each save replaces the row with a copy, and a page may
   set `rows` again at any time, so an edit has to follow its row. */

const reach = async (element: Table, row: number, column: number): Promise<void> => {
  cell(element, row, column)
    .querySelector('[part="editor"]')
    ?.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
  await settle(element)
}
const row = (element: Table, at = 0): Record<string, unknown> =>
  element.rows[at] as Record<string, unknown>
const edit = async (element: Table, at: number, field: string, value: string): Promise<void> => {
  element.editCell(row(element, at), field)
  await settle(element)
  await type(element, value)
}
const unkeyed = async (attrs = ''): Promise<Table> => {
  const element = await table(attrs)
  element.removeAttribute('row-key')
  await settle(element)
  return element
}

describe('two edits of one row', () => {
  test('are both saved, from one cell to the next', async () => {
    const element = await table()
    const saved: string[] = []
    element.addEventListener('helix-cell-commit', (event) => saved.push(event.detail.field))
    await reach(element, 0, 1)
    await type(element, 'Mae')
    await reach(element, 0, 2)
    await type(element, '12')
    press(editor(element) as HTMLElement, 'Tab')
    await settle(element)
    expect(row(element)).toEqual({ amount: 12, id: 'A', owner: 'Mae', paid: false })
    expect(saved).toEqual(['owner', 'amount'])
  })

  test('are both written by Save, under batch-edits', async () => {
    const element = await table('batch-edits')
    for (const [field, value] of [
      ['owner', 'Mae'],
      ['amount', '12'],
    ] as const) {
      await edit(element, 0, field, value)
      await element.commitEdit()
    }
    expect(element.unsavedCount).toBe(2)
    element.saveEdits()
    expect(row(element)).toEqual({ amount: 12, id: 'A', owner: 'Mae', paid: false })
    expect(element.unsavedCount).toBe(0)
  })

  test('are both saved where one is under a check while the other is made', async () => {
    const element = await table()
    let pass: () => void = () => undefined
    element.addEventListener('helix-before-cell-commit', (event) => {
      if (event.detail.field === 'owner') {
        event.detail.waitUntil(new Promise<void>((resolve) => (pass = resolve)))
      }
    })
    await edit(element, 0, 'owner', 'Mae')
    const saving = element.commitEdit()
    await edit(element, 0, 'amount', '12')
    await element.commitEdit()
    pass()
    expect(await saving).toBe(true)
    expect(row(element)).toEqual({ amount: 12, id: 'A', owner: 'Mae', paid: false })
  })

  test('of one cell are written in the order they were made, whichever check ends first', async () => {
    const element = await table()
    const passes: (() => void)[] = []
    element.addEventListener('helix-before-cell-commit', (event) =>
      event.detail.waitUntil(new Promise<void>((resolve) => passes.push(resolve))),
    )
    await edit(element, 0, 'owner', 'First')
    const first = element.commitEdit()
    await edit(element, 0, 'owner', 'Second')
    const second = element.commitEdit()
    passes[1]?.()
    await settle(element)
    passes[0]?.()
    await Promise.all([first, second])
    expect(row(element).owner).toBe('Second')
  })
})

describe('a refused value', () => {
  test('stays open when another cell is reached', async () => {
    const element = await table()
    await edit(element, 0, 'amount', '-40')
    await reach(element, 1, 1)
    expect(cell(element, 0, 2).getAttribute('part')).toContain('cell-invalid')
    expect(editor(element)?.value).toBe('-40')
  })

  test('waits for the cell a reader has gone on to, and keeps what they typed there', async () => {
    const element = await table()
    let refuse: (message: string) => void = () => undefined
    element.addEventListener('helix-before-cell-commit', (event) => {
      if (event.detail.value === 'Taken') {
        event.detail.waitUntil(new Promise<string>((resolve) => (refuse = resolve)))
      }
    })
    await edit(element, 0, 'owner', 'Taken')
    void element.commitEdit()
    await edit(element, 1, 'owner', 'Mae')
    refuse('That owner has left.')
    await settle(element)
    expect(cell(element, 1, 1).getAttribute('part')).toContain('cell-editing')
    expect(editor(element)?.value).toBe('Mae')
    await element.commitEdit()
    await settle(element)
    expect(row(element, 1).owner).toBe('Mae')
    expect(cell(element, 0, 1).getAttribute('part')).toContain('cell-invalid')
    expect(editor(element)?.value).toBe('Taken')
  })
})

describe('rows set again under an edit', () => {
  const fresh = (): Record<string, unknown>[] => [
    { amount: 1, id: 'C', owner: 'New', paid: false },
    { amount: 601, id: 'B', owner: 'Lin', paid: true },
    { amount: 8251, id: 'A', owner: 'Ada', paid: false },
  ]

  test('keep the open cell on its row, by key, with what is typed', async () => {
    const element = await table()
    await edit(element, 0, 'owner', 'Mae')
    element.rows = fresh()
    await settle(element)
    expect(cell(element, 2, 1).getAttribute('part')).toContain('cell-editing')
    await element.commitEdit()
    expect(element.rows.map((one) => one.owner)).toEqual(['New', 'Lin', 'Mae'])
    expect(row(element, 2).amount).toBe(8251)
  })

  test('show their value in an open field nobody typed in, and closing it keeps that value', async () => {
    const element = await table()
    element.editCell(row(element), 'amount')
    await settle(element)
    element.rows = fresh()
    await settle(element)
    expect(String(editor(element)?.value)).toBe('8251')
    await element.commitEdit()
    expect(row(element, 2).amount).toBe(8251)
  })

  test('keep unsaved changes on their rows, and through a moment with no rows', async () => {
    const element = await table('batch-edits')
    await edit(element, 0, 'owner', 'Mae')
    await element.commitEdit()
    element.rows = []
    await settle(element)
    expect(element.unsavedCount).toBe(0)
    element.rows = fresh()
    await settle(element)
    expect(element.unsavedCount).toBe(1)
    element.saveEdits()
    expect(element.rows.map((one) => one.owner)).toEqual(['New', 'Lin', 'Mae'])
  })

  test('close the cell of a row that is gone, and write nothing', async () => {
    const element = await table()
    const saved: unknown[] = []
    element.addEventListener('helix-cell-commit', (event) => saved.push(event.detail))
    await edit(element, 0, 'owner', 'Mae')
    element.rows = fresh().slice(0, 2)
    await settle(element)
    expect(editor(element)).toBeNull()
    expect(await element.commitEdit()).toBe(false)
    expect(element.rows.map((one) => one.owner)).toEqual(['New', 'Lin'])
    expect(saved).toEqual([])
  })

  test('write nothing for a row removed while its check was under way', async () => {
    const element = await table()
    let pass: () => void = () => undefined
    element.addEventListener('helix-before-cell-commit', (event) =>
      event.detail.waitUntil(new Promise<void>((resolve) => (pass = resolve))),
    )
    await edit(element, 0, 'owner', 'Mae')
    const saving = element.commitEdit()
    element.rows = fresh().slice(0, 2)
    pass()
    expect(await saving).toBe(false)
    expect(element.rows.map((one) => one.owner)).toEqual(['New', 'Lin'])
  })

  test('never move an edit to another row with the same key', async () => {
    const element = await table('batch-edits')
    element.rows = [
      { amount: 1, id: 'A', owner: 'One' },
      { amount: 2, id: 'A', owner: 'Two' },
    ]
    await settle(element)
    await edit(element, 0, 'owner', 'Mae')
    await element.commitEdit()
    element.rows = [{ amount: 3, id: 'A', owner: 'Two' }]
    await settle(element)
    element.saveEdits()
    expect(row(element).owner).toBe('Two')
  })

  test('find a row with no key by its data, and never by its place', async () => {
    const element = await unkeyed()
    await edit(element, 0, 'owner', 'Mae')
    const same = element.rows.map((one) => ({ ...one }))
    element.rows = [{ amount: 1, id: 'C', owner: 'New', paid: false }, ...same]
    await settle(element)
    expect(cell(element, 1, 1).getAttribute('part')).toContain('cell-editing')
    element.rows = element.rows.map((one) => ({ ...one, amount: 0 }))
    await settle(element)
    expect(await element.commitEdit()).toBe(false)
    expect(element.rows.map((one) => one.owner)).toEqual(['New', 'Ada', 'Lin'])
  })
})

test('an edit saved in the sorted column leaves the next edit on its own row', async () => {
  for (const make of [table, unkeyed]) {
    const element = await make('sort="owner:asc"')
    await reach(element, 0, 1)
    await type(element, 'Zed')
    await reach(element, 0, 2)
    expect(cell(element, 1, 2).getAttribute('part')).toContain('cell-editing')
    await type(element, '12')
    await element.commitEdit()
    expect(element.rows.map((one) => [one.owner, one.amount])).toEqual([
      ['Zed', 12],
      ['Lin', 600],
    ])
  }
})

test('typing on after the row went away opens no other cell', async () => {
  const element = await table()
  await edit(element, 0, 'owner', 'Mae')
  editor(element)?.focus()
  element.rows = element.rows.slice(1)
  await settle(element)
  press(cell(element, 0, 1), 'x')
  await settle(element)
  expect(editor(element)).toBeNull()
})
