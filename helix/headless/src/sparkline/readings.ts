/*
 * What a Sparkline says and marks about its readings, as arithmetic with no
 * element in it.
 *
 * Pure and beside the family's `index.ts`, because where the readings stand
 * and how they are put into words are facts about a list of numbers, and a
 * spec can hold them without a page. Which reading is the highest is core's
 * `extremesOf`, and where an overview's readings stand is its `overviewOf`,
 * which the larger charts ask too.
 */

import type { OverviewPlaces, Point } from '@fusion.dev/helix-core'

/**
 * A reading in words, for the readout: the row's name where a table gave one,
 * the reading as it is written, and where it stands in brackets, such as
 * "Mon: 12 (3 of 7)". The same order every chart's readout uses.
 */
export const readingWords = (label: string, text: string, position: string): string => {
  const named = label === '' ? text : text === '' ? label : `${label}: ${text}`
  return position === '' ? named : `${named} (${position})`
}

/**
 * The readings in their places: `count` slots, each holding the value read at
 * that place, or nothing where the place is blank. A point outside the places
 * is left out.
 */
export const slotsOf = (
  points: readonly { at: number; value: number }[],
  count: number,
): (number | undefined)[] => {
  const slots: (number | undefined)[] = Array.from({ length: count }, () => undefined)
  for (const point of points) {
    if (point.at >= 0 && point.at < count) {
      slots[point.at] = point.value
    }
  }
  return slots
}

/** One unbroken stretch of the line: its drawn path and the points it runs through. */
export interface Run {
  /** The path the line draws through the points. */
  path: string
  /** The points, in drawing coordinates. */
  run: readonly Point[]
}

/**
 * Each run of the line closed down to `floor`, the path the wash fills: the
 * run's own path, then down from its last point, across and back up to its
 * first. Empty where there are no runs.
 */
export const areaPath = (runs: readonly Run[], floor: number): string =>
  runs
    .map((one) => {
      const first = one.run[0] as Point
      const last = one.run.at(-1) as Point
      return `${one.path}L${last[0]},${floor}L${first[0]},${floor}Z`
    })
    .join('')

/** The readings an overview names, each as the readout writes it. */
export interface Overview {
  /** The first reading. */
  first: string
  /** The highest reading. */
  high: string
  /** The last reading. */
  last: string
  /** The lowest reading. */
  low: string
}

/**
 * What the readings come to, as `say` puts it: the first and the last
 * reading, and the highest and the lowest, each written by `write`. Empty
 * where there is no overview, which fewer than two readings do not make.
 */
export const overviewWords = (
  say: (overview: Overview) => string,
  places: OverviewPlaces | undefined,
  write: (at: number) => string,
): string =>
  places
    ? say({
        first: write(places.first),
        high: write(places.high),
        last: write(places.last),
        low: write(places.low),
      })
    : ''
