/**
 * What a Scatter Chart draws of its readings, as arithmetic with no element in
 * it: the web's element and a phone's both draw what this returns.
 *
 * **One point a row and series**, placed by two measures: the table's first
 * numeric column across and each other one up, with a third, `size-by`, as
 * each point's area. **A series' points are paths**, each point a stroke of no
 * length that a round cap draws as a dot, in a few layers so points that
 * overlap keep their rings, so 100,000 rows are a few dozen paths.
 */

import { rowValues } from '../lazy-rows/lazy-rows.js'
import type { Row } from '../read-series/read-series.js'
import { linear, type Scale } from '../scale/scale.js'
import { ticks } from '../scale/ticks.js'
import { PLOT_HEIGHT, PLOT_WIDTH } from './plot-box.js'
import { type Fit, leastSquares } from './scatter-fit.js'
import { layersOf } from './scatter-layers.js'
import { bubbleWeights, type Measures } from './scatter-measures.js'

/** How many layers a series' points are drawn in at most. See `layersOf`. */
export const SCATTER_LAYERS = 4

/**
 * How many steps a point's size under `size-by` is drawn in: its weight to the
 * nearest thirty-second, a pixel of diameter between the point and the bubble.
 * A path draws its points at one size, so a series takes a path a size.
 */
const WEIGHTS = 32

/** Two decimals, as a point's path is written, which is more than a 100 unit view box can show. */
const round = (value: number): number => Math.round(value * 100) / 100

/** One row drawn as a point: which row, which series, and where, in percent of the plot. */
export interface ScatterPoint {
  depth: number
  row: number
  /**
   * How large the point is drawn under `size-by`, from 0 to 1: the square root
   * of its share of the largest size, so its area follows the measure.
   */
  weight?: number | undefined
  x: number
  y: number
}

/**
 * One series' readings, a point at each place across all three lists.
 *
 * **Lists of numbers and never an object a point.** Three series of 100,000
 * rows are 300,000 points, which took 25 megabytes as objects and a pointer's
 * walk over them 7 milliseconds a move (December 22, 2026).
 */
export interface ScatterSeries {
  /** The measure across, at each point. */
  across: Float64Array
  /** The row each point is drawn from, lowest first. */
  rows: Uint32Array
  /** The measure up, at each point. */
  up: Float64Array
}

/** The table as the chart reads it: points, both ranges and what each axis is called. */
export interface ScatterField {
  /** How many points are drawn, over the series shown. */
  count: number
  /** Each series' points, those of a series a legend hid included. */
  series: ScatterSeries[]
  /** Whether each series is shown. */
  shown: readonly boolean[]
  /** How large each row's point is under `size-by`, or `undefined` without it. */
  weights: readonly (number | undefined)[] | undefined
  x: [number, number]
  xName: string
  y: [number, number]
  yNames: string[]
}

/**
 * A range widened to the round numbers either side of it, so the first and
 * last tick are the edges of the plot. Rounded to twelve places, because a step
 * of 0.1 multiplied back out is 0.30000000000000004.
 */
export const scatterNice = ([low, high]: [number, number]): [number, number] => {
  if (low === high) {
    return [low - 1, high + 1]
  }
  const levels = ticks([low, high])
  const step = levels.length > 1 ? (levels[1] as number) - (levels[0] as number) : high - low
  const twelve = (value: number): number => Number(value.toPrecision(12))
  return [twelve(Math.floor(low / step) * step), twelve(Math.ceil(high / step) * step)]
}

/** The scales of a field: across from its left edge, and up from its foot. */
export const scatterScales = (field: ScatterField): { along: Scale; up: Scale } => ({
  along: linear(field.x, [0, PLOT_WIDTH]),
  up: linear(field.y, [PLOT_HEIGHT, 0]),
})

/**
 * The rows as points, in one walk for each series: its points and the rows
 * they came from, over the ranges of the series `shown` keeps. A series a
 * legend hid draws no points and stretches no scale, and keeps its depth, so
 * the others keep their colors. The numbers are read a column at a time, so
 * rows `lazyRows` built stay unbuilt.
 */
export const scatterField = (
  rows: readonly Row[],
  measures: Measures,
  shown: readonly boolean[],
  name: (column: number | undefined) => string,
): ScatterField => {
  const { across, size, ups } = measures
  let [left, right, low, high] = [
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]
  const acrossValues = across === undefined ? [] : rowValues(rows, across)
  let count = 0
  const series = ups.map((column, depth): ScatterSeries => {
    const values = rowValues(rows, column)
    const found = {
      across: new Float64Array(acrossValues.length),
      rows: new Uint32Array(acrossValues.length),
      up: new Float64Array(acrossValues.length),
    }
    let place = 0
    for (let row = 0; row < acrossValues.length; row += 1) {
      const acrossValue = acrossValues[row]
      const upValue = values[row]
      if (acrossValue === undefined || upValue === undefined) {
        continue
      }
      found.across[place] = acrossValue
      found.rows[place] = row
      found.up[place] = upValue
      place += 1
      if (shown[depth]) {
        left = Math.min(left, acrossValue)
        right = Math.max(right, acrossValue)
        low = Math.min(low, upValue)
        high = Math.max(high, upValue)
      }
    }
    count += shown[depth] ? place : 0
    return place === found.rows.length
      ? found
      : {
          across: found.across.slice(0, place),
          rows: found.rows.slice(0, place),
          up: found.up.slice(0, place),
        }
  })
  const any = left <= right
  /* By area, so a point twice the measure is twice the ink, to the nearest of `WEIGHTS` steps. */
  const weights =
    size === undefined
      ? undefined
      : bubbleWeights(rowValues(rows, size)).map((one) =>
          one === undefined ? undefined : Math.round(one * WEIGHTS) / WEIGHTS,
        )
  return {
    count,
    series,
    shown,
    weights,
    x: scatterNice(any ? [left, right] : [0, 0]),
    xName: name(across),
    y: scatterNice(any ? [low, high] : [0, 0]),
    yNames: ups.map((column) => name(column)),
  }
}

/** The point a series holds at a place, where the field's scales draw it. */
const pointOf = (field: ScatterField, depth: number, place: number): ScatterPoint => {
  const series = field.series[depth] as ScatterSeries
  const row = series.rows[place] as number
  const { along, up } = scatterScales(field)
  return {
    depth,
    row,
    weight: field.weights?.[row],
    x: along(series.across[place] as number),
    y: up(series.up[place] as number),
  }
}

/** Where a row stands in a series' rows, which are in order, or -1. */
const placeOf = (rows: Uint32Array, row: number): number => {
  let low = 0
  let high = rows.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const found = rows[middle] as number
    if (found === row) {
      return middle
    }
    if (found < row) {
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return -1
}

/** The points drawn in the row at `row`, in the order of their series. */
export const scatterPointsIn = (field: ScatterField, row: number): ScatterPoint[] =>
  field.series.flatMap((series, depth) => {
    const place = field.shown[depth] ? placeOf(series.rows, row) : -1
    return place < 0 ? [] : [pointOf(field, depth, place)]
  })

/** One path of a series' layer: the dots of one size, and that size's weight. */
export interface ScatterPath {
  readonly d: string
  readonly weight: number | undefined
}

/** One layer of a series' points, in its palette place. */
export interface ScatterLayer {
  readonly depth: number
  /** Whether a legend hid the series, whose points stay where they were last drawn, hidden. */
  readonly hidden?: boolean
  /** The layer's place among its series' layers, which keys it with `depth`. */
  readonly layer: number
  readonly paths: readonly ScatterPath[]
}

/**
 * Each series' points as layers of paths, a path a size: placed in the plot's
 * `box` in pixels, a point in the layer that leaves its ring whole, at most
 * `SCATTER_LAYERS`, where `ringOf` gives the ring of a point of each weight.
 * Before the rings are measured, every point is in one layer.
 *
 * Given `kept`, each series shown writes the field it was drawn from there,
 * and a series a legend hid is drawn from the field it was last shown in, `hidden`, so
 * the web's chart can fade them out where they stood. The series then come
 * in the order of their columns, so none takes another's place.
 */
export const scatterLayers = (
  field: ScatterField,
  box: { readonly height: number; readonly width: number },
  ratio: number,
  ringOf: ((weight: number | undefined) => number) | undefined,
  kept?: Map<number, ScatterField>,
): ScatterLayer[] => {
  type Drawn = [number, ScatterField, boolean]
  const drawn = field.series.flatMap((series, depth): Drawn[] => {
    if (field.shown[depth] && series.rows.length > 0) {
      kept?.set(depth, field)
      return [[depth, field, false]]
    }
    const held = kept?.get(depth)
    return held ? [[depth, held, true]] : []
  })
  return drawn.flatMap(([depth, from, hidden]) => {
    const { across, rows, up } = from.series[depth] as ScatterSeries
    const scales = scatterScales(from)
    const weightAt = (at: number): number | undefined => from.weights?.[rows[at] as number]
    const placed = Array.from(across, (one, at) => ({
      width: ringOf === undefined ? 0 : ringOf(weightAt(at)),
      x: (scales.along(one) / PLOT_WIDTH) * box.width,
      y: (scales.up(up[at] as number) / PLOT_HEIGHT) * box.height,
    }))
    return layersOf(placed, ringOf === undefined ? 1 : SCATTER_LAYERS, ratio).map((layer, deep) => {
      const sized = new Map<number | undefined, string[]>()
      for (const at of layer) {
        const weight = weightAt(at)
        const held = sized.get(weight)
        const dot = `M${round(scales.along(across[at] as number))},${round(scales.up(up[at] as number))}h0`
        if (held) {
          held.push(dot)
        } else {
          sized.set(weight, [dot])
        }
      }
      return {
        depth,
        ...(hidden ? { hidden: true } : {}),
        layer: deep,
        paths: [...sized].map(([weight, dots]) => ({ d: dots.join(''), weight })),
      }
    })
  })
}

/** Each series' line of best fit across the plot, from the left edge to the right, where it has one. */
export const scatterTrends = (
  field: ScatterField,
  shows: (name: string) => boolean,
  fitOf: (series: ScatterSeries) => Fit | undefined = (series) =>
    leastSquares(series.across, series.up),
  { along, up } = scatterScales(field),
): { depth: number; x1: number; x2: number; y1: number; y2: number }[] => {
  const [start, end] = field.x
  return field.yNames.flatMap((name, depth) => {
    const fit = shows(name) ? fitOf(field.series[depth] as ScatterSeries) : undefined
    return fit === undefined
      ? []
      : [
          {
            depth,
            x1: along(start),
            x2: along(end),
            y1: up(fit.intercept + fit.slope * start),
            y2: up(fit.intercept + fit.slope * end),
          },
        ]
  })
}

/** The rows in the order the keys walk them: left to right across the plot, a row with nothing across last. */
export const scatterOrder = (rows: readonly Row[], across: number | undefined): number[] => {
  const values = across === undefined ? [] : rowValues(rows, across)
  const x = (at: number): number => values[at] ?? Number.POSITIVE_INFINITY
  return Array.from({ length: rows.length }, (_, at) => at).sort(
    (one, two) => x(one) - x(two) || one - two,
  )
}

/**
 * The point nearest a point of the plot `box`, in pixels from its top left,
 * within `reach` pixels, or `undefined` for none.
 *
 * **A walk over every point drawn, which a move can afford**: 0.5
 * milliseconds for 300,000 points, measured in Chromium on December 22, 2026.
 */
export const scatterNearest = (
  field: ScatterField,
  box: { readonly height: number; readonly width: number },
  at: { readonly x: number; readonly y: number },
  reach: number,
): ScatterPoint | undefined => {
  /* In pixels, the scales are a start and a step, worked out once. */
  const [left, right] = field.x
  const [low, high] = field.y
  const stepX = box.width / (right - left)
  const stepY = box.height / (high - low)
  const across = left + at.x / stepX
  const up = high - at.y / stepY
  let found: { depth: number; place: number } | undefined
  let best = reach ** 2
  for (const [depth, series] of field.series.entries()) {
    if (!field.shown[depth]) {
      continue
    }
    for (let place = 0; place < series.rows.length; place += 1) {
      const overX = ((series.across[place] as number) - across) * stepX
      const overY = ((series.up[place] as number) - up) * stepY
      const distance = overX * overX + overY * overY
      if (distance <= best) {
        best = distance
        found = { depth, place }
      }
    }
  }
  return found && pointOf(field, found.depth, found.place)
}

/** The levels of a field's two scales, each where it stands in percent, the last across marked at the far edge. */
export const scatterTicks = (field: ScatterField) => {
  const { along, up } = scatterScales(field)
  return {
    x: ticks(field.x).map((level) => ({
      edge: along(level) >= PLOT_WIDTH,
      level,
      place: along(level),
    })),
    y: ticks(field.y).map((level) => ({ level, place: up(level) })),
  }
}

export { correlation, type Fit, leastSquares } from './scatter-fit.js'
export { layersOf, type Placed as ScatterPlaced } from './scatter-layers.js'
export { bubbleWeights, type Measures, measuresOf } from './scatter-measures.js'
