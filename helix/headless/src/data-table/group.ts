/**
 * Rows split into groups for a grouped table: each group led by a band, the
 * groups in a set order, and the rows inside each in the order they came.
 *
 * Pure and beside the family's `index.ts`, because which rows fall in which
 * group, and in what order, is a fact about the data, and a spec can hold it
 * without a page.
 *
 * **Grouped after the sort.** The rows arrive filtered and sorted, and each
 * group keeps them in that order, so a sort orders the rows within each group
 * and leaves the groups where they are.
 *
 * **Beside the tree, and apart from it.** A tree's parent is a row of the data,
 * with cells, a key and a selection of its own. A group is a value the rows
 * share, and its band holds no data: it is never selected, edited or moved.
 */

import { type DataRow, valueAt } from '@fusion.dev/helix-core'

/** A group a table names and places: its key, and the words its band shows. */
export interface DataTableGroup {
  /** The value the group's rows hold, as text. */
  key: string
  /** The name its band shows. The key where it is left out. */
  label?: string | undefined
}

/** One group of the rows, as its band describes it. */
export interface Band {
  /** How many rows the group holds. */
  count: number
  /** The value its rows hold, as text. */
  key: string
  /** The name the band shows. */
  label: string
  /** Where its first row sits in the grouped rows, from 0. */
  start: number
}

/** The rows in their groups, laid out flat, and the band of each group. */
export interface Grouped {
  /** Each group with at least one row, in the order shown. */
  bands: Band[]
  /** Every row, group after group. */
  rows: DataRow[]
}

/** What a row is grouped by: a field, or a function of the row. */
export type GroupBy = string | ((row: DataRow) => unknown)

/** The group a row falls in, as text: empty where the value is missing. */
export const groupKeyOf = (row: DataRow, by: GroupBy): string => {
  const value = typeof by === 'function' ? by(row) : valueAt(row, by)
  if (value === undefined || value === null) {
    return ''
  }
  return value instanceof Date ? value.toISOString() : String(value)
}

/**
 * The rows split into their groups.
 *
 * The groups `groups` lists come first, in its order, and every other group
 * follows in the order its first row arrived in `arrival`, the rows before any
 * filter or sort, so a sort leaves the groups where they are. A group with no
 * rows has no band, listed or not, so a filter that empties a group hides it.
 * `unnamed` names the group of rows with no value, where `groups` does not.
 */
export const groupRows = (
  rows: readonly DataRow[],
  by: GroupBy,
  {
    arrival = rows,
    groups = [],
    unnamed,
  }: { arrival?: readonly DataRow[]; groups?: readonly DataTableGroup[]; unnamed: string },
): Grouped => {
  const held = new Map<string, DataRow[]>()
  for (const row of rows) {
    const key = groupKeyOf(row, by)
    const group = held.get(key)
    if (group) {
      group.push(row)
    } else {
      held.set(key, [row])
    }
  }
  const named = new Map<string, DataTableGroup>()
  for (const group of groups) {
    if (!named.has(group.key)) {
      named.set(group.key, group)
    }
  }
  const first = new Set<string>()
  for (const row of arrival) {
    first.add(groupKeyOf(row, by))
  }
  /* A row only `rows` holds, such as one a page set apart from `arrival`,
     still has a group. */
  for (const key of held.keys()) {
    first.add(key)
  }
  const order = [
    ...[...named.keys()].filter((key) => held.has(key)),
    ...[...first].filter((key) => held.has(key) && !named.has(key)),
  ]
  const bands: Band[] = []
  const flat: DataRow[] = []
  for (const key of order) {
    const members = held.get(key) ?? []
    const label = named.get(key)?.label
    bands.push({
      count: members.length,
      key,
      label: label !== undefined && label !== '' ? label : key === '' ? unnamed : key,
      start: flat.length,
    })
    /* One at a time: a long group is more arguments than a call can take. */
    for (const row of members) {
      flat.push(row)
    }
  }
  return { bands, rows: flat }
}

/** The band of the group the row at `index` of the grouped rows falls in. */
export const bandAt = (bands: readonly Band[], index: number): Band | undefined => {
  let low = 0
  let high = bands.length - 1
  let found: Band | undefined
  while (low <= high) {
    const middle = (low + high) >> 1
    const band = bands[middle] as Band
    if (band.start <= index) {
      found = band
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return found && index < found.start + found.count ? found : undefined
}

/** How many bands lead the row at `index` or a row before it: the bands above it. */
export const bandsThrough = (bands: readonly Band[], index: number): number => {
  const band = bandAt(bands, index)
  return band ? bands.indexOf(band) + 1 : index < 0 ? 0 : bands.length
}
