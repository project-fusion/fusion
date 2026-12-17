import { describe, expect, test } from 'bun:test'
import { levelsThatFit, RESTING_LEVELS } from './plot-levels-controller.js'

describe('levelsThatFit', () => {
  test('aims for five before the plot is measured', () => {
    expect(levelsThatFit(0, 16)).toBe(RESTING_LEVELS)
    expect(levelsThatFit(200, 0)).toBe(RESTING_LEVELS)
    expect(levelsThatFit(Number.NaN, 16)).toBe(RESTING_LEVELS)
  })

  test('gives each level two and a half lines of text', () => {
    /* 120 pixels of 16 pixel lines hold three levels of 40 pixels. */
    expect(levelsThatFit(120, 16)).toBe(3)
    expect(levelsThatFit(160, 16)).toBe(4)
  })

  test('never fewer than two, so a scale can be read', () => {
    expect(levelsThatFit(30, 16)).toBe(2)
  })

  test('never more than five, which a tall chart drew before', () => {
    expect(levelsThatFit(1200, 16)).toBe(5)
  })
})
