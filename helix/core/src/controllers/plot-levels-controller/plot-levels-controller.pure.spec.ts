import { describe, expect, test } from 'bun:test'
import { levelsAcross, levelsThatFit, RESTING_LEVELS } from './plot-levels-controller.js'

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

/* A scale across the plot was five levels at any width, and at 390px a
   horizontal Bar Chart ran "1,200" into "1,400". */
describe('levelsAcross', () => {
  test('counts the numbers that stand side by side with a line between each two', () => {
    /* "1,400" at 7px a character is 35px, and 16px between: 51px a number. */
    expect(levelsAcross(320, 5, 7, 16)).toBe(7)
    expect(levelsAcross(1200, 5, 7, 16)).toBe(24)
  })

  test('holds the two ends of a narrow plot', () => {
    expect(levelsAcross(60, 5, 7, 16)).toBe(2)
  })
})
