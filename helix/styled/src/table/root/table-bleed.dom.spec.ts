import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, mount, registerDom, settle } from '@fusion.dev/helix-testing/dom'
import bleedStyles from '../.examples/bleed.css' with { type: 'text' }
import bleed from '../.examples/bleed.html' with { type: 'text' }

/* Where the boxes land only a browser says, so the geometry runs with
   `bun run specs:browser table`. The attribute runs everywhere. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../divider/index.js')
})

const geometry = hasLayout() ? test : (): void => {}

type Table = HTMLElement & { bleed: boolean | 'inset'; updateComplete: Promise<unknown> }

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

const ready = async (host: Table): Promise<void> => {
  for (let at = 0; at < 3; at += 1) {
    await frame()
    await settle(host)
  }
}

const reach = (element: Element, pseudo: '::after' | '::before'): number => {
  const style = getComputedStyle(element, pseudo)
  return style.content === 'none' ? 0 : Number.parseFloat(style.inlineSize) || 0
}

describe('bleed', () => {
  test('reads present as on and inset as the inset form, and writes each back', async () => {
    const host = (await mount('<helix-table label="Plans"></helix-table>')) as Table
    expect(host.bleed).toBe(false)
    host.setAttribute('bleed', '')
    expect(host.bleed).toBe(true)
    host.setAttribute('bleed', 'inset')
    expect(host.bleed).toBe('inset')
    host.bleed = false
    await host.updateComplete
    expect(host.hasAttribute('bleed')).toBe(false)
  })
})

describe('the bleed example', () => {
  const tables = async (): Promise<Table[]> => {
    await example(bleed, bleedStyles)
    const found = [...document.querySelectorAll<Table>('helix-table')]
    for (const host of found) {
      await ready(host)
    }
    return found
  }

  geometry('keeps the words on the divider’s column, with and without bleed', async () => {
    for (const host of await tables()) {
      const divider = (
        (host.parentElement as HTMLElement).querySelector('helix-divider') as HTMLElement
      ).getBoundingClientRect()
      const row = host.querySelector('helix-table-row[current]') as HTMLElement
      const first = row.firstElementChild as HTMLElement
      const last = row.lastElementChild as HTMLElement
      expect(first.getBoundingClientRect().left).toBeCloseTo(divider.left, 0)
      expect(last.getBoundingClientRect().right).toBeCloseTo(divider.right, 0)
    }
  })

  geometry('reaches the current row and the headings past the words only with bleed', async () => {
    const [plain, bled] = (await tables()) as [Table, Table]
    const ends = (host: Table): number[] => {
      const row = host.querySelector('helix-table-row[current]') as HTMLElement
      const column = host
        .querySelector('helix-table-column')
        ?.shadowRoot?.querySelector('[part="column"]') as HTMLElement
      return [
        reach(row.firstElementChild as HTMLElement, '::before'),
        reach(row.lastElementChild as HTMLElement, '::after'),
        reach(column, '::before'),
      ]
    }
    expect(ends(plain)).toEqual([0, 0, 0])
    const [start, end, heading] = ends(bled)
    expect(start).toBeGreaterThan(0)
    expect(end).toBeCloseTo(start ?? 0, 0)
    expect(heading).toBeCloseTo(start ?? 0, 0)
  })

  geometry('fills the current row across every cell', async () => {
    const [plain] = (await tables()) as [Table]
    const fills = [...plain.querySelectorAll('helix-table-row[current] > helix-table-cell')].map(
      (cell) => getComputedStyle(cell).backgroundColor,
    )
    expect(new Set(fills).size).toBe(1)
    expect(fills[0]).not.toBe('rgba(0, 0, 0, 0)')
  })
})

const served = async (attributes: string): Promise<Table> => {
  const region = await mount(
    `<div style="padding: 2rem"><helix-table ${attributes} label="Plans">
      <helix-table-column>Plan</helix-table-column>
      <helix-table-column>Seats</helix-table-column>
      <helix-table-row current value="team"><helix-table-cell header>Team</helix-table-cell><helix-table-cell>20</helix-table-cell></helix-table-row>
      <helix-table-row value="starter"><helix-table-cell header>Starter</helix-table-cell><helix-table-cell>3</helix-table-cell></helix-table-row>
    </helix-table></div>`,
  )
  const host = region.querySelector('helix-table') as Table
  await ready(host)
  return host
}

describe('a table that bleeds', () => {
  geometry(
    'reaches past its checkbox, the first box of a selectable row, and not its first cell',
    async () => {
      const host = await served('bleed selectable')
      const row = host.querySelector('helix-table-row') as HTMLElement
      const select = row.shadowRoot?.querySelector('[part~="select"]') as HTMLElement
      expect(reach(select, '::before')).toBeGreaterThan(0)
      expect(reach(row.firstElementChild as HTMLElement, '::before')).toBe(0)
      /* And the leading heading, over the checkboxes, reaches with it. */
      const head = host.shadowRoot?.querySelector('[part="select-all"]') as HTMLElement
      expect(reach(head, '::before')).toBeCloseTo(reach(select, '::before'), 0)
    },
  )

  geometry('draws the inset form off the rules, across the cell and the reach', async () => {
    const host = await served('bleed="inset"')
    const cell = host.querySelector('helix-table-row[current] > helix-table-cell') as HTMLElement
    const box = cell.getBoundingClientRect()
    const fill = getComputedStyle(cell, '::before')
    const gap = Number.parseFloat(fill.insetBlockStart)
    expect(gap).toBeGreaterThan(0)
    expect(Number.parseFloat(fill.insetBlockEnd)).toBeCloseTo(gap, 0)
    expect(Number.parseFloat(fill.inlineSize)).toBeGreaterThan(box.width)
    expect(getComputedStyle(cell).backgroundClip).toBe('text')
  })

  geometry('takes nothing into a table inside one of its cells', async () => {
    const region = await mount(
      `<div style="padding: 2rem"><helix-table bleed label="Outer">
        <helix-table-column>Outer</helix-table-column>
        <helix-table-row current><helix-table-cell>
          <helix-table label="Inner">
            <helix-table-column>Inner</helix-table-column>
            <helix-table-row current><helix-table-cell>Team</helix-table-cell></helix-table-row>
          </helix-table>
        </helix-table-cell></helix-table-row>
      </helix-table></div>`,
    )
    const [outer, inner] = [...region.querySelectorAll<Table>('helix-table')] as [Table, Table]
    await ready(outer)
    await ready(inner)
    const cell = inner.querySelector('helix-table-cell') as HTMLElement
    expect(reach(cell, '::before')).toBe(0)
    expect(reach(cell, '::after')).toBe(0)
  })
})
