import { describe, expect, test } from 'bun:test'
import { decimals } from './decimals.js'

describe('decimals', () => {
  test('counts the places a number is written with, in exponent form too', () => {
    expect(decimals(0.25)).toBe(2)
    expect(decimals(3)).toBe(0)
    expect(decimals(1e-7)).toBe(7)
    expect(decimals(1.5e-7)).toBe(8)
    expect(decimals(1e21)).toBe(0)
  })
})
