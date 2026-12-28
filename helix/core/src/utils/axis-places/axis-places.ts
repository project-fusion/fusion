import type { Category } from '../category-labels/category-labels.js'
import { instantsOf } from '../category-labels/category-labels.js'

/**
 * Where each reading stands along a chart's category axis, from 0 to 100, and
 * how much of the axis answers for it.
 */
export interface AxisPlaces {
  /** The middle of a reading, which is where its point, its columns, and its name stand. */
  center: (at: number) => number
  /** Where the share of the axis that answers for a reading starts. */
  from: (at: number) => number
  /** Where that share ends. */
  to: (at: number) => number
  /** The room a reading's columns have, the same for every reading, so none covers the next. */
  slot: number
  /** The reading nearest a place along the axis. */
  nearest: (place: number) => number
}

/** Readings the same distance apart, each in the middle of its own slot. */
export const evenPlaces = (count: number): AxisPlaces => {
  const slot = 100 / Math.max(count, 1)
  return {
    center: (at) => at * slot + slot / 2,
    from: (at) => at * slot,
    nearest: (place) =>
      Math.min(Math.max(Math.floor((place / 100) * count), 0), Math.max(count - 1, 0)),
    slot,
    /* By slots rather than from the last, so a reading ends exactly where the
       next starts. */
    to: (at) => (at + 1) * slot,
  }
}

/**
 * Readings as far apart as their instants are, or nothing where a reading has
 * no instant or is no later than the one before it.
 *
 * **Half the smallest gap is left at each end**, which is the half slot an
 * even axis leaves. Readings an equal time apart then stand exactly where
 * `evenPlaces` puts them, and columns as wide as the smallest gap allows never
 * overlap and stay in the plot.
 *
 * A reading answers for the axis halfway to each of its neighbors, so the
 * pointer finds the nearest however uneven they are.
 */
export const timePlaces = (categories: readonly Category[]): AxisPlaces | undefined => {
  const count = categories.length
  if (count < 2) {
    return undefined
  }
  const instants = instantsOf(categories)
  if (!instants) {
    return undefined
  }
  let least = Number.POSITIVE_INFINITY
  for (let at = 1; at < count; at += 1) {
    const gap = (instants[at] as number) - (instants[at - 1] as number)
    if (!(gap > 0)) {
      return undefined
    }
    least = Math.min(least, gap)
  }
  const first = instants[0] as number
  const whole = (instants[count - 1] as number) - first + least
  const centers = Float64Array.from(
    instants,
    (instant) => ((instant - first + least / 2) / whole) * 100,
  )
  const slot = (least / whole) * 100
  const between = (at: number): number =>
    at <= 0 ? 0 : at >= count ? 100 : ((centers[at - 1] as number) + (centers[at] as number)) / 2
  return {
    /* Past either end the axis goes on by slots, as an even one does: a series
       a legend hid keeps the scales it had while the rows change under it. */
    center: (at) => {
      const inside = Math.min(Math.max(at, 0), count - 1)
      return (centers[inside] as number) + (at - inside) * slot
    },
    from: between,
    nearest: (place) => {
      let low = 0
      let high = count - 1
      while (low < high) {
        const middle = (low + high + 1) >> 1
        if (between(middle) <= place) {
          low = middle
        } else {
          high = middle - 1
        }
      }
      return low
    },
    slot,
    to: (at) => between(at + 1),
  }
}
