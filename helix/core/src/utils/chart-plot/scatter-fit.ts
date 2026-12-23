/*
 * How a Scatter Chart's measures move together, as arithmetic with no element
 * in it: the correlation its summary gives and the line its `trend` draws.
 *
 * Pure and in core, which a phone's chart reads as the web's does, because a
 * fit is a fact about pairs of numbers, and a spec can hold it without a page.
 */

/** The mean of some numbers. */
const mean = (values: ArrayLike<number>): number => {
  let sum = 0
  for (let at = 0; at < values.length; at += 1) {
    sum += values[at] as number
  }
  return sum / values.length
}

/** Pearson's r, or nothing where there are too few points or no spread to have one. */
export const correlation = (
  acrossValues: ArrayLike<number>,
  upValues: ArrayLike<number>,
): number | undefined => {
  if (acrossValues.length < 3) {
    return undefined
  }
  const across = mean(acrossValues)
  const up = mean(upValues)
  let both = 0
  let xs = 0
  let ys = 0
  for (let at = 0; at < acrossValues.length; at += 1) {
    const x = acrossValues[at] as number
    const y = upValues[at] as number
    both += (x - across) * (y - up)
    xs += (x - across) ** 2
    ys += (y - up) ** 2
  }
  return xs === 0 || ys === 0 ? undefined : both / Math.sqrt(xs * ys)
}

/** A straight line, as the measure up at any measure across. */
export interface Fit {
  /** The measure up where the measure across is zero. */
  intercept: number
  /** How far up the line goes for each step across. */
  slope: number
}

/**
 * The straight line nearest the points, by least squares, or nothing where
 * there are fewer than two points or they share one measure across, which no
 * line up the page can be fitted to.
 */
export const leastSquares = (
  acrossValues: ArrayLike<number>,
  upValues: ArrayLike<number>,
): Fit | undefined => {
  if (acrossValues.length < 2) {
    return undefined
  }
  const across = mean(acrossValues)
  const up = mean(upValues)
  let both = 0
  let xs = 0
  for (let at = 0; at < acrossValues.length; at += 1) {
    const x = acrossValues[at] as number
    const y = upValues[at] as number
    both += (x - across) * (y - up)
    xs += (x - across) ** 2
  }
  if (xs === 0) {
    return undefined
  }
  const slope = both / xs
  return { intercept: up - slope * across, slope }
}
