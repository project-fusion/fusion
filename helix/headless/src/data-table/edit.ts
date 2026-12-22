/**
 * Editing a Data Table's cells: reading what a reader typed as the column's
 * type, checking it against the column's rules, and writing it into a row.
 *
 * No DOM in it, so the pure spec covers it directly. The table owns the keys,
 * the events and the drawing.
 */

import { type DataRow, valueAt } from '@fusion.dev/helix-core'
import type { ColumnType } from '../table/column-type.js'
import { sameData } from './changes.js'

/** The rules a column sets on what its cells may hold. */
export interface EditRules {
  /** The largest value: a number, or a date as `YYYY-MM-DD`. */
  max?: string | undefined
  /** The smallest value. */
  min?: string | undefined
  /** A pattern a text value matches whole, as in an input's `pattern`. */
  pattern?: string | undefined
  /** Whether a cell may be left empty. */
  required?: boolean | undefined
}

/** Which rule a value broke, with what the words need. */
export type EditProblem =
  | { kind: 'max'; max: string }
  | { kind: 'min'; min: string }
  | { kind: 'number' }
  | { kind: 'pattern' }
  | { kind: 'required' }

const blank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '')

/**
 * Reads what a reader typed as the column's type: a number for a number
 * column, `true` or `false` for a boolean, and text, a date as text, otherwise.
 * An empty number is `null`. Text that is not a number stays text, so the
 * check can say so.
 */
export const readEdit = (value: unknown, type: ColumnType): unknown => {
  if (type === 'number') {
    if (typeof value === 'number') {
      return value
    }
    if (blank(value)) {
      return null
    }
    const number = Number(String(value).replaceAll(',', ''))
    return Number.isNaN(number) ? String(value) : number
  }
  if (type === 'boolean') {
    return value === true || value === 'true'
  }
  return value === undefined || value === null ? '' : value
}

/** The first rule a value breaks, or nothing where it keeps them all. */
export const checkEdit = (
  value: unknown,
  type: ColumnType,
  rules: EditRules,
): EditProblem | undefined => {
  if (blank(value)) {
    return rules.required ? { kind: 'required' } : undefined
  }
  if (type === 'number') {
    if (typeof value !== 'number') {
      return { kind: 'number' }
    }
    if (rules.min !== undefined && rules.min !== '' && value < Number(rules.min)) {
      return { kind: 'min', min: rules.min }
    }
    if (rules.max !== undefined && rules.max !== '' && value > Number(rules.max)) {
      return { kind: 'max', max: rules.max }
    }
    return undefined
  }
  if (type === 'date') {
    const text = String(value)
    if (rules.min && text < rules.min) {
      return { kind: 'min', min: rules.min }
    }
    if (rules.max && text > rules.max) {
      return { kind: 'max', max: rules.max }
    }
    return undefined
  }
  if (rules.pattern && !new RegExp(`^(?:${rules.pattern})$`, 'v').test(String(value))) {
    return { kind: 'pattern' }
  }
  return undefined
}

/**
 * A copy of a row with one field set. A dot path sets a nested value, copying
 * each object on the way, so the row a page handed over is never changed.
 */
export const withValue = (
  row: Readonly<Record<string, unknown>>,
  field: string,
  value: unknown,
): Record<string, unknown> => {
  const [head, ...rest] = field.split('.')
  const key = head as string
  if (rest.length === 0) {
    return { ...row, [key]: value }
  }
  const inner = row[key]
  return {
    ...row,
    [key]: withValue(
      inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : {},
      rest.join('.'),
      value,
    ),
  }
}

/** Whether a value read from a field is what the cell held already, an empty field counting as no value. */
export const sameValue = (value: unknown, held: unknown): boolean =>
  value === held || (value === '' && (held === undefined || held === null))

/** What `rowFollower` reads. */
export interface FollowOptions {
  /** The `rows` the edited rows were last found in. */
  before: readonly DataRow[]
  /** The `rows` set since. */
  now: readonly DataRow[]
  /** The field that identifies a row, or nothing. */
  rowKey: string
  /** Rows whose key another row held too, added to here and never followed by key again. */
  shared: WeakSet<DataRow>
}

/**
 * Finds the row of `now` that an edited row of `before` has become, or nothing
 * where no row certainly is it.
 *
 * **Certain or nothing, because an edit written to another row is worse than
 * one that is dropped.** The same object is the row. Otherwise the row with the
 * same key is, where one row held that key before and one holds it now. A row
 * with no key, or with a key others share, is the one row whose data is the
 * same. Its place is never used: a row added above it would take its edit.
 */
export const rowFollower = ({
  before,
  now,
  rowKey,
  shared,
}: FollowOptions): ((row: DataRow) => DataRow | undefined) => {
  const keyOf = (row: DataRow): string | undefined => {
    const value = rowKey ? valueAt(row, rowKey) : undefined
    return value === undefined || value === null ? undefined : String(value)
  }
  const old = new Set(before)
  const held = new Set(now)
  const counts = new Map<string, number>()
  for (const row of old) {
    const key = keyOf(row)
    if (key !== undefined) {
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  /* An object that was in `rows` already is its own row and no other's. */
  const fresh = [...held].filter((row) => !old.has(row))
  const byKey = new Map<string, DataRow[]>()
  for (const row of now) {
    const key = keyOf(row)
    if (key !== undefined) {
      byKey.set(key, [...(byKey.get(key) ?? []), row])
    }
  }
  return (row) => {
    if (held.has(row)) {
      return row
    }
    const key = keyOf(row)
    if (key !== undefined) {
      if ((counts.get(key) ?? 0) > 1) {
        shared.add(row)
      }
      const found = byKey.get(key) ?? []
      if (!shared.has(row) && found.length < 2) {
        return found[0]
      }
    }
    const same = fresh.filter((one) => sameData(row, one))
    return same.length === 1 ? same[0] : undefined
  }
}
