import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

/**
 * A chart finding the table it was pointed at, and noticing when it changes.
 *
 * Three decisions worth holding. What counts as a table is asked by role and by
 * tag rather than by `instanceof HTMLTableElement`, which throws on a server
 * where the constructor is not defined and fails for an element from another
 * document. The lookup goes through the host's root node, so a chart inside a
 * shadow root finds a table in that shadow root and not one in the page. And
 * the watch is what makes a chart follow a table somebody edits, which is the
 * whole reason this is a controller rather than a getter.
 */
let Controller: new (
  host: unknown,
) => {
  element: Element | null
  rows: { label: string }[]
  series: unknown[]
  hidden: ReadonlySet<string>
  hide(names: Iterable<string>, among?: Iterable<string>): Element | null
  idOf(name: string): string
  hostConnected(): void
  hostDisconnected(): void
  watch(): void
}

beforeAll(async () => {
  registerDom()
  Controller = (await import('./source-controller.js'))
    .SourceController as unknown as typeof Controller
})

const chart = (forId: string, root: Document | ShadowRoot = document) => {
  let updates = 0
  const host = {
    addController: () => {},
    for: forId,
    getRootNode: () => root,
    requestUpdate: () => {
      updates += 1
    },
  }
  return { controller: new Controller(host), host, updates: () => updates }
}

describe('what it accepts as a source', () => {
  test('a real table', () => {
    document.body.innerHTML = '<table id="src"><tr><td>1</td></tr></table>'
    expect(chart('src').controller.element?.id).toBe('src')
  })

  /* By role as well as by tag, so a grid built out of divs is a source too, and
     so is a Helix table on either tier. */
  test('anything carrying the table or grid role', () => {
    document.body.innerHTML = '<div id="src" role="grid"></div>'
    expect(chart('src').controller.element?.id).toBe('src')
    document.body.innerHTML = '<div id="src" role="table"></div>'
    expect(chart('src').controller.element?.id).toBe('src')
  })

  test('and a Helix table on either tier, by name', () => {
    for (const tag of ['helix-table', 'helix-headless-table']) {
      document.body.innerHTML = `<${tag} id="src"></${tag}>`
      expect(chart('src').controller.element?.id, tag).toBe('src')
    }
  })

  test('but not something that is neither', () => {
    document.body.innerHTML = '<section id="src"></section>'
    expect(chart('src').controller.element).toBeNull()
  })
})

describe('when there is nothing to find', () => {
  test('an empty `for` looks for nothing rather than for everything', () => {
    document.body.innerHTML = '<table id="src"></table>'
    expect(chart('').controller.element).toBeNull()
  })

  test('a name that matches nothing answers null', () => {
    document.body.innerHTML = '<table id="src"></table>'
    expect(chart('missing').controller.element).toBeNull()
  })

  test('and the series is then empty rather than undefined', () => {
    document.body.innerHTML = ''
    expect(chart('missing').controller.series).toEqual([])
  })
})

describe('a table that changes under it', () => {
  /* The reason this is a controller. A consumer editing a cell, or a framework
     re-rendering rows, changes nothing the chart owns, so nothing would schedule
     an update and the drawing would keep the old numbers. */
  test('asks the host to update', async () => {
    document.body.innerHTML = '<table id="src"><tbody><tr><td>1</td></tr></tbody></table>'
    const chartOne = chart('src')
    chartOne.controller.hostConnected()
    const row = document.createElement('tr')
    row.innerHTML = '<td>2</td>'
    document.querySelector('tbody')?.append(row)
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBeGreaterThan(0)
  })

  /* A framework page renders the chart first and the table once its data
     loads. Watching only what resolved on connect found nothing to watch, and
     the chart drew nothing until some unrelated property changed. */
  test('draws a table that arrives after it connected', async () => {
    document.body.innerHTML = '<div id="slot"></div>'
    const chartOne = chart('src')
    chartOne.controller.hostConnected()
    expect(chartOne.controller.element).toBeNull()
    const before = chartOne.updates()
    const slot = document.querySelector('#slot') as Element
    slot.innerHTML = '<table id="src"><tbody><tr><th>March</th><td>1</td></tr></tbody></table>'
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBeGreaterThan(before)
    expect(chartOne.controller.element?.id).toBe('src')
    expect(chartOne.controller.rows.map((each) => each.label)).toEqual(['March'])
  })

  /* A re-keyed table is a new element under the old id, and the old one is
     detached: still watched, it reported nothing ever again. */
  test('follows a table replaced under the same id, and the edits to it', async () => {
    document.body.innerHTML =
      '<div id="slot"><table id="src"><tbody><tr><th>March</th><td>1</td></tr></tbody></table></div>'
    const chartOne = chart('src')
    chartOne.controller.hostConnected()
    const slot = document.querySelector('#slot') as Element
    slot.innerHTML = '<table id="src"><tbody><tr><th>June</th><td>6</td></tr></tbody></table>'
    await new Promise((done) => setTimeout(done, 0))
    const before = chartOne.updates()
    const row = document.createElement('tr')
    row.innerHTML = '<th>July</th><td>7</td>'
    document.querySelector('tbody')?.append(row)
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBeGreaterThan(before)
    expect(chartOne.controller.rows.map((each) => each.label)).toEqual(['June', 'July'])
  })

  /* A cell's `data-value` is its number, so a page that edits a reading
     changes the attribute. Watched for text alone, the chart drew the old
     number. */
  test('reads a cell again when its `data-value` or `data-tone` changes', async () => {
    document.body.innerHTML =
      '<table id="src"><tbody><tr><th>March</th><td data-value="1">One</td></tr></tbody></table>'
    const chartOne = chart('src')
    chartOne.controller.hostConnected()
    const cell = document.querySelector('td') as HTMLElement
    expect(chartOne.controller.series).toMatchObject([{ points: [{ value: 1 }] }])
    let before = chartOne.updates()
    cell.dataset.value = '7'
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBeGreaterThan(before)
    expect(chartOne.controller.series).toMatchObject([{ points: [{ value: 7 }] }])
    before = chartOne.updates()
    cell.dataset.tone = 'danger'
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBeGreaterThan(before)
    expect(chartOne.controller.series).toMatchObject([{ points: [{ tone: 'danger' }] }])
  })

  /* The table's other attributes are not readings, and a page writing one is
     not asking the chart to draw again. */
  test('and not when an attribute nothing reads changes', async () => {
    document.body.innerHTML =
      '<table id="src"><tbody><tr><th>March</th><td data-value="1">One</td></tr></tbody></table>'
    const chartOne = chart('src')
    chartOne.controller.hostConnected()
    const before = chartOne.updates()
    document.querySelector('td')?.setAttribute('class', 'picked')
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBe(before)
  })

  test('and stops asking once the chart is gone', async () => {
    document.body.innerHTML = '<table id="src"><tbody><tr><td>1</td></tr></tbody></table>'
    const chartOne = chart('src')
    chartOne.controller.hostConnected()
    chartOne.controller.hostDisconnected()
    const before = chartOne.updates()
    document.querySelector('tbody')?.append(document.createElement('tr'))
    document.body.innerHTML = '<table id="src"><tbody><tr><td>2</td></tr></tbody></table>'
    await new Promise((done) => setTimeout(done, 0))
    expect(chartOne.updates()).toBe(before)
  })
})

describe('what it parsed', () => {
  /* A render reads `series` several times over and the pointer reads the row
     count on every move, so a parse per read was a table walk per pointermove.
     The parse is held against the table and the edit it saw, and the same
     array comes back until one of them moves. */
  const TABLE = (id: string, rows: string) =>
    `<table id="${id}"><thead><tr><th>Month</th><th>Revenue</th></tr></thead><tbody>${rows}</tbody></table>`
  const ROW = (label: string, value: number) => `<tr><th>${label}</th><td>${value}</td></tr>`

  test('is the same array on every read until the table changes', () => {
    document.body.innerHTML = TABLE('src', ROW('March', 1))
    const one = chart('src')
    one.controller.hostConnected()
    expect(one.controller.series).toBe(one.controller.series)
    expect(one.controller.rows).toBe(one.controller.rows)
  })

  test('and a fresh one once an edit has been delivered', async () => {
    document.body.innerHTML = TABLE('src', ROW('March', 1))
    const one = chart('src')
    one.controller.hostConnected()
    const series = one.controller.series
    const rows = one.controller.rows
    const row = document.createElement('tr')
    row.innerHTML = '<th>April</th><td>2</td>'
    document.querySelector('tbody')?.append(row)
    await new Promise((done) => setTimeout(done, 0))
    expect(one.controller.series).not.toBe(series)
    expect(one.controller.rows).not.toBe(rows)
    expect(one.controller.rows.map((each) => each.label)).toEqual(['March', 'April'])
  })

  test('or once `for` names another table', () => {
    document.body.innerHTML = `${TABLE('src', ROW('March', 1))}${TABLE('other', ROW('May', 3))}`
    const one = chart('src')
    one.controller.hostConnected()
    const rows = one.controller.rows
    one.host.for = 'other'
    one.controller.watch()
    expect(one.controller.rows).not.toBe(rows)
    expect(one.controller.rows.map((each) => each.label)).toEqual(['May'])
  })

  /* Compared by identity rather than by id, so a table replaced under the same
     name, which a framework re-rendering a page does, is parsed again. */
  test('or once the table is a different element under the same id', () => {
    document.body.innerHTML = TABLE('src', ROW('March', 1))
    const one = chart('src')
    one.controller.hostConnected()
    const rows = one.controller.rows
    document.body.innerHTML = TABLE('src', ROW('June', 6))
    expect(one.controller.rows).not.toBe(rows)
    expect(one.controller.rows.map((each) => each.label)).toEqual(['June'])
  })
})

/* An edit to one cell of a long table read the whole table again: 348
   milliseconds at 100,000 rows. Now the rows the edit touched are read, and a
   series no edit touched is the same object it was. */
describe('an edit inside a row', () => {
  const TABLE = `<table id="src"><thead><tr><th>Month</th><th>Direct</th><th>Referral</th></tr></thead><tbody>
    <tr><th>Jan</th><td>10</td><td>4</td></tr>
    <tr><th>Feb</th><td>20</td><td>8</td></tr>
    <tr><th>Mar</th><td>30</td><td>12</td></tr>
  </tbody></table>`

  test('reads that row again, and keeps every other series as it was', async () => {
    document.body.innerHTML = TABLE
    const one = chart('src')
    one.controller.hostConnected()
    const [direct, referral] = one.controller.series as Array<{ points: { value: number }[] }>
    const cell = document.querySelector('tbody tr:nth-child(2) td') as HTMLElement
    cell.textContent = '25'
    await new Promise((done) => setTimeout(done, 0))
    const [nextDirect, nextReferral] = one.controller.series as (typeof direct)[]
    expect(nextDirect?.points.map((point) => point.value)).toEqual([10, 25, 30])
    expect(nextReferral).toBe(referral)
    expect(nextDirect).not.toBe(direct)
    expect(one.controller.rows[1]?.label).toBe('Feb')
    expect(
      (one.controller.rows[1] as unknown as { cells: { text: string }[] }).cells[0]?.text,
    ).toBe('25')
  })

  test('takes a blank out of its series, and a number back in, at its row', async () => {
    document.body.innerHTML = TABLE
    const one = chart('src')
    one.controller.hostConnected()
    void one.controller.series
    const cell = document.querySelector('tbody tr:nth-child(2) td') as HTMLElement
    cell.textContent = ''
    await new Promise((done) => setTimeout(done, 0))
    const at = () =>
      (one.controller.series as Array<{ points: { at: number }[] }>)[0]?.points.map(
        (point) => point.at,
      )
    expect(at()).toEqual([0, 2])
    cell.textContent = '7'
    await new Promise((done) => setTimeout(done, 0))
    expect(at()).toEqual([0, 1, 2])
  })

  test('renamed in its heading, renames that reading', async () => {
    document.body.innerHTML = TABLE
    const one = chart('src')
    one.controller.hostConnected()
    void one.controller.series
    ;(document.querySelector('tbody tr:nth-child(3) th') as HTMLElement).textContent = 'March'
    await new Promise((done) => setTimeout(done, 0))
    const series = one.controller.series as Array<{ points: { label: string }[] }>
    expect(series.map((each) => each.points[2]?.label)).toEqual(['March', 'March'])
    expect(one.controller.rows[2]?.label).toBe('March')
  })
})

/* A heading is words a page translates and renames, so a list of series
   matched by heading stopped matching when it did. A key on the heading is
   matched first, and the heading still works. */
describe('a series key', () => {
  test('names a series in a list as its heading does', () => {
    document.body.innerHTML = `<table id="src"><thead><tr><th>Month</th><th data-key="direct">Directo</th><th>Referral</th></tr></thead><tbody>
      <tr><th>Jan</th><td>10</td><td>4</td></tr></tbody></table>`
    const one = chart('src')
    one.controller.hostConnected()
    expect(one.controller.idOf('direct')).toBe('direct')
    expect(one.controller.idOf('Directo')).toBe('direct')
    expect(one.controller.idOf('REFERRAL')).toBe('referral')
    one.controller.hide(['Directo'])
    expect([...one.controller.hidden]).toEqual(['direct'])
    one.controller.hide(['direct', 'Referral'])
    expect([...one.controller.hidden]).toEqual(['direct', 'referral'])
  })
})

/* A legend and a chart each name the table and neither names the other, so the
   series a legend hides are kept against the table, where both find them. */
describe('the series hidden on a table', () => {
  test('are shared by everything reading it, and redraw each', () => {
    document.body.innerHTML = '<table id="src"><tr><td>1</td></tr></table>'
    const legend = chart('src')
    const line = chart('src')
    legend.controller.hostConnected()
    line.controller.hostConnected()
    legend.controller.hide([' Direct ', 'PARTNER'])
    expect([...line.controller.hidden]).toEqual(['direct', 'partner'])
    expect([legend.updates(), line.updates()]).toEqual([1, 1])
  })

  test('redraw nothing when the set did not move', () => {
    document.body.innerHTML = '<table id="src"><tr><td>1</td></tr></table>'
    const one = chart('src')
    one.controller.hostConnected()
    one.controller.hide(['a'])
    one.controller.hide(['A'])
    expect(one.updates()).toBe(1)
  })

  test('belong to their table and no other', () => {
    document.body.innerHTML =
      '<table id="a"><tr><td>1</td></tr></table><table id="b"><tr><td>1</td></tr></table>'
    const first = chart('a')
    const second = chart('b')
    first.controller.hostConnected()
    second.controller.hostConnected()
    first.controller.hide(['x'])
    expect([second.controller.hidden.size, second.updates()]).toEqual([0, 0])
  })

  test('stop redrawing a reader that has left', () => {
    document.body.innerHTML = '<table id="src"><tr><td>1</td></tr></table>'
    const stays = chart('src')
    const leaves = chart('src')
    stays.controller.hostConnected()
    leaves.controller.hostConnected()
    leaves.controller.hostDisconnected()
    stays.controller.hide(['x'])
    expect(leaves.updates()).toBe(0)
  })

  /* A legend of the rows and one of the columns share a table and not a list,
     so each writes among its own names and keeps what the other hid. */
  test('are written among some names, keeping what was hidden outside them', () => {
    document.body.innerHTML = '<table id="src"><tr><td>1</td></tr></table>'
    const one = chart('src')
    one.controller.hostConnected()
    one.controller.hide(['Feb'], ['Jan', 'Feb', 'Mar'])
    one.controller.hide(['Direct'], ['Direct', 'Referral'])
    expect([...one.controller.hidden].sort()).toEqual(['direct', 'feb'])
    expect(one.controller.hide([], ['Direct', 'Referral'])).toBe(
      document.getElementById('src') as Element,
    )
    expect([...one.controller.hidden]).toEqual(['feb'])
  })

  test('are none where the id names no table', () => {
    document.body.innerHTML = ''
    const one = chart('missing')
    expect(one.controller.hide(['x'])).toBeNull()
    expect(one.controller.hidden.size).toBe(0)
  })
})
