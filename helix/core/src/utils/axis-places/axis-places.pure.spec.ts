import { describe, expect, test } from 'bun:test'
import { evenPlaces, timePlaces } from './axis-places.js'

const days = (...dates: string[]) => dates.map((when) => ({ label: when, when }))

describe('timePlaces', () => {
  test('stands readings an equal time apart where an even axis does', () => {
    const even = evenPlaces(4)
    const timed = timePlaces(days('2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'))
    expect(timed?.slot).toBeCloseTo(even.slot, 9)
    for (const at of [0, 1, 2, 3]) {
      expect(timed?.center(at)).toBeCloseTo(even.center(at), 9)
      expect(timed?.from(at)).toBeCloseTo(even.from(at), 9)
      expect(timed?.to(at)).toBeCloseTo(even.to(at), 9)
    }
    for (const place of [-5, 0, 24, 26, 60, 99, 100, 140]) {
      expect(timed?.nearest(place)).toBe(even.nearest(place))
    }
  })

  test('leaves a missing week empty, and gives the pointer the nearest reading', () => {
    const timed = timePlaces(days('2026-01-01', '2026-01-02', '2026-01-10'))
    /* Nine days and the day the first and the last share. */
    expect(timed?.center(0)).toBeCloseTo(5, 9)
    expect(timed?.center(1)).toBeCloseTo(15, 9)
    expect(timed?.center(2)).toBeCloseTo(95, 9)
    expect(timed?.slot).toBeCloseTo(10, 9)
    expect(timed?.nearest(54)).toBe(1)
    expect(timed?.nearest(56)).toBe(2)
  })

  test('is nothing where a reading has no instant, repeats one, or goes back', () => {
    expect(timePlaces([{ label: 'Jan' }, ...days('2026-02-01')])).toBeUndefined()
    expect(timePlaces(days('2026-02-01', 'soon'))).toBeUndefined()
    expect(timePlaces(days('2026-02-01', '2026-02-01'))).toBeUndefined()
    expect(timePlaces(days('2026-02-01', '2026-01-01'))).toBeUndefined()
    expect(timePlaces(days('2026-02-01'))).toBeUndefined()
  })
})
