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

type Table = HTMLElement & { bleed?: 'inset' | 'none' | null; updateComplete: Promise<unknown> }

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
  test('carries no attribute by default, and reflects `none` and `inset` as written', async () => {
    const host = (await mount('<helix-table label="Plans"></helix-table>')) as Table
    await host.updateComplete
    expect(host.bleed).toBeUndefined()
    expect(host.hasAttribute('bleed')).toBe(false)
    host.bleed = 'none'
    await host.updateComplete
    expect(host.getAttribute('bleed')).toBe('none')
    host.bleed = 'inset'
    await host.updateComplete
    expect(host.getAttribute('bleed')).toBe('inset')
    host.removeAttribute('bleed')
    await host.updateComplete
    expect(host.bleed).toBeNull()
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

  geometry(
    'keeps the words on the divider’s column, ending at the words and reaching past them',
    async () => {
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
    },
  )

  geometry(
    'reaches the current row and the headings past the words, except with `none`',
    async () => {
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
    },
  )

  geometry(
    'starts the fill the reach before the words, with the words under their heading',
    async () => {
      const [, bled] = (await tables()) as [Table, Table]
      const textLeft = (node: Node): number => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return range.getBoundingClientRect().left
      }
      const first = bled.querySelector('helix-table-row[current] > helix-table-cell') as HTMLElement
      const heading = bled.querySelector('helix-table-column') as HTMLElement
      /* The words of a row and of their heading start at one x. */
      expect(textLeft(first)).toBeCloseTo(textLeft(heading), 0)
      /* The row's fill starts at least the reach before them. */
      const fill = getComputedStyle(first, '::before')
      const bleedWidth = Number.parseFloat(fill.inlineSize)
      expect(bleedWidth).toBeGreaterThan(0)
      const fillLeft = first.getBoundingClientRect().left + Number.parseFloat(fill.insetInlineStart)
      expect(fillLeft).toBeLessThanOrEqual(textLeft(first) - bleedWidth + 0.5)
      /* The table fits its box, with no sideways scrolling for the reach. */
      expect(bled.scrollWidth).toBeLessThanOrEqual(bled.clientWidth)
    },
  )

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

describe('a table, by default', () => {
  geometry(
    'reaches past its checkbox, the first box of a selectable row, and not its first cell',
    async () => {
      const host = await served('selectable')
      const row = host.querySelector('helix-table-row') as HTMLElement
      const select = row.shadowRoot?.querySelector('[part~="select"]') as HTMLElement
      expect(reach(select, '::before')).toBeGreaterThan(0)
      expect(reach(row.firstElementChild as HTMLElement, '::before')).toBe(0)
      /* And the leading heading, over the checkboxes, reaches with it. */
      const head = host.shadowRoot?.querySelector('[part="select-all"]') as HTMLElement
      expect(reach(head, '::before')).toBeCloseTo(reach(select, '::before'), 0)
    },
  )

  geometry(
    'squares the headings’ reach while they stick over a windowed table’s rows',
    async () => {
      const host = await served('windowed')
      const column = host
        .querySelector('helix-table-column')
        ?.shadowRoot?.querySelector('[part="column"]') as HTMLElement
      expect(reach(column, '::before')).toBeGreaterThan(0)
      expect(getComputedStyle(column, '::before').borderStartStartRadius).toBe('0px')
    },
  )

  geometry('takes nothing into a table with `none` inside one of its cells', async () => {
    const region = await mount(
      `<div style="padding: 2rem"><helix-table label="Outer">
        <helix-table-column>Outer</helix-table-column>
        <helix-table-row current><helix-table-cell>
          <helix-table bleed="none" label="Inner">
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

describe('a table with `bleed="none"`', () => {
  geometry('ends the current row’s fill at its words, with no room taken around it', async () => {
    const host = await served('bleed="none"')
    const row = host.querySelector('helix-table-row[current]') as HTMLElement
    expect(reach(row.firstElementChild as HTMLElement, '::before')).toBe(0)
    expect(reach(row.lastElementChild as HTMLElement, '::after')).toBe(0)
    expect(getComputedStyle(host).paddingInlineStart).toBe('0px')
    expect(getComputedStyle(host).marginInlineStart).toBe('0px')
  })
})

describe('a table with `bleed="inset"`', () => {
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
})
