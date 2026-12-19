import { formatNumbers } from '../format-numbers/format-numbers.js'
import { lazyRows, slotValues } from '../lazy-rows/lazy-rows.js'
import {
  cellNumber,
  type Row,
  type RowCell,
  type Series,
  type SeriesPoint,
} from '../read-series/read-series.js'

/**
 * One cell of a chart's `data`: a number, words, a blank, or a number with
 * the words it is shown as, such as `{ value: 128000, text: '$128k' }`.
 */
export type ChartDatum = number | string | null | undefined | { text: string; value: number }

/**
 * A column of a chart's `data`: its heading, or its heading and a key that
 * names it in `lines`, `hidden-series` and every other list of series, which
 * stays the same when the heading is translated or renamed.
 */
export type ChartColumn = string | { key: string; label: string }

/**
 * A chart's readings given as data, in the shape a table has.
 *
 * ```js
 * chart.data = {
 *   caption: 'Sessions by channel',
 *   columns: ['Month', 'Direct', 'Referral'],
 *   rows: [
 *     ['Jan', 10, 4],
 *     ['Feb', 20, 8],
 *   ],
 * }
 * ```
 */
export interface ChartData {
  /**
   * The chart's name where it has no `label`, as a table's caption is, and
   * the series' name where there is one column and no heading for it.
   */
  caption?: string
  /**
   * The column headings. The first heads the row labels, and each after it
   * names a series. A column given as `{ key, label }` is shown as its label
   * and matched by its key.
   */
  columns: ChartColumn[]
  /**
   * One row per reading: its label first, then a cell per column.
   */
  rows: ReadonlyArray<readonly [label: string, ...cells: ChartDatum[]]>
}

/**
 * Whether `data` has the shape a chart reads: an object with an array of
 * `columns` and an array of `rows`, each row an array. Any other value draws
 * the empty state, where it would throw from the render.
 */
export const isChartData = (data: unknown): data is ChartData => {
  const shape = data as Partial<ChartData> | null
  return (
    typeof shape === 'object' &&
    shape !== null &&
    Array.isArray(shape.columns) &&
    Array.isArray(shape.rows) &&
    shape.rows.every((row) => Array.isArray(row))
  )
}

/**
 * The number in a cell and the words it is shown as, written in `locale`.
 *
 * Through `formatNumbers`, which keeps one formatter a locale: building an
 * `Intl.NumberFormat` for each cell was 225 milliseconds of 10,000 readings,
 * measured in Chromium on October 10, 2026, the most of what drawing them cost.
 */
const cellOf = (datum: ChartDatum, locale: string): { text: string; value?: number } => {
  const value = numberIn(datum)
  if (datum === null || datum === undefined) {
    return { text: '' }
  }
  if (typeof datum === 'object') {
    return value === undefined ? { text: datum.text } : { text: datum.text, value }
  }
  if (typeof datum === 'number') {
    return value === undefined ? { text: '' } : { text: formatNumbers(locale)(datum), value }
  }
  return value === undefined ? { text: datum } : { text: datum, value }
}

/**
 * The number in a cell, where it holds one, without the words it is shown as,
 * which a series has no use for: writing 400,000 numbers in a locale to throw
 * the words away was most of what reading four series of 100,000 cost.
 */
const numberIn = (datum: ChartDatum): number | undefined => {
  if (datum === null || datum === undefined) {
    return undefined
  }
  if (typeof datum === 'object') {
    return Number.isFinite(datum.value) ? datum.value : undefined
  }
  if (typeof datum === 'number') {
    return Number.isFinite(datum) ? datum : undefined
  }
  /* Words are read as a table cell's text is, by `cellNumber`: `12abc` is
     words and not 12, and `−14` with a minus sign is -14. */
  return cellNumber(datum)
}

/** A column's heading, where `data.columns` gives it a key as well. */
export const columnHeading = (column: ChartColumn | undefined): string | undefined =>
  column === undefined ? undefined : typeof column === 'string' ? column : column.label

/** A column's key, where `data.columns` gives it one. */
const keyOf = (column: ChartColumn | undefined): string | undefined =>
  column !== undefined && typeof column === 'object' && column.key !== '' ? column.key : undefined

/** `data` read once: the series a chart draws, and the rows a reader is shown. */
export interface DataRead {
  /**
   * Every row, each read from `data` when it is asked for.
   */
  rows: Row[]
  /**
   * One per column with numbers in it.
   */
  series: Series[]
}

/**
 * Reads `data` as series and as rows, as `readTable` reads a table.
 *
 * Each reading is held once, as a point of its series. A row is built from
 * `data` when it is asked for, and a number's words are written in `locale`
 * then: writing every number up front was the most expensive step of a first
 * render, 21 of 73 milliseconds at 100,000 readings (December 18, 2026).
 */
export const readData = (data: ChartData, locale = ''): DataRead => {
  let count = 0
  for (const row of data.rows) {
    count = Math.max(count, row.length - 1)
  }
  const names: string[] = []
  const all: Series[] = []
  for (let column = 0; column < count; column += 1) {
    const heading = columnHeading(data.columns[column + 1])
    names.push(heading ?? '')
    const points: SeriesPoint[] = []
    for (let at = 0; at < data.rows.length; at += 1) {
      const row = data.rows[at] as ChartData['rows'][number]
      const value = numberIn(row[column + 1] as ChartDatum)
      if (value !== undefined) {
        points.push({ at, label: String(row[0] ?? ''), value })
      }
    }
    const key = keyOf(data.columns[column + 1])
    all.push({ name: heading ?? data.caption ?? '', points, ...(key ? { key } : {}) })
  }
  const cells = (at: number): RowCell[] =>
    (data.rows[at] as ChartData['rows'][number]).slice(1).map(
      (datum, column): RowCell => ({
        name: columnHeading(data.columns[column + 1]) ?? '',
        ...cellOf(datum, locale),
      }),
    )
  return {
    rows: lazyRows(
      data.rows.length,
      (at) => ({ label: String(data.rows[at]?.[0] ?? '') }),
      cells,
      { names, numeric: all.map((one) => one.points.length > 0) },
      {
        labels: () => data.rows.map((row) => String(row[0] ?? '')),
        values: (column) => slotValues(all[column]?.points, data.rows.length),
      },
    ),
    series: all.filter((one) => one.points.length > 0),
  }
}

/**
 * Reads `data` as series, one per column after the first, as `readSeries`
 * reads a table: a column with no numbers in it is not a series, and a blank
 * keeps its row's place.
 */
export const seriesFromData = (data: ChartData): Series[] => readData(data).series

/**
 * Reads `data` as rows, as `readRows` reads a table: every cell with its
 * words and its number, including the columns nothing plots.
 */
export const rowsFromData = (data: ChartData, locale = ''): Row[] => readData(data, locale).rows
