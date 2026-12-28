/** A line across a chart at a value a reader measures the readings against, such as a target. */
export interface ReferenceLine {
  /**
   * The measure the value is on, for a chart that measures two: `x` for the
   * one along the bottom of a Scatter Chart. Absent is `y`, and the one scale
   * of every other chart.
   */
  axis?: 'x' | 'y'
  /** What the line stands for, such as `Target`. Absent, the line is named by its value. */
  label?: string
  /** The value the line is drawn at. */
  value: number
}

/**
 * A chart's reference lines from what the page wrote: a list, or a string of
 * values each followed by its name, separated by `;`, such as
 * `500 Target; 320 Last year`.
 *
 * An entry that does not start with a number is left out.
 */
export const referenceLinesOf = (
  written: string | readonly ReferenceLine[] | undefined | null,
): ReferenceLine[] => {
  if (!written) {
    return []
  }
  if (typeof written !== 'string') {
    return written.filter((one) => Number.isFinite(one.value))
  }
  return written.split(';').flatMap((entry) => {
    const [first = '', ...rest] = entry.trim().split(/\s+/)
    const value = first === '' ? Number.NaN : Number(first)
    return Number.isFinite(value) ? [{ label: rest.join(' '), value }] : []
  })
}

/** Where a line's words stand beside it, as a share of the plot from its top. */
export interface ReferencePlace {
  /** Above the line, ending at `at`, or under it, starting there. */
  side: 'above' | 'below'
  at: number
}

/**
 * Where the words of lines across a plot stand: above each line, and under it
 * where the words of the line before, or the top of the plot, are in the way.
 * A third line close to two others has its words under theirs.
 *
 * @param ats Each line's place down the plot, from 0 to 100, in any order.
 * @param room How much of the plot a line of words takes, on the same scale.
 */
export const placeReferences = (ats: readonly number[], room: number): ReferencePlace[] => {
  const places: ReferencePlace[] = []
  let taken = 0
  for (const index of ats.map((_, at) => at).sort((a, b) => (ats[a] ?? 0) - (ats[b] ?? 0))) {
    const at = ats[index] ?? 0
    if (at - room >= taken) {
      places[index] = { at, side: 'above' }
      taken = at
    } else {
      const start = Math.max(at, taken)
      places[index] = { at: start, side: 'below' }
      taken = start + room
    }
  }
  return places
}

/** How near two upright lines are, as a share of the plot, for the second's words to go a row lower. */
const NEAR = 30

/**
 * Which row the words of upright lines stand in, from the top of the plot: a
 * row lower than the line before where that one is near.
 */
export const rowReferences = (ats: readonly number[]): number[] => {
  const rows: number[] = []
  let before = Number.NEGATIVE_INFINITY
  let row = 0
  for (const index of ats.map((_, at) => at).sort((a, b) => (ats[a] ?? 0) - (ats[b] ?? 0))) {
    const at = ats[index] ?? 0
    row = at - before < NEAR ? row + 1 : 0
    rows[index] = row
    before = at
  }
  return rows
}
