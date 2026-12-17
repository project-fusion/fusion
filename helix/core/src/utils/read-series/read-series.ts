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

/**
 * The largest of some counts, or zero. A loop, because spread into `Math.max`
 * a table of a few hundred thousand rows is more arguments than a call takes.
 */
const widest = (counts: readonly number[]): number => {
  let most = 0
  for (const count of counts) {
    most = Math.max(most, count)
  }
  return most
}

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

/**
 * One column read as a series, and the first of its cells that held words
 * told to `heard` where the column holds numbers.
 */
const columnOf = (
  name: string,
  cells: Array<{ cell: Element | undefined; head: Element | undefined }>,
  heard: UnreadCell | undefined,
): Series => {
  let missed: string | undefined
  const points = cells.flatMap(({ cell, head }, at) => {
    if (!cell) {
      return []
    }
    const raw = (cell as HTMLElement).dataset?.value ?? cell.textContent ?? ''
    const value = cellNumber(raw)
    if (value === undefined) {
      if (missed === undefined && unread(raw)) {
        missed = raw.trim()
      }
      return []
    }
    const when = head?.querySelector('time')?.getAttribute('datetime')
    const tone = (cell as HTMLElement).dataset?.tone
    return [
      {
        at,
        label: head?.textContent?.trim() ?? '',
        value,
        ...(tone ? { tone } : {}),
        ...(when ? { when } : {}),
      },
    ]
  })
  /* A column of notes is no series and no mistake, so a cell of words is
     heard only where the column's other cells read as numbers. */
  if (missed !== undefined && points.length > 0) {
    heard?.(missed, name)
  }
  return { name, points }
}

/**
 * Reads a grid built from roles rather than from table markup.
 *
 * The shape is the same question asked of different elements: a first row of
 * column headers naming the series, a first cell per row labeling it, and
 * numbers in the rest. `helix-table` puts its columns beside its rows rather
 * than inside a header row, so the columns are looked for in the whole grid and
 * the rows are read separately.
 *
 * **A paginated grid reads as the page it is showing.** That is worth knowing
 * before pointing a chart at one: a table element holds every row it has, and a
 * grid may be holding twenty of two thousand. The chart is not wrong, the
 * question was.
 */
const readGrid = (grid: Element, heard?: UnreadCell): Series[] => {
  const columns = [...grid.querySelectorAll(COLUMNS)]
  const rows = gridRows(grid)
  const names = columns.slice(1).map((cell) => cell.textContent?.trim() ?? '')
  const cellsOf = (row: Element): Element[] => [...row.querySelectorAll(CELLS)]
  const count = widest(rows.map((row) => cellsOf(row).length - 1))

  return Array.from({ length: count }, (_, column) =>
    columnOf(
      names[column] ?? grid.getAttribute('label') ?? '',
      rows.map((row) => {
        const cells = cellsOf(row)
        return { cell: cells[column + 1], head: cells[0] }
      }),
      heard,
    ),
  )
}

/* A grid's rows that hold readings, which leaves out a header row.
 *
 * A grid written with roles by hand puts its column headers in a row of their
 * own, and that row has no cell. Counted, it is a category with no name at the
 * front of every chart, and every row after it is one place along from where
 * `readSeries` and `readRows` say it is. */
const gridRows = (grid: Element): Element[] =>
  [...grid.querySelectorAll(ROWS)].filter((row) => row.querySelector(CELLS) !== null)

/* A column with no numbers in it is not a series.
 *
 * Both readers build one entry per data column and then drop the rows whose
 * cells will not parse, so a column of notes arrives here as a series with a
 * name and no points. Nothing draws it, so it is invisible until `Legend` names
 * it anyway: a swatch in the palette against a column no chart plotted, and
 * every series after it shifted a color. */
const plotted = (series: Series[]): Series[] => series.filter((one) => one.points.length > 0)

/**
 * Reads a table as series, one per data column.
 *
 * **The table is the chart's accessible representation, not a fallback for
 * one.** Every chart here takes its numbers from real markup by preference, so
 * the page is readable with no script at all, sortable by anything that sorts
 * tables, and correct in a screen reader without a parallel description that
 * has to be kept in step by hand. A chart's `data` takes the same shape for a
 * page that has no table to show, and is read by `seriesFromData`; the docs
 * steer every page that can show a table to the table.
 *
 * The shape is the ordinary one: a header row naming the series, a first column
 * of row headers, and numbers in the rest. A single-column table has one series
 * and takes its name from the caption, since a header row of one is usually
 * absent.
 *
 * `data-value` wins over the cell's text, because `$1.2k` is what a reader
 * should see and is not a number. The text is read by `cellNumber`, which
 * takes `Number()`'s reading of it and guesses no locale: a value that is
 * nearly a number is a mistake worth dropping rather than rounding off, and a
 * dropped point is visible where a silently truncated one is not. `heard` is
 * told of the first cell of words in each column of numbers, which is how a
 * chart warns that `1,240` drew nothing.
 *
 * **A dropped point keeps its place.** Each point carries `at`, the row it was
 * read from, and a chart draws it at that row's category. Counted by position
 * in `points`, a blank in March slid April's reading under March's label, and a
 * blank in the first column took a category off the axis for every series.
 * `byRow` lays a series out one slot per row with the blanks left empty.
 */
export const readSeries = (table: Element, heard?: UnreadCell): Series[] => {
  if (isGrid(table)) {
    return plotted(readGrid(table, heard))
  }
  const element = table as HTMLTableElement
  const names = [...(element.tHead?.rows[0]?.cells ?? [])]
    .slice(1)
    .map((cell) => cell.textContent?.trim() ?? '')
  const rows = [...(element.tBodies[0]?.rows ?? [])]
  const columns = widest(rows.map((row) => row.cells.length - 1))

  return plotted(
    Array.from({ length: columns }, (_, column) =>
      columnOf(
        names[column] ?? element.caption?.textContent?.trim() ?? '',
        rows.map((row) => ({ cell: row.cells[column + 1], head: row.cells[0] })),
        heard,
      ),
    ),
  )
}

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
 * Reads a table as rows rather than as columns.
 *
 * **Everything `readSeries` throws away on purpose, a tooltip needs.** That
 * function answers "what should I draw", so it keeps the parsed number and
 * discards the cell's text, and it drops a column whose cells are not numbers
 * at all. A chart drawing `128000` and a tooltip saying `128000` would be the
 * chart overruling the table, which already decided that number reads `$128k`;
 * and a column of notes beside the figures is exactly the extra a reader wants
 * when their pointer is resting on a reading.
 *
 * So this keeps both, and keeps the columns nothing plotted. A chart of two
 * series over a table of four columns still has four columns to show.
 *
 * The traversal is the same shape as `readSeries` and deliberately separate.
 * Folding them into one pass returning both would make every caller who wants
 * one build the other, and the two are asked for at different moments: series
 * on render, rows only where a pointer has stopped.
 */
export const readRows = (table: Element): Row[] => {
  const cell = (name: string, element: Element | undefined): RowCell | undefined => {
    if (!element) {
      return undefined
    }
    const text = element.textContent?.trim() ?? ''
    const value = cellNumber((element as HTMLElement).dataset?.value ?? text)
    return {
      name,
      text,
      ...(value === undefined ? {} : { value }),
    }
  }

  const row = (head: Element | undefined, rest: Element[], names: string[]): Row => {
    const when = head?.querySelector('time')?.getAttribute('datetime')
    return {
      cells: rest
        .map((one, index) => cell(names[index] ?? '', one))
        .filter((one): one is RowCell => one !== undefined),
      label: head?.textContent?.trim() ?? '',
      ...(when ? { when } : {}),
    }
  }

  if (isGrid(table)) {
    const names = [...table.querySelectorAll(COLUMNS)]
      .slice(1)
      .map((one) => one.textContent?.trim() ?? '')
    return gridRows(table).map((one) => {
      const cells = [...one.querySelectorAll(CELLS)]
      return row(cells[0], cells.slice(1), names)
    })
  }

  const element = table as HTMLTableElement
  const names = [...(element.tHead?.rows[0]?.cells ?? [])]
    .slice(1)
    .map((one) => one.textContent?.trim() ?? '')
  return [...(element.tBodies[0]?.rows ?? [])].map((one) =>
    row(one.cells[0], [...one.cells].slice(1), names),
  )
}

/**
 * A series name as it is matched: trimmed and in lower case, since a column's
 * heading is matched without regard to case or surrounding space everywhere a
 * name is written, in `lines`, `hidden-series` and `hide()` alike.
 */
export const seriesKey = (name: string): string => name.trim().toLowerCase()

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
