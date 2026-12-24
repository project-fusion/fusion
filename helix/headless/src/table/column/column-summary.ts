/** The sums a column can name: `sum`, `average`, `min`, `max`, or `count`. */
export type ColumnSummaryName = 'average' | 'count' | 'max' | 'min' | 'sum'

/** What a column's `summary` function is given. Each sum is worked out when it is read. */
export interface ColumnSummaryContext {
  /** The mean of the values that are numbers, or `undefined` where none is. */
  readonly average: number | undefined
  /** How many of the rows hold a value. */
  readonly count: number
  /** The key of the group, or `undefined` for the table's own summary row. */
  readonly group: string | undefined
  /** The largest value, in the order the column sorts by. */
  readonly max: unknown
  /** The smallest value, in the order the column sorts by. */
  readonly min: unknown
  /** The rows: a group's, or every row that passes the filter, on every page. */
  readonly rows: readonly Readonly<Record<string, unknown>>[]
  /** The values that are numbers added up, or `undefined` where none is. */
  readonly sum: number | undefined
}

/** Works out what a column says about its rows: anything a Lit template can render. */
export type ColumnSummaryReader = (context: ColumnSummaryContext) => unknown
