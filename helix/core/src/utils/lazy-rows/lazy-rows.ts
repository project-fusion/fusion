import type { Row, RowCell } from '../read-series/read-series.js'

/** What every row of a list has in common, known without reading a row. */
export interface RowShape {
  /**
   * The heading of each place in a row, which is a cell's name there, or `''`
   * where no heading names the place. Its length is the widest row's.
   */
  names: readonly string[]
  /**
   * Whether any row holds a number at each place.
   */
  numeric: readonly boolean[]
}

/** Where a list's labels and numbers come from without building a row. */
export interface RowSource {
  /**
   * Every row's label, in order.
   */
  labels(): string[]
  /**
   * The number in each row at this place, or nothing where a row has none.
   */
  values(column: number): (number | undefined)[]
}

/** The shape of each list `lazyRows` built, which the list itself cannot carry. */
const SHAPES = new WeakMap<readonly Row[], RowShape>()

/** Where each list `lazyRows` built reads its labels and numbers from. */
const SOURCES = new WeakMap<readonly Row[], RowSource>()

/** Whether a property key names a place in the list. */
const placeOf = (key: string | symbol, count: number): number | undefined => {
  if (typeof key !== 'string') {
    return undefined
  }
  const at = Number(key)
  return Number.isInteger(at) && at >= 0 && at < count && String(at) === key ? at : undefined
}

/** A row's heading: its label, and the instant its `<time>` carries. */
export interface RowHeading {
  /**
   * The row's own label.
   */
  label: string
  /**
   * The machine-readable instant, where the heading carries one.
   */
  when?: string
}

/**
 * A list of `count` rows, each built when it is asked for: its heading from
 * `heading`, and its cells from `cells` once they are read.
 *
 * **A chart holds its readings once, in its series.** Built ahead, a row is a
 * second copy of every reading, with its text written out, and at 100,000
 * rows of three series that copy was more than half of what a chart held:
 * 49.8 MB in all, measured in Chromium on December 18, 2026. A chart reads the
 * cells of a few rows at a time (the tooltip's, the readout's, and a page of
 * the table drawn from `data`), and the labels of every row, so a row costs
 * its label until its cells are read.
 *
 * The list is an array to everything that reads one, so `rows[i]`, `length`,
 * `for…of`, `find` and `slice` all work. A walk over every row builds a row
 * for each, so a chart asks `rowLabels`, `rowValues` and `rowShape` for what
 * a walk would read.
 */
export const lazyRows = (
  count: number,
  heading: (at: number) => RowHeading,
  cells: (at: number) => RowCell[],
  shape: RowShape,
  source?: RowSource,
): Row[] => {
  const rowAt = (at: number): Row => {
    let read: RowCell[] | undefined
    return {
      ...heading(at),
      get cells(): RowCell[] {
        read ??= cells(at)
        return read
      },
    }
  }
  const target: Row[] = []
  target.length = count
  const rows = new Proxy(target, {
    defineProperty: () => false,
    deleteProperty: () => false,
    get(list, key, receiver) {
      const at = placeOf(key, count)
      return at === undefined ? Reflect.get(list, key, receiver) : rowAt(at)
    },
    getOwnPropertyDescriptor(list, key) {
      const at = placeOf(key, count)
      return at === undefined
        ? Reflect.getOwnPropertyDescriptor(list, key)
        : { configurable: true, enumerable: true, value: rowAt(at), writable: false }
    },
    has(list, key) {
      return placeOf(key, count) !== undefined || Reflect.has(list, key)
    },
    ownKeys(list) {
      return [...Array.from({ length: count }, (_, at) => String(at)), ...Reflect.ownKeys(list)]
    },
    set: () => false,
  })
  SHAPES.set(rows, shape)
  if (source) {
    let labels: string[] | undefined
    SOURCES.set(rows, { labels: () => (labels ??= source.labels()), values: source.values })
  }
  return rows
}

/**
 * Every row's label, in order, read without building the rows where the list
 * is one `lazyRows` built. A chart drawing 100,000 readings asks for these on
 * its first render.
 */
export const rowLabels = (rows: readonly Row[]): string[] =>
  SOURCES.get(rows)?.labels() ?? rows.map((row) => row.label)

/**
 * The number in each row at this place in a row, or nothing where a row has
 * none, read without building the rows where the list is one `lazyRows` built.
 */
export const rowValues = (rows: readonly Row[], column: number): (number | undefined)[] =>
  SOURCES.get(rows)?.values(column) ?? rows.map((row) => row.cells[column]?.value)

/** The numbers of a series laid out one slot per row, a blank left empty. */
export const slotValues = (
  points: ReadonlyArray<{ at: number; value: number }> | undefined,
  count: number,
): (number | undefined)[] => {
  const slots: (number | undefined)[] = new Array(count).fill(undefined)
  for (const point of points ?? []) {
    if (point.at >= 0 && point.at < count) {
      slots[point.at] = point.value
    }
  }
  return slots
}

/**
 * What the rows share: each place's heading, and whether any row holds a
 * number there. Known at once for a list `lazyRows` built, and read from
 * every row of any other.
 */
export const rowShape = (rows: readonly Row[]): RowShape => {
  const known = SHAPES.get(rows)
  if (known) {
    return known
  }
  const names: string[] = []
  const numeric: boolean[] = []
  for (const row of rows) {
    row.cells.forEach((cell, at) => {
      if (names[at] === undefined || names[at] === '') {
        names[at] = cell.name
      }
      numeric[at] = numeric[at] === true || cell.value !== undefined
    })
  }
  return {
    names: Array.from(names, (name) => name ?? ''),
    numeric: Array.from(numeric, (one) => one === true),
  }
}
