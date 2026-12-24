import { describe, expect, test } from 'bun:test'
import type { DataRow } from '@fusion.dev/helix-core'
import { isDrawn, Summary } from './summary.js'

const of = (values: readonly unknown[]): Summary =>
  new Summary(
    values.map((value) => ({ value })),
    undefined,
    (row: DataRow) => row.value,
  )

describe('a summary', () => {
  test('adds up numbers, and rounds to the digits they show', () => {
    expect(of([1, 2, 3]).sum).toBe(6)
    expect(of([0.1, 0.2]).sum).toBe(0.3)
    expect(of([1e-7, 2e-7]).sum).toBe(3e-7)
    expect(of([-5, 5]).sum).toBe(0)
  })

  test('reads numbers written as text, and leaves out what is not a number', () => {
    expect(of(['12.50', '7.25', 'none', '', null, undefined, Number.NaN]).sum).toBe(19.75)
    expect(of([10n, 5]).sum).toBe(15)
    expect(of(['a', null]).sum).toBeUndefined()
    expect(of([]).average).toBeUndefined()
  })

  test('averages the values there are, to two digits at least', () => {
    expect(of([1, 2, null]).average).toBe(1.5)
    expect(of([1, 1, 2]).average).toBe(1.33)
    expect(of([0.001, 0.002]).average).toBe(0.002)
  })

  test('finds the smallest and the largest by the order a sort gives', () => {
    expect(of([10, 9, 2]).min).toBe(2)
    expect(of(['10', '9']).max).toBe(10)
    expect(of(['2026-12-24', '2026-01-04', null]).min).toBe('2026-01-04')
    expect(of(['item 10', 'item 9']).max).toBe('item 10')
    const [early, late] = [new Date(1), new Date(2)]
    expect(of([late, early]).min).toBe(early)
    expect(of([null]).min).toBeUndefined()
  })

  test('counts the rows that hold a value, a zero and a false among them', () => {
    expect(of([0, false, '', null, 'a']).count).toBe(3)
  })

  test('draws a zero, and nothing where there is no answer', () => {
    expect([0, 'a', false].map(isDrawn)).toEqual([true, true, true])
    expect([undefined, null, ''].map(isDrawn)).toEqual([false, false, false])
  })
})
