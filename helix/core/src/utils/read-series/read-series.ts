import { lazyRows, slotValues } from '../lazy-rows/lazy-rows.js'

/** One point in a series: what it is called, what it is worth, and when. */
export interface SeriesPoint {
  /**
   * The row the reading is in, counting from zero, which is its place among
   * the rows `readRows` reads and so the category it is drawn at.
   */
  at: number
  /**
   * The row's own label, taken from its header cell.
   */
  label: string
  /**
   * The number the cell holds.
   */
  value: number
  /**
   * The machine-readable instant, if the row header carries a `<time>`.
   */
  when?: string
  /**
   * The tone the cell asked for through `data-tone`, where it carries one.
   */
  tone?: string
}

/** One column of a table, read as a series. */
export interface Series {
  /**
   * The key its heading's `data-key` or its `data` column gives, which names
   * it in a list of series as its name does and survives a translated or
   * renamed heading.
   */
  key?: string
  /**
   * The column's name, from the header row, or the table's caption where the
   * table has one column and therefore one series to name.
   */
  name: string
  /**
   * The rows, in the order the table gives them.
   */
  points: SeriesPoint[]
}

/* A grid's own rows and cells, by role and by tag.
 *
 * **Both, because `helix-table` sets its roles through `ElementInternals`.**
 * That writes no attribute at all, which is the whole point of it: the
 * semantics reach the accessibility tree and never the DOM. So a selector of
 * `[role="row"]` matches a hand-rolled grid and matches nothing at all in this
 * library's own table, and a selector of the tag matches ours and nothing
 * anybody else builds. Neither alone is the answer. */
const ROWS = 'helix-table-row, helix-headless-table-row, [role="row"]'
const CELLS =
  'helix-table-cell, helix-headless-table-cell, [role="cell"], [role="gridcell"], [role="rowheader"]'
const COLUMNS = 'helix-table-column, helix-headless-table-column, [role="columnheader"]'

/** Whether an element is a grid rather than a document table. */
const isGrid = (element: Element): boolean =>
  element.getAttribute('role') === 'table' ||
  element.getAttribute('role') === 'grid' ||
  /^helix-(headless-)?table$/i.test(element.tagName)

/** The minus sign, U+2212, which typography prefers and `Number()` does not read. */
const MINUS = /\u2212/g

/** A cell that only marks a blank, such as a dash, which is no number and no mistake. */
const BLANK_MARK = /^[-\u2010-\u2015\u2212]+$/

/**
 * The number a cell's text or `data-value` holds, or nothing.
 *
 * `Number()` rather than `parseFloat`, because the second reads `12abc` as 12:
 * a value that is nearly a number is a mistake worth dropping rather than
 * rounding off. The minus sign, U+2212, reads as a hyphen-minus, since
 * `−14` is how a typeset table writes a negative and `Number()` read it as
 * none.
 *
 * **No locale is guessed.** `1.240` is one and a quarter in English and one
 * thousand two hundred and forty in German, and nothing in the text says which:
 * it reads as JavaScript reads it, 1.24. A cell that has to be an exact number
 * written some other way carries it in `data-value`.
 */
export const cellNumber = (raw: string): number | undefined => {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return undefined
  }
  const value = Number(trimmed.replace(MINUS, '-'))
  return Number.isFinite(value) ? value : undefined
}

/**
 * Whether a cell holds words where its column holds numbers: not empty, not a
 * dash marking a blank, and no number.
 */
const unread = (raw: string): boolean => {
  const trimmed = raw.trim()
  return trimmed !== '' && !BLANK_MARK.test(trimmed) && cellNumber(trimmed) === undefined
}

/**
 * Hears the first cell of a column with numbers in it that did not read as a
 * number, such as `1,240` or `$1.2k` with no `data-value`.
 */
export type UnreadCell = (text: string, column: string) => void

/** A row of the source as it is read: its heading cell and the cells after it. */
interface SourceRow {
  /**
   * The cells after the heading, one per column.
   */
  cells: Element[]
  /**
   * The row itself.
   */
  element: Element
  /**
   * The heading cell, which names the row.
   */
  head: Element | undefined
}

/** A row heading's words and the instant its `<time>` carries. */
const headingOf = (head: Element | undefined): { label: string; when?: string } => {
  const when = head?.querySelector('time')?.getAttribute('datetime')
  return { label: head?.textContent?.trim() ?? '', ...(when ? { when } : {}) }
}

/** The raw words of a cell a number is read from: its `data-value`, or its text. */
const rawOf = (cell: Element): string =>
  (cell as HTMLElement).dataset?.value ?? cell.textContent ?? ''

/** A cell read as a point at `at`, or nothing where it holds no number. */
const pointOf = (
  cell: Element,
  at: number,
  heading: { label: string; when?: string },
): SeriesPoint | undefined => {
  const value = cellNumber(rawOf(cell))
  if (value === undefined) {
    return undefined
  }
  const tone = (cell as HTMLElement).dataset?.tone
  return {
    at,
    label: heading.label,
    value,
    ...(tone ? { tone } : {}),
    ...(heading.when ? { when: heading.when } : {}),
  }
}

/** A cell as a reader sees it, named by its column. */
const rowCellOf = (name: string, cell: Element): RowCell => {
  const text = cell.textContent?.trim() ?? ''
  const value = cellNumber((cell as HTMLElement).dataset?.value ?? text)
  return { name, text, ...(value === undefined ? {} : { value }) }
}

/** A table read once: the series a chart draws, and the rows a reader is shown. */
export interface TableRead {
  /**
   * Every row, each read from the table when it is asked for.
   */
  rows: Row[]
  /**
   * One per column with numbers in it.
   */
  series: Series[]
}

/** What a read keeps so `patchTable` can read one row again. */
interface Kept {
  /** Every column as a series, those with no numbers included. */
  all: Series[]
  /** Each row's label. */
  labels: string[]
  /** The instant each row's heading carries, by row, where it carries one. */
  whens: Map<number, string>
  /** Each column's heading, which names a row's cell there. */
  names: string[]
  /** The rows, in order. */
  rows: SourceRow[]
}

const KEPT = new WeakMap<TableRead, Kept>()

/** A grid's own cells, by role and by tag. */
const cellsOf = (row: Element): Element[] => [...row.querySelectorAll(CELLS)]

/** The headings and keys of the columns, and the rows, of a table or a grid. */
const sourceOf = (table: Element): { heads: Element[]; rows: SourceRow[]; fallback: string } => {
  if (isGrid(table)) {
    return {
      fallback: table.getAttribute('label') ?? '',
      heads: [...table.querySelectorAll(COLUMNS)].slice(1),
      rows: gridRows(table).map((row) => {
        const cells = cellsOf(row)
        return { cells: cells.slice(1), element: row, head: cells[0] }
      }),
    }
  }
  const element = table as HTMLTableElement
  return {
    fallback: element.caption?.textContent?.trim() ?? '',
    heads: [...(element.tHead?.rows[0]?.cells ?? [])].slice(1),
    rows: [...(element.tBodies[0]?.rows ?? [])].map((row) => {
      const cells = [...row.cells]
      return { cells: cells.slice(1), element: row, head: cells[0] }
    }),
  }
}

/** The rows of a read, each read from its cells when it is asked for. */
const rowsOf = (kept: Kept): Row[] =>
  lazyRows(
    kept.rows.length,
    (at) => {
      const when = kept.whens.get(at)
      return { label: kept.labels[at] ?? '', ...(when ? { when } : {}) }
    },
    (at) =>
      (kept.rows[at] as SourceRow).cells.map((cell, column) =>
        rowCellOf(kept.names[column] ?? '', cell),
      ),
    {
      names: kept.all.map((_, column) => kept.names[column] ?? ''),
      numeric: kept.all.map((one) => one.points.length > 0),
    },
    {
      labels: () => kept.labels,
      values: (column) => slotValues(kept.all[column]?.points, kept.rows.length),
    },
  )

/** A read built from what it keeps. */
const finish = (kept: Kept): TableRead => {
  const read = { rows: rowsOf(kept), series: plotted(kept.all) }
  KEPT.set(read, kept)
  return read
}

/**
 * Reads a table, or a grid built from roles, as series and as rows, in one
 * pass over its cells.
 *
 * The shape is the ordinary one: a header row naming the series, a first
 * column of row headers, and numbers in the rest. A single-column table has
 * one series and takes its name from the caption, since a header row of one is
 * usually absent. A heading's `data-key` names its series in `lines`,
 * `hidden-series` and every other list of series, and stays the same when the
 * heading's words are translated.
 *
 * `data-value` wins over the cell's text, because `$1.2k` is what a reader
 * should see and is not a number. The text is read by `cellNumber`, which
 * takes `Number()`'s reading of it and guesses no locale: a value that is
 * nearly a number is a mistake worth dropping, and a dropped point is visible
 * where a silently truncated one is not. `heard` is told of the first cell of
 * words in each column of numbers, which is how a chart warns that `1,240`
 * drew nothing.
 *
 * **A dropped point keeps its place.** Each point carries `at`, the row it was
 * read from, and a chart draws it at that row's category. Counted by position
 * in `points`, a blank in March slid April's reading under March's label.
 *
 * **Each reading is held once**, in its series. The rows keep the cells and
 * read one when it is asked for, which is a tooltip's row or a page of the
 * table. Read in a second pass up front, rows cost as much again as the series
 * and held every reading twice.
 *
 * **A grid reads as the page it is showing.** A table element holds every row
 * it has, and a paginated grid may be holding twenty of two thousand.
 */
export const readTable = (table: Element, heard?: UnreadCell): TableRead => {
  const { fallback, heads, rows } = sourceOf(table)
  const names = heads.map((cell) => cell.textContent?.trim() ?? '')
  const keys = heads.map((cell) => (cell as HTMLElement).dataset?.key ?? '')
  let count = 0
  for (const row of rows) {
    count = Math.max(count, row.cells.length)
  }
  const headings = rows.map((row) => headingOf(row.head))
  const all: Series[] = []
  for (let column = 0; column < count; column += 1) {
    const name = names[column] ?? fallback
    let missed: string | undefined
    const points: SeriesPoint[] = []
    rows.forEach((row, at) => {
      const cell = row.cells[column]
      if (!cell) {
        return
      }
      const point = pointOf(cell, at, headings[at] as { label: string })
      if (point) {
        points.push(point)
      } else if (missed === undefined && unread(rawOf(cell))) {
        missed = rawOf(cell).trim()
      }
    })
    /* A column of notes is no series and no mistake, so a cell of words is
       heard only where the column's other cells read as numbers. */
    if (missed !== undefined && points.length > 0) {
      heard?.(missed, name)
    }
    const key = keys[column]
    all.push({ ...(key ? { key } : {}), name, points })
  }
  const whens = new Map<number, string>()
  headings.forEach((one, at) => {
    if (one.when) {
      whens.set(at, one.when)
    }
  })
  return finish({ all, labels: headings.map((one) => one.label), names, rows, whens })
}

/** Whether two readings of one row draw and say the same. */
const samePoint = (one: SeriesPoint | undefined, two: SeriesPoint | undefined): boolean =>
  one === two ||
  (one !== undefined &&
    two !== undefined &&
    one.value === two.value &&
    one.label === two.label &&
    one.tone === two.tone &&
    one.when === two.when)

/** The place of the point at row `at` in a series, or where it would go. */
const placeIn = (points: readonly SeriesPoint[], at: number): number => {
  let low = 0
  let high = points.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((points[middle] as SeriesPoint).at < at) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

/**
 * A read with these rows of the table read again, or nothing where only a
 * whole read will do: a row added, removed or moved, a row with more cells
 * than there are columns, or a read this did not make.
 *
 * **An edit to one cell reads one row.** A whole read of 100,000 rows took
 * 348 milliseconds for one changed cell, measured in Chromium on December 18,
 * 2026. Each series keeps its points in row order, so a row's point is found
 * by halving and replaced, and a series no changed row touches is the same
 * object as before.
 */
export const patchTable = (
  read: TableRead,
  table: Element,
  changed: Iterable<Element>,
  heard?: UnreadCell,
): TableRead | undefined => {
  const kept = KEPT.get(read)
  if (!kept || isGrid(table)) {
    return undefined
  }
  const body = (table as HTMLTableElement).tBodies[0]
  if (!body || body.rows.length !== kept.rows.length) {
    return undefined
  }
  const rows = kept.rows.slice()
  const labels = kept.labels.slice()
  const whens = new Map(kept.whens)
  const all = kept.all.slice()
  const copied = new Set<number>()
  for (const element of changed) {
    const given = (element as HTMLTableRowElement).sectionRowIndex
    /* A DOM that does not keep `sectionRowIndex`, such as a test double's,
       finds the row by walking. */
    const at =
      typeof given === 'number' ? given : [...body.rows].indexOf(element as HTMLTableRowElement)
    if (element.parentElement !== body || rows[at]?.element !== element) {
      return undefined
    }
    const cells = [...(element as HTMLTableRowElement).cells]
    const row = { cells: cells.slice(1), element, head: cells[0] }
    if (row.cells.length > all.length) {
      return undefined
    }
    rows[at] = row
    const heading = headingOf(row.head)
    labels[at] = heading.label
    if (heading.when) {
      whens.set(at, heading.when)
    } else {
      whens.delete(at)
    }
    all.forEach((series, column) => {
      const place = placeIn(series.points, at)
      const was = series.points[place]?.at === at ? series.points[place] : undefined
      const cell = row.cells[column]
      const point = cell ? pointOf(cell, at, heading) : undefined
      if (cell && !point && series.points.length > 0 && unread(rawOf(cell))) {
        heard?.(rawOf(cell).trim(), series.name)
      }
      if (samePoint(was, point)) {
        return
      }
      if (!copied.has(column)) {
        copied.add(column)
        all[column] = { ...series, points: series.points.slice() }
      }
      const points = (all[column] as Series).points
      if (point) {
        points.splice(place, was ? 1 : 0, point)
      } else if (was) {
        points.splice(place, 1)
      }
    })
  }
  return finish({ all, labels, names: kept.names, rows, whens })
}

/* A grid's rows that hold readings, which leaves out a header row.
 *
 * A grid written with roles by hand puts its column headers in a row of their
 * own, and that row has no cell. Counted, it is a category with no name at the
 * front of every chart, and every row after it is one place along. */
const gridRows = (grid: Element): Element[] =>
  [...grid.querySelectorAll(ROWS)].filter((row) => row.querySelector(CELLS) !== null)

/* A column with no numbers in it is not a series.
 *
 * Every column is read, and a column of notes arrives here as a series with a
 * name and no points. Nothing draws it, so it is invisible until `Legend` names
 * it anyway: a swatch in the palette against a column no chart plotted, and
 * every series after it shifted a color. */
const plotted = (series: Series[]): Series[] => series.filter((one) => one.points.length > 0)

/**
 * Reads a table as series, one per data column. `readTable` reads the rows
 * as well, in the same pass.
 *
 * **The table is the chart's accessible representation.** Every chart here
 * takes its numbers from real markup by preference, so the page is readable
 * with no script at all, sortable by anything that sorts tables, and correct
 * in a screen reader without a parallel description kept in step by hand. A
 * chart's `data` takes the same shape for a page that has no table to show.
 */
export const readSeries = (table: Element, heard?: UnreadCell): Series[] =>
  readTable(table, heard).series

/**
 * A series laid out one slot per row, with nothing in a slot whose cell was
 * blank or did not parse.
 *
 * This is the shape a chart drawing categories wants: slot `i` is the reading at
 * the `i`th row, which is the label under it and the row the tooltip reads.
 */
export const byRow = (series: Series | undefined, rows: number): (SeriesPoint | undefined)[] => {
  const slots: (SeriesPoint | undefined)[] = Array.from({ length: rows }, () => undefined)
  for (const point of series?.points ?? []) {
    if (point.at >= 0 && point.at < rows) {
      slots[point.at] = point
    }
  }
  return slots
}

/**
 * A series cut into its unbroken runs, where a run ends at a row with no
 * reading.
 *
 * A line drawn through a gap claims a value in the gap. Drawn as runs, the
 * line stops at the last reading before a blank and starts again at the first
 * one after it.
 */
export const unbroken = (series: Series): SeriesPoint[][] => {
  const runs: SeriesPoint[][] = []
  let previous: SeriesPoint | undefined
  for (const point of series.points) {
    const run = runs.at(-1)
    if (run && previous && point.at === previous.at + 1) {
      run.push(point)
    } else {
      runs.push([point])
    }
    previous = point
  }
  return runs
}

/** One cell of a row, as a reader sees it and as a chart measures it. */
export interface RowCell {
  /**
   * The column's name, from the header.
   */
  name: string
  /**
   * The cell's own text, which is what a reader sees.
   */
  text: string
  /**
   * The number behind it, where there is one.
   */
  value?: number
  /**
   * The tone the cell asked for through `data-tone`, where a phone's table
   * read one, as a heatmap's cell takes it.
   */
  tone?: string
}

/** One row of a table, headed and with every cell in it. */
export interface Row {
  /**
   * Every cell in the row, in order, numeric or not.
   */
  cells: RowCell[]
  /**
   * The row's own label, from its header cell.
   */
  label: string
  /**
   * The machine-readable instant, if the row header carries a `<time>`.
   */
  when?: string
}

/**
 * Reads a table as rows: every cell with its text and its number, the columns
 * nothing plots included.
 *
 * **Everything a series leaves out, a tooltip needs.** A series keeps the
 * parsed number and drops a column of notes. A tooltip saying `128000` where
 * the table says `$128k` would overrule the table, and a column of notes
 * beside the figures is what a reader wants when a pointer rests on a reading.
 * Each row is read when it is asked for: see `readTable`.
 */
export const readRows = (table: Element): Row[] => readTable(table).rows

/**
 * A series name as it is matched: trimmed and in lower case, since a column's
 * heading is matched without regard to case or surrounding space everywhere a
 * name is written, in `lines`, `hidden-series` and `hide()` alike.
 */
export const seriesKey = (name: string): string => name.trim().toLowerCase()

/**
 * The name a series is kept by in a list of what is hidden: its key where
 * its heading or its `data` column gives one, and its name otherwise, each
 * as `seriesKey` writes it.
 */
export const seriesId = (series: Pick<Series, 'key' | 'name'>): string =>
  seriesKey(series.key || series.name)

/**
 * Whether a list of series, as `seriesNames` reads one, names this series by
 * its key or by its heading.
 */
export const listsSeries = (
  list: ReadonlySet<string>,
  series: Pick<Series, 'key' | 'name'>,
): boolean =>
  list.has(seriesKey(series.name)) || (series.key !== undefined && list.has(seriesKey(series.key)))

/** Where the highest and the lowest readings are, by place, or none. */
export interface Extremes {
  /** The place of the highest reading, the first where several tie. */
  high?: number
  /** The place of the lowest reading, the first where several tie. */
  low?: number
}

/**
 * Where the highest and the lowest readings stand. A blank slot is passed
 * over, and a list with nothing in it has neither.
 *
 * Sparkline's overview and Heatmap's busiest place each looked for these.
 */
export const extremesOf = (slots: readonly (number | undefined)[]): Extremes => {
  const found: Extremes = {}
  slots.forEach((value, at) => {
    if (value === undefined) {
      return
    }
    if (found.high === undefined || value > (slots[found.high] as number)) {
      found.high = at
    }
    if (found.low === undefined || value < (slots[found.low] as number)) {
      found.low = at
    }
  })
  return found
}

/** Where an overview's readings stand, by place, and how many readings there are. */
export interface OverviewPlaces {
  /** How many readings there are, the blanks left out. */
  count: number
  /** The place of the first reading. */
  first: number
  /** The place of the highest reading, the first where several tie. */
  high: number
  /** The place of the last reading. */
  last: number
  /** The place of the lowest reading, the first where several tie. */
  low: number
}

/**
 * Where the readings an overview names stand: the first and the last, the
 * highest and the lowest, and how many there are. A blank slot is passed
 * over, and fewer than two readings make no overview.
 *
 * Line Chart's and Area Chart's overviews, which say what each series came to
 * as Sparkline's says what its one series did.
 */
export const overviewOf = (slots: readonly (number | undefined)[]): OverviewPlaces | undefined => {
  let count = 0
  let first = -1
  let last = -1
  for (let at = 0; at < slots.length; at += 1) {
    if (slots[at] !== undefined) {
      count += 1
      first = first < 0 ? at : first
      last = at
    }
  }
  const { high, low } = extremesOf(slots)
  if (count < 2 || high === undefined || low === undefined) {
    return undefined
  }
  return { count, first, high, last, low }
}
