import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, mount, registerDom } from '@fusion.dev/helix-testing/dom'
import stickyHeadings from '../.examples/sticky-headings.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
})

/* Browser only: every claim here is where a box is drawn. */
const run = hasLayout() ? test : (): void => {}

afterEach(() => {
  if (hasLayout()) {
    window.scrollTo(0, 0)
  }
})

const ROWS = Array.from({ length: 80 }, (_, index) => ({
  a: index,
  b: index * 2,
  c: index * 3,
  id: String(index),
  name: `Row ${index}`,
}))

type Table = HTMLElement & {
  rows: readonly Record<string, unknown>[]
  view: { columns: { pinned: Record<string, string> } }
}

const table = async (attrs = '', width = '600px', outer = ''): Promise<Table> => {
  const box = await mount(`<div style="inline-size:${width};${outer}">
    <helix-data-table id="held" label="Rows" row-key="id" sticky-headings ${attrs}>
      <helix-table-column field="name" width="140px">Name</helix-table-column>
      <helix-table-column field="a" width="140px">A</helix-table-column>
      <helix-table-column field="b" width="140px">B</helix-table-column>
      <helix-table-column field="c" width="140px">C</helix-table-column>
    </helix-data-table></div>`)
  const element = box.querySelector('helix-data-table') as Table
  element.rows = ROWS
  element.view = {
    ...element.view,
    columns: { ...element.view.columns, pinned: { name: 'start' } },
  }
  await settle()
  return element
}

const settle = async (): Promise<void> => {
  await idle()
  await new Promise((resolve) => setTimeout(resolve, 80))
}

const heading = (element: Table, field = 'name'): DOMRect =>
  ((element.querySelector(`[field="${field}"]`) as HTMLElement).shadowRoot as ShadowRoot)
    .querySelectorAll('[part~="column"]')[0]
    ?.getBoundingClientRect() as DOMRect
const part = (element: Table, name: string): HTMLElement =>
  element.shadowRoot?.querySelector(`[part~="${name}"]`) as HTMLElement
const scrollTo = async (element: Table, past: number): Promise<void> => {
  window.scrollBy(0, element.getBoundingClientRect().top + past)
  await settle()
}

describe('headings that stay at the top of the page', () => {
  run('by the browser alone where the columns fit', async () => {
    const element = await table()
    await scrollTo(element, 400)
    expect(element.matches(':state(headings-sticky)')).toBe(true)
    expect(Math.round(heading(element).top)).toBe(0)
  })

  run('moved where the table scrolls sideways, each over its own column', async () => {
    const element = await table('', '320px')
    await scrollTo(element, 400)
    expect(element.matches(':state(headings-shifted)')).toBe(true)
    part(element, 'table').scrollLeft = 90
    await settle()
    expect(Math.round(heading(element).left)).toBe(Math.round(element.getBoundingClientRect().left))
    const cells = [...(part(element, 'row').querySelectorAll('[part~="cell"]') ?? [])]
    for (const [index, field] of ['name', 'a', 'b', 'c'].entries()) {
      expect(Math.round(heading(element, field).top)).toBe(0)
      expect(Math.round(heading(element, field).left)).toBe(
        Math.round(cells[index]?.getBoundingClientRect().left ?? -1),
      )
    }
  })

  run('under the page’s own header, and inside a box that clips', async () => {
    for (const outer of ['', 'overflow:hidden;']) {
      const element = await table('', '600px', `${outer}--data-table-heading-inset:48px`)
      await scrollTo(element, 400)
      expect(Math.round(heading(element).top)).toBe(48)
      element.parentElement?.remove()
    }
  })

  run('at the top of a box that scrolls the table', async () => {
    const element = await table('', '320px', 'block-size:300px;overflow-y:auto')
    const box = element.parentElement as HTMLElement
    box.scrollTop = 500
    await settle()
    expect(Math.round(heading(element).top)).toBe(Math.round(box.getBoundingClientRect().top))
  })

  run('follow a table that stops fitting, and one that fits again', async () => {
    const element = await table()
    await scrollTo(element, 400)
    const box = element.parentElement as HTMLElement
    for (const [width, state] of [
      ['320px', 'shifted'],
      ['700px', 'sticky'],
    ] as const) {
      box.style.inlineSize = width
      await settle()
      expect(element.matches(`:state(headings-${state})`)).toBe(true)
      expect(Math.round(heading(element).top)).toBe(0)
    }
  })

  run('leave with the last row', async () => {
    for (const width of ['600px', '320px']) {
      const element = await table('', width)
      const after = document.createElement('div')
      after.style.blockSize = '2000px'
      element.parentElement?.after(after)
      await scrollTo(element, element.getBoundingClientRect().height + 200)
      expect(heading(element).bottom).toBeLessThanOrEqual(0)
      after.remove()
      element.parentElement?.remove()
      window.scrollTo(0, 0)
    }
  })

  run('do not cover a row an arrow key reaches', async () => {
    for (const width of ['600px', '320px']) {
      const element = await table('', width)
      await scrollTo(element, 400)
      const rows = [...(element.shadowRoot?.querySelectorAll('[part~="row"]') ?? [])]
      const at = rows.findIndex((row) => {
        const cell = row.querySelector('[part~="cell"]')?.getBoundingClientRect()
        return (cell?.top ?? 0) >= heading(element).bottom
      })
      const cell = rows[at]?.querySelector('[part~="cell"]') as HTMLElement
      cell.focus({ preventScroll: true })
      await settle()
      cell.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'ArrowUp' }),
      )
      await settle()
      const above = rows[at - 1]?.querySelector('[part~="cell"]')?.getBoundingClientRect()
      expect(Math.round(above?.top ?? -1)).toBeGreaterThanOrEqual(
        Math.round(heading(element).bottom) - 1,
      )
      element.parentElement?.remove()
      window.scrollTo(0, 0)
    }
  })

  run('stay with the table without the setting, and in one with a height', async () => {
    const element = await table('windowed')
    expect(element.matches(':state(headings-sticky)')).toBe(false)
    expect(element.matches(':state(headings-shifted)')).toBe(false)
  })

  run('in the example', async () => {
    await example(stickyHeadings)
    await settle()
    const element = document.getElementById('plants') as Table
    await scrollTo(element, 300)
    const first = element
      .querySelector('[field="plant"]')
      ?.shadowRoot?.querySelector('[part~="column"]')
    expect(Math.round(first?.getBoundingClientRect().top ?? -1)).toBe(0)
  })

  run('the checkbox heading stops with the others, in a table that fits', async () => {
    const element = await table('selectable', '900px')
    window.scrollTo(0, 600)
    await settle()
    const box = element.shadowRoot
      ?.querySelector('[part="select-all"]')
      ?.getBoundingClientRect() as DOMRect
    expect(Math.abs(box.top - heading(element).top)).toBeLessThan(1)
    expect(box.top).toBeGreaterThan(-1)
  })
})
