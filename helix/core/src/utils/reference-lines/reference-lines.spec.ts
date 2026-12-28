import { describe, expect, test } from 'bun:test'
import { placeReferences, referenceLinesOf, rowReferences } from './reference-lines.js'

describe('referenceLinesOf', () => {
  test('reads values and names from a string', () => {
    expect(referenceLinesOf('500 Target; 320 Last year;-4')).toEqual([
      { label: 'Target', value: 500 },
      { label: 'Last year', value: 320 },
      { label: '', value: -4 },
    ])
  })

  test('leaves out what has no number', () => {
    expect(referenceLinesOf('Target; ;12 Goal;')).toEqual([{ label: 'Goal', value: 12 }])
    expect(referenceLinesOf([{ value: Number.NaN }, { value: 3 }])).toEqual([{ value: 3 }])
    expect(referenceLinesOf(undefined)).toEqual([])
    expect(referenceLinesOf('1,000 Target; 50% Half')).toEqual([])
  })

  test('takes what a page that is not typed can pass', () => {
    expect(referenceLinesOf(500 as never)).toEqual([{ label: '', value: 500 }])
    expect(referenceLinesOf([null] as never)).toEqual([])
    expect(referenceLinesOf({ value: 3 } as never)).toEqual([])
  })
})

describe('placeReferences', () => {
  test('stands words above a line, and under it at the top of the plot', () => {
    expect(placeReferences([50, 2], 8)).toEqual([
      { at: 50, side: 'above' },
      { at: 2, side: 'below' },
    ])
  })

  test('keeps the words of lines close together apart', () => {
    expect(placeReferences([40, 42, 43], 8)).toEqual([
      { at: 40, side: 'above' },
      { at: 42, side: 'below' },
      { at: 50, side: 'below' },
    ])
  })
})

test('placeReferences stacks words above the lines at the bottom of the plot', () => {
  expect(placeReferences([99, 100], 10)).toEqual([
    { at: 89, side: 'above' },
    { at: 99, side: 'above' },
  ])
  expect(placeReferences([20, 100, 98], 10)).toEqual([
    { at: 20, side: 'above' },
    { at: 98, side: 'above' },
    { at: 88, side: 'above' },
  ])
})

test('rowReferences keeps words that face each other across the middle apart', () => {
  expect(rowReferences([40, 72])).toEqual([0, 1])
  expect(rowReferences([15, 80])).toEqual([0, 0])
})

test('rowReferences stands the words of upright lines close together in rows', () => {
  expect(rowReferences([80, 20, 30])).toEqual([0, 0, 1])
})
