import { describe, expect, test } from 'bun:test'
import type { Row } from '../read-series/read-series.js'
import {
  type ScatterField,
  scatterField,
  scatterLayers,
  scatterNearest,
  scatterNice,
  scatterOrder,
  scatterPointsIn,
  scatterTrends,
} from './scatter-plot.js'

const cell = (name: string, value: number) => ({ name, text: String(value), value })
const rows: Row[] = [
  { cells: [cell('Weight', 300), cell('Load', 900), cell('Size', 4)], label: 'A' },
  { cells: [cell('Weight', 100), cell('Load', 500), cell('Size', 1)], label: 'B' },
  { cells: [cell('Weight', 500), cell('Load', 1300), cell('Size', 16)], label: 'C' },
]
const names = ['Weight', 'Load', 'Size']
const name = (column: number | undefined) => (column === undefined ? '' : (names[column] ?? ''))

describe('a scatter chart drawn by core', () => {
  test('widens a range to the round numbers either side of it', () => {
    expect(scatterNice([130, 470])).toEqual([100, 500])
    expect(scatterNice([5, 5])).toEqual([4, 6])
  })

  test('places a point a row, across by the first measure and up by each other', () => {
    const field = scatterField(
      rows,
      { across: 0, size: undefined, ups: [1, 2] },
      [true, false],
      name,
    )
    expect(field.x).toEqual([100, 500])
    expect(field.count).toBe(3)
    expect(
      [0, 1, 2].map((row) => scatterPointsIn(field, row).map(({ depth, x }) => [depth, x])),
    ).toEqual([[[0, 50]], [[0, 0]], [[0, 100]]])
    expect(field.yNames).toEqual(['Load', 'Size'])
  })

  test('sizes each point by the square root of its share of the largest size', () => {
    const field = scatterField(rows, { across: 0, size: 2, ups: [1] }, [true], name)
    expect(field.weights).toEqual([0.5, 0.25, 1])
  })

  test('leaves out a row that lacks a number, and finds the points of each other row', () => {
    const blank: Row = { cells: [cell('Weight', 200), { name: 'Load', text: '' }], label: 'D' }
    const field = scatterField(
      [blank, ...rows],
      { across: 0, size: undefined, ups: [1] },
      [true],
      name,
    )
    expect([...(field.series[0]?.rows ?? [])]).toEqual([1, 2, 3])
    expect(scatterPointsIn(field, 0)).toEqual([])
    expect(scatterPointsIn(field, 3)).toMatchObject([{ row: 3, x: 100 }])
  })

  test('draws a hidden series from the field it was last shown in', () => {
    const measures = { across: 0, size: undefined, ups: [1, 2] }
    const kept = new Map<number, ScatterField>()
    const box = { height: 100, width: 100 }
    const all = scatterLayers(
      scatterField(rows, measures, [true, true], name),
      box,
      1,
      undefined,
      kept,
    )
    const left = scatterLayers(
      scatterField(rows, measures, [true, false], name),
      box,
      1,
      undefined,
      kept,
    )
    expect(left.map(({ hidden }) => hidden === true)).toEqual([false, true])
    expect(left[1]?.paths).toEqual(all[1]?.paths ?? [])
    expect(left[0]?.paths).not.toEqual(all[0]?.paths ?? [])
  })

  test('draws a series as a path a size, in one layer until the rings are measured', () => {
    const field = scatterField(rows, { across: 0, size: undefined, ups: [1] }, [true], name)
    const layers = scatterLayers(field, { height: 100, width: 100 }, 1, undefined)
    expect(layers).toHaveLength(1)
    expect(layers[0]?.paths[0]?.d).toBe('M50,50h0M0,90h0M100,10h0')
  })

  test('walks the rows left to right, and finds the point nearest a finger', () => {
    expect(scatterOrder(rows, 0)).toEqual([1, 0, 2])
    const field = scatterField(rows, { across: 0, size: undefined, ups: [1] }, [true], name)
    expect(scatterNearest(field, { height: 200, width: 400 }, { x: 190, y: 105 }, 24)?.row).toBe(0)
    expect(scatterNearest(field, { height: 200, width: 400 }, { x: 300, y: 20 }, 24)).toBe(
      undefined,
    )
  })

  test('draws each series its line of best fit across the plot', () => {
    const field = scatterField(rows, { across: 0, size: undefined, ups: [1] }, [true], name)
    expect(scatterTrends(field, () => true)).toEqual([{ depth: 0, x1: 0, x2: 100, y1: 90, y2: 10 }])
  })
})
