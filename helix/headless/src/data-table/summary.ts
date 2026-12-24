/**
 * What a column says about many rows at once: their sum, average, smallest,
 * largest, or how many hold a value.
 *
 * Arithmetic with no DOM in it, so the pure spec covers it directly. The table
 * decides which rows, and where the answer is drawn.
 */

import { type DataRow, sort } from '@fusion.dev/helix-core'
import type { ColumnSummaryContext } from '../table/column/column-summary.js'

const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === ''

/** A value as a number, or `undefined` where it is not one. Text that is a number counts, as a database's decimal arrives. */
const numberOf = (value: unknown): number | undefined => {
  const read =
    typeof value === 'number' || typeof value === 'bigint'
      ? Number(value)
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN
  return Number.isFinite(read) ? read : undefined
}

/** How many digits a number shows after its point. */
const decimalsOf = (value: number): number => {
  const [digits = '', exponent = '0'] = String(value).split('e')
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent))
}

const rounded = (value: number, decimals: number): number =>
  Number(value.toFixed(Math.min(decimals, 20)))

/**
 * The sums of one column over one set of rows, each worked out once, when it is
 * read.
 *
 * `read` gives a row's value: the one the column sorts by, so a cell that shows
 * "2.4 MB" adds up its bytes.
 */
export class Summary implements ColumnSummaryContext {
  constructor(
    readonly rows: readonly DataRow[],
    readonly group: string | undefined,
    private readonly read: (row: DataRow) => unknown,
  ) {}

  private held: unknown[] | undefined

  private heldNumbers: number[] | undefined

  private get values(): unknown[] {
    this.held ??= this.rows.map(this.read).filter((value) => !isEmpty(value))
    return this.held
  }

  private get numbers(): number[] {
    this.heldNumbers ??= this.values.flatMap((value) => numberOf(value) ?? [])
    return this.heldNumbers
  }

  /** The most digits any of the numbers shows after its point. */
  private get decimals(): number {
    return this.numbers.reduce((most, value) => Math.max(most, decimalsOf(value)), 0)
  }

  get count(): number {
    return this.values.length
  }

  /** Rounded to the digits its numbers show, so 0.1 and 0.2 are 0.3. */
  get sum(): number | undefined {
    return this.numbers.length > 0
      ? rounded(
          this.numbers.reduce((sum, value) => sum + value, 0),
          this.decimals,
        )
      : undefined
  }

  /** Rounded to two digits after the point, or to as many as its numbers show. */
  get average(): number | undefined {
    const { length } = this.numbers
    return length > 0
      ? rounded(
          this.numbers.reduce((sum, value) => sum + value, 0) / length,
          Math.max(2, this.decimals),
        )
      : undefined
  }

  get max(): unknown {
    return this.end('desc')
  }

  get min(): unknown {
    return this.end('asc')
  }

  /** The value a sort would put first, by the rule the table sorts by. */
  private end(direction: 'asc' | 'desc'): unknown {
    const { numbers, values } = this
    if (numbers.length > 0 && numbers.length === values.length) {
      return numbers.reduce((end, value) =>
        direction === 'asc' ? Math.min(end, value) : Math.max(end, value),
      )
    }
    const rows = values.map((value) => ({ value }))
    const axes = [{ field: 'value', order: (row: DataRow) => row.value }]
    return sort(rows, { direction, field: 'value' }, axes)[0]?.value
  }
}

/** Whether an answer is something to draw: a zero is, and nothing at all is not. */
export const isDrawn = (value: unknown): boolean => !isEmpty(value)
