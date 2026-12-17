import { describe, expect, test } from 'bun:test'
import { extremesOf, overviewOf } from './read-series.js'

/* Sparkline's overview and Heatmap's busiest place each looked for these. */
describe('where the highest and the lowest readings stand', () => {
  test('is the place of each', () => {
    expect(extremesOf([3, 9, 1, 4])).toEqual({ high: 1, low: 2 })
  })

  test('the first where several tie', () => {
    expect(extremesOf([5, 2, 5, 2])).toEqual({ high: 0, low: 1 })
  })

  test('passing over a blank slot, and neither for nothing', () => {
    expect(extremesOf([undefined, 4, undefined, 6])).toEqual({ high: 3, low: 1 })
    expect(extremesOf([undefined])).toEqual({})
    expect(extremesOf([])).toEqual({})
  })
})

describe('overviewOf', () => {
  test('the first, the last, the highest, the lowest and how many, by place', () => {
    expect(overviewOf([undefined, 4, 9, undefined, 2, 6])).toEqual({
      count: 4,
      first: 1,
      high: 2,
      last: 5,
      low: 4,
    })
  })

  test('fewer than two readings make no overview', () => {
    expect(overviewOf([])).toBeUndefined()
    expect(overviewOf([undefined, 3])).toBeUndefined()
  })

  test('a tie is the first of them', () => {
    expect(overviewOf([5, 5, 1, 1])).toEqual({ count: 4, first: 0, high: 0, last: 3, low: 2 })
  })
})
