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

test('rowReferences stands the words of upright lines close together in rows', () => {
  expect(rowReferences([80, 20, 30])).toEqual([0, 0, 1])
})
