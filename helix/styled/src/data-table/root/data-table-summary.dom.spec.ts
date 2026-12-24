import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

/* Browser only: happy-dom does no layout. */
const measured = hasLayout() ? test : (): void => {}

interface Table extends HTMLElement {
  rows: readonly Record<string, unknown>[]
  updateComplete: Promise<unknown>
  view: unknown
}

const ROWS = Array.from({ length: 60 }, (_, index) => ({
  id: index,
  name: `Row ${index}`,
  size: index,
  team: index % 2 ? 'Docs' : 'Infra',
}))

const settle = async (element: Table): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) {
    await element.updateComplete
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

const table = async (attrs: string, width = 600): Promise<Table> => {
  const box = (await mount(`<div style="inline-size: ${width}px">
    <helix-data-table row-key="id" label="Rows" ${attrs}>
      <helix-table-column field="name" width="10rem">Name</helix-table-column>
      <helix-table-column field="team" width="10rem">Team</helix-table-column>
      <helix-table-column field="size" summary="sum" text-align="end" width="10rem">Size</helix-table-column>
    </helix-data-table>
  </div>`)) as HTMLElement
  const element = box.querySelector('helix-data-table') as unknown as Table
  element.rows = ROWS
  await settle(element)
  return element
}

const get = (element: Table, selector: string): HTMLElement =>
  element.shadowRoot?.querySelector(selector) as HTMLElement
const box = (element: Table, selector: string): DOMRect =>
  get(element, selector).getBoundingClientRect()

/** Where the words of a cell end. */
const ends = (cell: HTMLElement): number => {
  const range = document.createRange()
  range.selectNodeContents(cell)
  return range.getBoundingClientRect().right
}

describe('totals', () => {
  measured('end where the numbers above them end, in every form of the fill', async () => {
    for (const bleed of ['', 'bleed="inset"', 'bleed="none"']) {
      const element = await table(`group-by="team" selectable ${bleed}`)
      const edge = ends(get(element, '[part~="row"] > [part~="cell"]:last-child'))
      expect(Math.abs(ends(get(element, '[part="band-summary"]')) - edge)).toBeLessThan(1)
      expect(Math.abs(ends(get(element, '[part="summary-cell"]')) - edge)).toBeLessThan(1)
    }
  })

  measured(
    'stay at the bottom of a windowed table, and an arrow never leaves a row under them',
    async () => {
      const element = await table('windowed style="--data-table-block-size: 240px"')
      const frame = (): DOMRect => box(element, '[part="table"]')
      const row = (): DOMRect => box(element, '[part="summary"] > *')
      expect(Math.abs(row().bottom - frame().bottom)).toBeLessThan(1)
      get(element, '[data-row="0"] > [data-column="0"]').focus()
      for (let step = 0; step < 12; step += 1) {
        element.shadowRoot?.activeElement?.dispatchEvent(
          new KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            key: 'ArrowDown',
          }),
        )
        await settle(element)
      }
      const focused = element.shadowRoot?.activeElement as HTMLElement
      expect(focused.parentElement?.dataset.row).toBe('12')
      expect(focused.getBoundingClientRect().bottom).toBeLessThanOrEqual(row().top + 1.5)
      expect(Math.abs(row().bottom - frame().bottom)).toBeLessThan(1)
    },
  )

  measured('leave a grouped row in view above them, in a table given a height', async () => {
    const element = await table('group-by="team" class="tall"')
    const sheet = document.createElement('style')
    sheet.textContent = '.tall::part(table) { block-size: 240px }'
    element.before(sheet)
    get(element, '[data-row="0"] > [data-column="0"]').focus()
    for (let step = 0; step < 12; step += 1) {
      element.shadowRoot?.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: 'ArrowDown',
        }),
      )
      await settle(element)
      const focused = element.shadowRoot?.activeElement as HTMLElement
      expect(focused.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        box(element, '[part="summary-label"]').top + 1.5,
      )
    }
  })

  measured('leave a pinned heading over the one that scrolls past it', async () => {
    for (const attrs of ['group-by="team"', 'windowed', '']) {
      const element = await table(attrs, 320)
      element.view = { columns: { pinned: { name: 'start' } } }
      await settle(element)
      get(element, '[part="table"]').scrollLeft = 90
      await settle(element)
      const name = element.querySelector('helix-table-column') as HTMLElement
      const heading = name.shadowRoot?.querySelector('[part="column"]') as HTMLElement
      const place = heading.getBoundingClientRect()
      const over = document.elementFromPoint(place.right - 4, place.top + place.height / 2)
      expect(over).toBe(name)
    }
  })

  measured('keep a name with its pinned column while the table scrolls sideways', async () => {
    const element = await table('group-by="team"', 320)
    element.view = { columns: { pinned: { name: 'start' } } }
    await settle(element)
    const before = box(element, '[part="band-cell"]').left
    get(element, '[part="table"]').scrollLeft = 90
    await settle(element)
    expect(Math.abs(box(element, '[part="band-cell"]').left - before)).toBeLessThan(1)
    expect(Math.abs(box(element, '[part="summary-label"]').left - before)).toBeLessThan(1)
    expect(box(element, '[part="band-cell"]').width).toBeLessThan(200)
  })
})
