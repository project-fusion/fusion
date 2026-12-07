import { describe, expect, test } from 'bun:test'
import {
  boxAround,
  cornersOf,
  insetsOf,
  NO_CORNERS,
  NO_INSETS,
  sameCorners,
  sameInsets,
} from './insets.js'

const size = { height: 600, width: 1000 }

describe('the space panels take', () => {
  test('a stage with no panels takes none', () => {
    expect(insetsOf(size, {})).toEqual(NO_INSETS)
  })

  test('an edge region counts toward its edge', () => {
    const insets = insetsOf(size, {
      bottom: { height: 40, width: 300, x: 350, y: 548 },
      end: { height: 300, width: 280, x: 708, y: 100 },
      start: { height: 400, width: 320, x: 12, y: 80 },
      top: { height: 48, width: 400, x: 300, y: 12 },
    })
    expect(insets).toEqual({ bottom: 52, end: 292, left: 332, right: 292, start: 332, top: 60 })
  })

  test('a wide, short corner panel takes space at the top', () => {
    const insets = insetsOf(size, { 'top-start': { height: 48, width: 360, x: 12, y: 12 } })
    expect(insets.top).toBe(60)
    expect(insets.start).toBe(0)
  })

  test('a tall corner panel takes space at the side', () => {
    const insets = insetsOf(size, { 'bottom-end': { height: 360, width: 200, x: 788, y: 228 } })
    expect(insets.end).toBe(212)
    expect(insets.bottom).toBe(0)
  })

  test('start and end swap in a right-to-left page', () => {
    const insets = insetsOf(size, { start: { height: 400, width: 320, x: 668, y: 80 } }, true)
    expect(insets.start).toBe(332)
    expect(insets.right).toBe(332)
    expect(insets.left).toBe(0)
  })

  test('a fraction rounds up to the pixel', () => {
    expect(insetsOf(size, { top: { height: 47.2, width: 100, x: 0, y: 12 } }).top).toBe(60)
  })

  test('an empty box is no panel', () => {
    expect(insetsOf(size, { top: { height: 0, width: 0, x: 0, y: 0 } })).toEqual(NO_INSETS)
  })
})

describe('the space a corner control moves by', () => {
  test('a stage with no panels moves none', () => {
    expect(cornersOf(size, {})).toEqual(NO_CORNERS)
  })

  test('a corner answers to its own corner region and its own side', () => {
    const corners = cornersOf(size, {
      bottom: { height: 40, width: 300, x: 350, y: 548 },
      end: { height: 300, width: 280, x: 708, y: 100 },
      'top-end': { height: 48, width: 120, x: 868, y: 12 },
      'top-start': { height: 48, width: 360, x: 12, y: 12 },
    })
    expect(corners['top-end']).toEqual({ block: 60, inline: 292 })
    expect(corners['bottom-end']).toEqual({ block: 0, inline: 292 })
    expect(corners['top-start']).toEqual({ block: 60, inline: 0 })
    expect(corners['bottom-start']).toEqual({ block: 0, inline: 0 })
  })

  test('the start side is on the right in a right-to-left page', () => {
    const corners = cornersOf(size, { start: { height: 300, width: 200, x: 788, y: 100 } }, true)
    expect(corners['top-start'].inline).toBe(212)
    expect(corners['top-end'].inline).toBe(0)
  })

  test('corner insets compare by every figure', () => {
    expect(sameCorners(NO_CORNERS, { ...NO_CORNERS })).toBe(true)
    expect(sameCorners(NO_CORNERS, { ...NO_CORNERS, 'top-end': { block: 1, inline: 0 } })).toBe(
      false,
    )
  })
})

describe('helpers', () => {
  test('the box around two boxes', () => {
    expect(
      boxAround([
        { height: 10, width: 10, x: 0, y: 0 },
        { height: 20, width: 5, x: 20, y: 30 },
      ]),
    ).toEqual({ height: 50, width: 25, x: 0, y: 0 })
    expect(boxAround([])).toBeUndefined()
  })

  test('insets compare by their edges', () => {
    expect(sameInsets(NO_INSETS, { ...NO_INSETS })).toBe(true)
    expect(sameInsets(NO_INSETS, { ...NO_INSETS, top: 1 })).toBe(false)
  })
})
