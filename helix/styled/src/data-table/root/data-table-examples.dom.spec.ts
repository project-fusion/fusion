import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, logged, registerDom } from '@fusion.dev/helix-testing/dom'
import columnMenu from '../.examples/column-menu.html' with { type: 'text' }
import events from '../.examples/events.html' with { type: 'text' }
import groupTotals from '../.examples/group-totals.html' with { type: 'text' }
import groupedRows from '../.examples/grouped-rows.html' with { type: 'text' }
import liveUpdates from '../.examples/live-updates.html' with { type: 'text' }
import loadingMore from '../.examples/loading-more.html' with { type: 'text' }
import movingRows from '../.examples/moving-rows.html' with { type: 'text' }
import nestedRows from '../.examples/nested-rows.html' with { type: 'text' }
import preview from '../.examples/preview.html' with { type: 'text' }
import searching from '../.examples/searching.html' with { type: 'text' }
import arranging from '../.examples/selecting-and-arranging.html' with { type: 'text' }
import selectingCells from '../.examples/selecting-cells.html' with { type: 'text' }
import serving from '../.examples/serving-the-first-page.html' with { type: 'text' }
import sorting from '../.examples/sorting.html' with { type: 'text' }
import sortingBySeveral from '../.examples/sorting-by-several.html' with { type: 'text' }
import summary_and_size from '../.examples/summary-and-size.html' with { type: 'text' }
import windowed_paging from '../.examples/windowed-paging.html' with { type: 'text' }
import windowing from '../.examples/windowing.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../table/index.js')
  await import('../../button/index.js')
  await import('../../flex/index.js')
  await import('../../list/index.js')
  await import('../../input/index.js')
  await import('../../pagination/index.js')
  await import('../../text/index.js')
})

/* Browser only: happy-dom does not run a script inserted by script. */
const run = hasLayout() ? test : (): void => {}

/**
 * Runs an example's script as a page does, in a block of its own so two runs
 * can declare the same names. A string handed to `Function` is refused by a
 * page whose policy has no `unsafe-eval`, as fusion.dev's has not.
 */
const runInline = (code: string): void => {
  const script = document.createElement('script')
  script.text = `{${code}}`
  document.body.append(script)
}

const type = (control: HTMLInputElement | HTMLTextAreaElement, text: string): void => {
  control.value = text
  control.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }),
  )
}

const rows = (table: HTMLElement): HTMLElement[] => [
  ...(table.shadowRoot?.querySelectorAll<HTMLElement>('[part~="row"]') ?? []),
]
const first = (table: HTMLElement): string =>
  rows(table)[0]?.querySelector('[part~="cell"]')?.textContent?.trim() ?? ''
const next = (table: HTMLElement): void => {
  const pagination = table.shadowRoot?.querySelector('[part~="pagination"]') as HTMLElement | null
  ;(pagination?.shadowRoot?.querySelector('[part~="next"]') as HTMLElement | null)?.click()
}

describe('the live updates example', () => {
  run('Refresh sets new rows, and only the rows whose values changed light up', async () => {
    await example(liveUpdates)
    await idle()
    const table = document.getElementById('services') as HTMLElement & {
      rows: readonly Record<string, unknown>[]
    }
    const before = table.rows
    ;(document.getElementById('refresh') as HTMLElement).click()
    await idle()
    const changed = table.rows.flatMap((row, place) =>
      row.latency === before[place]?.latency ? [] : [place],
    )
    const washed = (cell: Element): boolean =>
      cell
        .getAnimations()
        .some((one) =>
          (one.effect as KeyframeEffect | null)
            ?.getKeyframes()
            .some((frame) => String(frame.boxShadow ?? '').includes('inset')),
        )
    const lit = rows(table).flatMap((row, place) =>
      [...row.querySelectorAll('[part~="cell"]')].every(washed) ? [place] : [],
    )
    expect(changed).toHaveLength(2)
    expect(lit).toEqual(changed)
  })
})

describe('the sorting example', () => {
  run('a heading sorts the rows by its column, kept by their version', async () => {
    await example(sorting)
    await idle()
    const table = document.getElementById('releases') as HTMLElement & { sort: string }
    const heading = table.querySelector('helix-table-column[field="downloads"]') as HTMLElement
    ;(heading.shadowRoot?.querySelector('[part="sort"]') as HTMLElement | null)?.click()
    await idle()
    expect(table.sort).toBe('downloads:asc')
    const first = table.shadowRoot?.querySelector('[part~="row"] [part~="cell"]')
    expect(first?.textContent?.trim()).toBe('2.5.0')
  })
})

describe('the example sorted by several columns', () => {
  run('starts by two, and Shift with a press adds a third', async () => {
    await example(sortingBySeveral)
    await idle()
    const table = document.getElementById('work') as HTMLElement & { sort: string }
    expect(first(table)).toBe('Write the invitations')
    table
      .querySelector('helix-table-column[field="task"]')
      ?.shadowRoot?.querySelector('[part="sort"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, shiftKey: true }))
    await idle()
    expect(table.sort).toBe('status:asc,due:desc,task:asc')
  })
})

describe('the example with a range of cells', () => {
  run('Shift with an arrow selects two cells', async () => {
    await example(selectingCells)
    await idle()
    const table = document.getElementById('signups') as HTMLElement
    const cell = table.shadowRoot?.querySelector<HTMLElement>('[part~="row"] [data-column="1"]')
    cell?.focus()
    cell?.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        composed: true,
        key: 'ArrowDown',
        shiftKey: true,
      }),
    )
    await idle()
    const chosen = [...(table.shadowRoot?.querySelectorAll('[part~="cell-ranged"]') ?? [])]
    expect(chosen.map((one) => one.textContent?.trim())).toEqual(['184', '48'])
  })
})

describe('the column menu example', () => {
  run('each heading holds a menu button, and a sortable one still sorts', async () => {
    await example(columnMenu)
    await idle()
    const table = document.getElementById('assets') as HTMLElement & { sort: string }
    const columns = [...table.querySelectorAll('helix-table-column')]
    expect(columns.every((one) => one.shadowRoot?.querySelector('[part="menu-button"]'))).toBe(true)
    const button = columns[0]?.shadowRoot?.querySelector('[part="menu-button"]') as HTMLElement
    button.click()
    await idle()
    expect(table.sort).toBe('')
    expect(logged()).toEqual([])
  })
})

describe('the arranging example', () => {
  run(
    'one row starts chosen, a click on another counts two, and the grips move columns',
    async () => {
      await example(arranging)
      const assets = document.getElementById('assets') as HTMLElement & { order: string }
      await idle()
      const chosen = rows(assets).filter((row) => row.getAttribute('aria-selected') === 'true')
      expect(chosen.map((row) => row.querySelector('[part~="cell"]')?.textContent?.trim())).toEqual(
        ['asset-002.webp'],
      )
      const box = rows(assets)[0]?.querySelector('[part~="checkbox"]') as HTMLElement
      box.shadowRoot?.querySelector('input')?.click()
      await idle()
      expect(document.getElementById('chosen')?.textContent).toBe('2 selected')
      const grip = document
        .querySelector('helix-table-column[field="name"]')
        ?.shadowRoot?.querySelector('[part="grip"]') as HTMLElement
      grip.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'ArrowRight' }),
      )
      await idle()
      expect(assets.order).toBe('size name kind')
    },
  )
})

describe('the searching example', () => {
  run('typing in the toolbar narrows the rows to what matches', async () => {
    await example(searching)
    const people = document.getElementById('people') as HTMLElement
    expect(rows(people)).toHaveLength(5)
    const query = document.getElementById('query') as HTMLElement
    type(query.shadowRoot?.querySelector('[part~="control"]') as HTMLInputElement, 'Lisbon')
    await idle()
    expect(rows(people)).toHaveLength(2)
  })
})

describe('the summary-and-size example', () => {
  run('a larger page size shows more rows and the summary follows the table', async () => {
    await example(summary_and_size)
    const files = document.getElementById('files') as HTMLElement & { pageSize: number }
    const range = document.getElementById('range') as HTMLElement & { pageSize: number }
    /* A `Select`, so the reader opens it and picks, as anywhere else. */
    const size = document.getElementById('size') as HTMLElement
    const select = size.shadowRoot?.querySelector('[part~="control"]') as HTMLElement
    select.shadowRoot?.querySelector<HTMLElement>('[part~="trigger"]')?.click()
    await idle()
    const sixteen = select.querySelector('[value="16"]')
    ;(sixteen?.shadowRoot?.querySelector('[part="item"]') as HTMLElement | null)?.click()
    await idle()
    expect(files.pageSize).toBe(16)
    expect(rows(files)).toHaveLength(16)
    next(files)
    await idle()
    expect(range.pageSize).toBe(16)
  })
})

describe('the group-totals example', () => {
  run('each band and the last row hold the totals', async () => {
    await example(groupTotals)
    const invoices = document.getElementById('invoices') as HTMLElement
    const said = (part: string): string[] =>
      [...(invoices.shadowRoot?.querySelectorAll(`[part~="${part}"]`) ?? [])].map(
        (one) => one.textContent?.trim() ?? '',
      )
    expect(said('band-summary')).toContain('$2,595.75')
    expect(said('summary-cell')).toContain('$20,185.75')
  })
})

describe('the events example', () => {
  run('sorting, searching and paging are each heard under their own name', async () => {
    await example(events)
    const objects = document.getElementById('objects') as HTMLElement
    ;(document.querySelector('helix-table-column[field="name"]') as HTMLElement).click()
    await idle()
    expect(logged()).toEqual(['helix-sort'])
    next(objects)
    await idle()
    expect(logged()).toEqual(['helix-sort', 'helix-navigate'])
  })
})

describe('the preview example', () => {
  run('sorted by name as asked, four to a page, sizes written as sizes', async () => {
    await example(preview)
    const files = document.getElementById('files') as HTMLElement
    await idle()
    expect(rows(files)).toHaveLength(4)
    expect(first(files)).toBe('archive.tar.gz')
    expect(files.shadowRoot?.textContent).not.toContain('4823100')
  })

  run('eight rows are two pages of four, and the next page starts at the fifth', async () => {
    await example(preview)
    const files = document.getElementById('files') as HTMLElement
    await idle()
    next(files)
    await idle()
    expect(rows(files)).toHaveLength(4)
    expect(first(files)).toBe('profile.bin')
  })
})

describe('the windowing example', () => {
  run('five thousand rows draw only a window of them', async () => {
    await example(windowing)
    const assets = document.getElementById('assets') as HTMLElement
    await idle()
    expect(rows(assets).length).toBeGreaterThan(0)
    expect(rows(assets).length).toBeLessThan(200)
    expect(first(assets)).toBe('asset-0001.webp')
  })
})

describe('the windowed-paging example', () => {
  run('a page of five hundred is still drawn a window at a time', async () => {
    await example(windowed_paging)
    const assets = document.getElementById('assets') as HTMLElement
    await idle()
    expect(rows(assets).length).toBeLessThan(200)
    next(assets)
    await idle()
    expect(first(assets)).toBe('asset-0501.webp')
  })
})

describe('the loading-more example', () => {
  run('six rows named by their version, and six more from the last row', async () => {
    await example(loadingMore)
    const releases = document.getElementById('releases') as HTMLElement & { rows: unknown[] }
    await idle()
    expect(rows(releases)).toHaveLength(6)
    expect(rows(releases)[0]?.querySelector('[role="rowheader"]')?.textContent?.trim()).toBe(
      '2.24.0',
    )
    ;(releases.shadowRoot?.querySelector('[part="more-button"]') as HTMLElement | null)?.click()
    await idle()
    expect(rows(releases)).toHaveLength(12)
  })
})

describe('the nested-rows example', () => {
  run('src starts open with its files under it, and utils opens with a press', async () => {
    await example(nestedRows)
    const tree = document.getElementById('tree') as HTMLElement & { expanded: string }
    await idle()
    expect(rows(tree)).toHaveLength(5)
    expect(rows(tree)[0]?.getAttribute('aria-expanded')).toBe('true')
    ;(rows(tree)[2]?.querySelector('[part~="toggle"]') as HTMLElement | null)?.click()
    await idle()
    expect(tree.expanded).toBe('src,src/utils')
    expect(rows(tree)).toHaveLength(7)
  })
})

describe('the grouped rows example', () => {
  run("leads each group with its band, every row on the headings' tracks", async () => {
    await example(groupedRows)
    await idle()
    const tasks = document.getElementById('tasks') as HTMLElement
    const root = tasks.shadowRoot as ShadowRoot
    expect(
      [...root.querySelectorAll('[part="band-cell"]')].map((band) => band.textContent?.trim()),
    ).toEqual(['In progress 2 rows', 'To do 3 rows', 'Done 2 rows'])
    /* One row of headings, sticking over every group. */
    expect(root.querySelectorAll('[part="head"]')).toHaveLength(1)
    const heading = tasks
      .querySelector('helix-table-column[field="owner"]')
      ?.shadowRoot?.querySelector('[part="column"]') as HTMLElement
    expect(getComputedStyle(heading).position).toBe('sticky')
    /* The owner column starts at one edge in the heading and in every group. */
    const edges = new Set(
      [heading, ...root.querySelectorAll<HTMLElement>('[part~="row"] > [data-column="1"]')].map(
        (cell) => Math.round(cell.getBoundingClientRect().left),
      ),
    )
    expect(edges.size).toBe(1)
    /* The band spans the row, from the first column's edge to the last's. */
    const band = root.querySelector('[part="band-cell"]') as HTMLElement
    const row = root.querySelector('[part~="row"]') as HTMLElement
    expect(Math.round(band.getBoundingClientRect().width)).toBe(
      Math.round(
        (row.lastElementChild as HTMLElement).getBoundingClientRect().right -
          (row.firstElementChild as HTMLElement).getBoundingClientRect().left,
      ),
    )
  })

  /* **The fills reach past the words, and the words stay on the headings'
     column** (reported December 12, 2026): the band's fill started at the x of
     its name, so the name sat flush on the fill's edge. */
  run("reaches the band's fill past the first column's words", async () => {
    await example(groupedRows)
    await idle()
    const tasks = document.getElementById('tasks') as HTMLElement
    const root = tasks.shadowRoot as ShadowRoot
    const textLeft = (node: Node): number => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getBoundingClientRect().left
    }
    const words = root.querySelector('[part~="row"] > [data-column="0"] > bdi') as HTMLElement
    const heading = tasks.querySelector('helix-table-column[field="title"]') as HTMLElement
    /* The words of a row and of their heading start at one x. */
    expect(textLeft(words)).toBeCloseTo(textLeft(heading), 0)
    /* The band's fill starts at least the reach before them. */
    const band = root.querySelector('[part="band-cell"]') as HTMLElement
    const reach = getComputedStyle(band, '::before')
    const bleed = Number.parseFloat(reach.inlineSize)
    expect(bleed).toBeGreaterThan(0)
    const fillLeft = band.getBoundingClientRect().left + Number.parseFloat(reach.insetInlineStart)
    expect(fillLeft).toBeLessThanOrEqual(textLeft(words) - bleed + 0.5)
    /* The table fits its box, with no sideways scrolling for the reach. */
    const box = root.querySelector('[part="table"]') as HTMLElement
    expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth)
  })

  run('ends a task too long for its column in an ellipsis, on one line', async () => {
    await example(groupedRows)
    await idle()
    const tasks = document.getElementById('tasks') as HTMLElement
    /* The width a 390 pixel screen leaves inside the page's inset. */
    tasks.style.inlineSize = '342px'
    await idle()
    const root = tasks.shadowRoot as ShadowRoot
    const cells = [...root.querySelectorAll<HTMLElement>('[part~="row"] > [data-column="0"]')]
    const long = cells.find((cell) => cell.textContent?.trim() === 'Move search to the server')
    const words = long?.querySelector('bdi') as HTMLElement
    expect(getComputedStyle(words).textOverflow).toBe('ellipsis')
    expect(getComputedStyle(words).whiteSpace).toBe('nowrap')
    expect(words.scrollWidth).toBeGreaterThan(words.clientWidth)
    /* Its row keeps the height of the row beside it. */
    const short = cells.find((cell) => cell.textContent?.trim() === 'Add grouped rows')
    expect(long?.getBoundingClientRect().height).toBeCloseTo(
      short?.getBoundingClientRect().height ?? 0,
      0,
    )
  })
})

describe('the moving rows example', () => {
  run(
    'a key picks up the first job, Down moves it, and the drop sets the rows in that order',
    async () => {
      await example(movingRows)
      await idle()
      const queue = document.getElementById('queue') as HTMLElement
      const grip = queue.shadowRoot?.querySelector('[part="row-grip"]') as HTMLElement
      grip.focus()
      const press = (key: string): void => {
        grip.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
        )
      }
      press(' ')
      press('ArrowDown')
      press(' ')
      await idle()
      expect(first(queue)).toBe('Spring brochure')
      expect(rows(queue)[1]?.querySelector('[part~="cell"]')?.textContent?.trim()).toBe(
        'Invoice 1042',
      )
    },
  )
})

describe('the serving example', () => {
  /* The served rows are the page's markup and the drawn ones are the table's, so
     they line up only if the two are laid out alike. Measured cell by cell:
     the words, and the box each one sits in, before and after the rows draw. */
  run('the rows the page served stand where the drawn rows draw, with the same words', async () => {
    const [markup, script] = String(serving).split('<script>')
    await example(markup)
    await idle()
    const files = document.getElementById('files') as HTMLElement
    const box = (cell: Element): (number | string)[] => {
      const { height, width, x, y } = cell.getBoundingClientRect()
      return [
        cell.textContent?.trim() ?? '',
        ...[x, y, width, height].map((one) => Math.round(one)),
      ]
    }
    const served = [...files.querySelectorAll('helix-table-cell')].map(box)
    expect(served).toHaveLength(12)
    expect(rows(files)).toHaveLength(0)
    runInline(String(script).replace('</script>', ''))
    await idle()
    const drawn = [...(files.shadowRoot?.querySelectorAll('[part~="cell"]') ?? [])].map(box)
    expect(drawn).toEqual(served)
  })
})

/* **Before the table upgrades, as a server's page arrives.** A frame of its own
 * has a registry of its own, so the same markup there stays undefined, laid
 * out by `helix.css` alone. Each heading and cell, and the table's height with
 * the pagination's row in it, must stand where the upgraded table puts them,
 * and the drawn rows where the served ones stood. */
describe('a data table that serves its first page, before it upgrades', () => {
  type Box = (number | string)[]

  /** Every heading and cell, by its place in the host, and the host's height. */
  const layout = (host: Element): Box[] => {
    const origin = host.getBoundingClientRect()
    const box = (one: Element): Box => {
      const shown =
        getComputedStyle(one).display === 'contents'
          ? (one.shadowRoot?.querySelector('[part="column"]') ?? one)
          : one
      const { height, width, x, y } = shown.getBoundingClientRect()
      return [
        one.textContent?.trim() ?? '',
        ...[x - origin.x, y - origin.y, width, height].map((value) => Math.round(value)),
      ]
    }
    const drawn = [...(host.shadowRoot?.querySelectorAll('[part~="row"] [part~="cell"]') ?? [])]
    const cells = drawn.length > 0 ? drawn : [...host.querySelectorAll('helix-table-cell')]
    return [
      ['height', Math.round(origin.height)],
      ...[...host.querySelectorAll(':scope > helix-table-column')].map(box),
      ...cells.map(box),
    ]
  }

  /** The markup in a frame with this page's stylesheets and no definitions. */
  const unupgraded = async (markup: string, width: number): Promise<Element> => {
    const frame = document.createElement('iframe')
    frame.style.cssText = `border: 0; block-size: 900px; inline-size: ${width}px`
    const sheets = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
      .map((link) => `<link rel="stylesheet" href="${link.href}">`)
      .join('')
    frame.srcdoc = `<!doctype html>${sheets}<body style="margin: 0">${markup}</body>`
    const loaded = new Promise((done) => frame.addEventListener('load', done, { once: true }))
    document.body.append(frame)
    await loaded
    const host = frame.contentDocument?.querySelector('helix-data-table') as Element
    expect(frame.contentWindow?.customElements.get('helix-data-table')).toBeUndefined()
    return host
  }

  const sized = `<helix-data-table
    columns="minmax(5.5rem, 1.6fr) minmax(4.5rem, 1fr) max-content"
    default-sort="name:asc"
    id="roster"
    label="Roster"
    page-size="2"
    row-key="name"
    selectable
  >
    <helix-table-column field="name" sortable>Name</helix-table-column>
    <helix-table-column field="team">Team</helix-table-column>
    <helix-table-column field="reviews" text-align="end">Reviews</helix-table-column>
    <helix-table-row><helix-table-cell header>Ada Okonkwo</helix-table-cell><helix-table-cell>Platform</helix-table-cell><helix-table-cell>184</helix-table-cell></helix-table-row>
    <helix-table-row><helix-table-cell header>Bruno Salas</helix-table-cell><helix-table-cell>Payments</helix-table-cell><helix-table-cell>96</helix-table-cell></helix-table-row>
    <span slot="footer">3 people</span>
  </helix-data-table>`
  const people = [
    { name: 'Ada Okonkwo', reviews: 184, team: 'Platform' },
    { name: 'Bruno Salas', reviews: 96, team: 'Payments' },
    { name: 'Cai Wen', reviews: 231, team: 'Platform' },
  ]

  run('the served example stands still from the first paint to the drawn rows', async () => {
    const [markup, script] = String(serving).split('<script>')
    await example(markup)
    await idle()
    const files = document.getElementById('files') as HTMLElement
    const upgraded = layout(files)
    const before = layout(await unupgraded(String(markup), files.getBoundingClientRect().width))
    expect(before).toEqual(upgraded)
    runInline(String(script).replace('</script>', ''))
    await idle()
    /* An inline script that throws leaves the served rows, which stand still too. */
    expect(rows(files).length).toBeGreaterThan(0)
    expect(layout(files)).toEqual(upgraded)
  })

  /* Within a pixel: WebKit lays out in sixty-fourths, so a track that comes to
     458.46 drew 458 in one tree and 459 in the other with the 36 pixel
     checkbox column (November 4, 2026). A box that moved would move more. */
  const within = (before: Box[], after: Box[]): void => {
    expect(before.length).toBe(after.length)
    for (const [at, row] of before.entries()) {
      for (const [index, value] of row.entries()) {
        const other = after[at]?.[index]
        if (typeof value === 'number' && typeof other === 'number') {
          expect(Math.abs(value - other)).toBeLessThanOrEqual(1)
        } else {
          expect(value).toBe(other as string)
        }
      }
    }
  }

  run('widths in `columns`, the checkbox column and a footer stand still too', async () => {
    await example(sized)
    await idle()
    const roster = document.getElementById('roster') as HTMLElement & { rows: unknown[] }
    const upgraded = layout(roster)
    const before = layout(await unupgraded(sized, roster.getBoundingClientRect().width))
    within(before, upgraded)
    roster.rows = people
    await idle()
    expect(layout(roster)).toEqual(upgraded)
  })

  /* Two rows served under a size of four are the whole result, which the table
     draws with no pagination, so no row is held for one before it upgrades. */
  const short = `<helix-data-table id="short" label="Releases" page-size="4" row-key="name">
    <helix-table-column field="name">Name</helix-table-column>
    <helix-table-column field="date">Date</helix-table-column>
    <helix-table-row><helix-table-cell header>0.215.2</helix-table-cell><helix-table-cell>October 17</helix-table-cell></helix-table-row>
    <helix-table-row><helix-table-cell header>0.215.3</helix-table-cell><helix-table-cell>October 18</helix-table-cell></helix-table-row>
  </helix-data-table>`

  run('a served page shorter than its size holds no pagination row', async () => {
    await example(short)
    await idle()
    const releases = document.getElementById('short') as HTMLElement
    const upgraded = layout(releases)
    const before = layout(await unupgraded(short, releases.getBoundingClientRect().width))
    expect(before).toEqual(upgraded)
  })
})
