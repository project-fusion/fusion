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
 * An entry that does not start with a number, such as `1,000 Target`, is left
 * out, and `auditReferences` says so in development.
 */
export const referenceLinesOf = (
  written: string | readonly ReferenceLine[] | undefined | null,
): ReferenceLine[] => {
  if (!written) {
    return []
  }
  if (Array.isArray(written)) {
    return written.filter((one) => Number.isFinite(one?.value))
  }
  /* A number too, which a page that is not typed can pass. */
  return String(written)
    .split(';')
    .flatMap((entry) => {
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
 * A third line close to two others has its words under theirs. Where that
 * would run past the bottom of the plot, the words of the lines down there are
 * stacked above the first of them, in the lines' order.
 *
 * @param ats Each line's place down the plot, from 0 to 100, in any order.
 * @param room How much of the plot a line of words takes, on the same scale.
 */
export const placeReferences = (ats: readonly number[], room: number): ReferencePlace[] => {
  const places: ReferencePlace[] = []
  const order = ats.map((_, at) => at).sort((a, b) => (ats[a] ?? 0) - (ats[b] ?? 0))
  /** Where the words of each line end, in order down the plot. */
  const ends: number[] = []
  let taken = 0
  for (const index of order) {
    const at = ats[index] ?? 0
    if (at - room >= taken) {
      places[index] = { at, side: 'above' }
      taken = at
    } else {
      const start = Math.max(at, taken)
      places[index] = { at: start, side: 'below' }
      taken = start + room
    }
    ends.push(taken)
  }
  if (taken > 100) {
    for (let from = order.length - 2; from >= 0; from -= 1) {
      const base = ats[order[from] as number] ?? 0
      const lines = order.length - from
      if (base - lines * room >= (ends[from - 1] ?? 0)) {
        for (let at = from; at < order.length; at += 1) {
          places[order[at] as number] = {
            at: base - (order.length - 1 - at) * room,
            side: 'above',
          }
        }
        break
      }
    }
  }
  return places
}

/** How near two upright lines are, as a share of the plot, for the second's words to go a row lower. */
const NEAR = 30

/**
 * Which row the words of upright lines stand in, from the top of the plot: the
 * first row with no other line near. Words stand on the
 * side of their line with more room, so two lines either side of the middle
 * have theirs in the same gap, which has to hold both.
 */
export const rowReferences = (ats: readonly number[]): number[] => {
  const rows: number[] = []
  /** The last line whose words stand in each row. */
  const last: number[] = []
  for (const index of ats.map((_, at) => at).sort((a, b) => (ats[a] ?? 0) - (ats[b] ?? 0))) {
    const at = ats[index] ?? 0
    const free = last.findIndex((one) => at - one >= (one <= 50 && at > 50 ? NEAR * 2 : NEAR))
    const row = free < 0 ? last.length : free
    rows[index] = row
    last[row] = at
  }
  return rows
}
