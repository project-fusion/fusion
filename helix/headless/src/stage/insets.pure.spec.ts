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
  const controls = { block: 8, height: 44, inline: 8, width: 44 }
  const all = {
    'bottom-end': controls,
    'bottom-start': controls,
    'top-end': controls,
    'top-start': controls,
  }

  test('a stage with no panels moves none', () => {
    expect(cornersOf(size, [], all)).toEqual(NO_CORNERS)
  })

  test('a panel in the corner moves the controls below it, the shorter way', () => {
    const corners = cornersOf(size, [{ height: 48, width: 120, x: 868, y: 12 }], all, false, 8)
    expect(corners['top-end']).toEqual({ block: 60, inline: 0 })
  })

  test('a wide panel across the row moves the controls it reaches under', () => {
    const corners = cornersOf(size, [{ height: 48, width: 980, x: 12, y: 12 }], all, false, 8)
    expect(corners['top-end']).toEqual({ block: 60, inline: 0 })
    expect(corners['top-start']).toEqual({ block: 60, inline: 0 })
  })

  test('a wide status line centered at the bottom moves the credit over it', () => {
    const credit = { block: 8, height: 20, inline: 8, width: 220 }
    const status = { height: 40, width: 400, x: 184, y: 548 }
    const at768 = { height: 600, width: 768 }
    expect(cornersOf(at768, [status], { 'bottom-end': credit }, false, 8)['bottom-end']).toEqual({
      block: 52,
      inline: 0,
    })
    const narrow = { height: 40, width: 200, x: 284, y: 548 }
    expect(cornersOf(at768, [narrow], { 'bottom-end': credit }, false, 8)['bottom-end']).toEqual({
      block: 0,
      inline: 0,
    })
  })

  test('a tall corner panel on a short stage moves the controls in from the side', () => {
    const short = { height: 400, width: 1000 }
    const corners = cornersOf(short, [{ height: 380, width: 212, x: 780, y: 8 }], all, false, 8)
    expect(corners['top-end']).toEqual({ block: 0, inline: 220 })
  })

  test('a panel along the side that the controls do not touch moves them nowhere', () => {
    const corners = cornersOf(size, [{ height: 300, width: 280, x: 708, y: 100 }], all, false, 8)
    expect(corners['top-end']).toEqual({ block: 0, inline: 0 })
  })

  test('clearing one panel onto another clears that one too', () => {
    const corners = cornersOf(
      size,
      [
        { height: 48, width: 120, x: 868, y: 12 },
        { height: 48, width: 120, x: 868, y: 64 },
      ],
      all,
      false,
      8,
    )
    expect(corners['top-end']).toEqual({ block: 112, inline: 0 })
  })

  test('the resting sheet moves both bottom corners above it', () => {
    const corners = cornersOf(size, [{ height: 200, width: 1000, x: 0, y: 400 }], all, false, 8)
    expect(corners['bottom-start']).toEqual({ block: 200, inline: 0 })
    expect(corners['bottom-end']).toEqual({ block: 200, inline: 0 })
  })

  test('the start corners are on the right in a right-to-left page', () => {
    const panel = { height: 48, width: 120, x: 868, y: 12 }
    const corners = cornersOf(size, [panel], all, true, 8)
    expect(corners['top-start']).toEqual({ block: 60, inline: 0 })
    expect(corners['top-end']).toEqual({ block: 0, inline: 0 })
  })

  test('a corner the canvas says nothing about is taken to hold one control', () => {
    const corners = cornersOf(size, [{ height: 48, width: 120, x: 868, y: 12 }])
    expect(corners['top-end'].block).toBe(52)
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
