import { describe, expect, test } from 'bun:test'
import { timePlaces } from '../axis-places/axis-places.js'
import {
  type AxisLengths,
  type Category,
  type PlacedLabel,
  placeLabels,
  UNMEASURED_LABELS,
} from './category-labels.js'

/** Categories named by `name`, one a reading. */
const named = (count: number, name: (at: number) => string = (at) => `p${at}`): Category[] =>
  Array.from({ length: count }, (_, at) => ({ label: name(at) }))

/** An axis `length` pixels long whose names are 7 pixels a character, with a 6 pixel gap. */
const axis = (categories: Category[], length: number): AxisLengths => ({
  gap: 6,
  length,
  name: (at) => (categories[at]?.label.length ?? 0) * 7,
})

/**
 * Where each drawn name's text lands, in pixels: centered in its room, as
 * every stylesheet sets it.
 */
const texts = (
  placed: PlacedLabel[],
  lengths: AxisLengths,
): Array<{ at: number; high: number; low: number }> =>
  placed.map(({ at, size, start }) => {
    const middle = ((start + size / 2) / 100) * lengths.length
    const long = lengths.name(at)
    return { at, high: middle + long / 2, low: middle - long / 2 }
  })

/** Whether every two neighboring names leave at least the gap between them, and stay on the axis. */
const apart = (placed: PlacedLabel[], lengths: AxisLengths): boolean =>
  texts(placed, lengths).every(
    (one, place, all) =>
      one.low >= -0.01 &&
      one.high <= lengths.length + 0.01 &&
      (place === 0 || one.low - (all[place - 1]?.high ?? 0) >= lengths.gap - 0.01),
  )

/* One name per reading in a grid of equal columns laid ten thousand names
   over one another across 900 pixels, and built ten thousand elements to
   draw nothing legible. */
describe('the names on a category axis', () => {
  test('are every name where every name fits, each in its own slot', () => {
    const months = named(
      12,
      (at) => 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[at] ?? '',
    )
    const placed = placeLabels(months, axis(months, 900))
    expect(placed.map((one) => one.at)).toEqual(months.map((_, at) => at))
    expect(placed[1]).toEqual({ at: 1, size: 8.3333, start: 8.3333 })
  })

  /* The last was forced in, and took the place of the step before it: twelve
     months at 390px read Jan, Mar, May, Jul, Sep, then a gap, then Dec. */
  test('never collide at any width, keep the first, and stay one step apart', () => {
    const readings = named(10_000)
    for (const width of [120, 240, 390, 600, 900, 1440, 2560]) {
      const lengths = axis(readings, width)
      const placed = placeLabels(readings, lengths)
      expect(apart(placed, lengths)).toBe(true)
      expect(placed[0]?.at).toBe(0)
      const steps = new Set(placed.slice(1).map((one, place) => one.at - (placed[place]?.at ?? 0)))
      expect(steps.size).toBe(1)
    }
  })

  test('draw twelve months at 390 one step apart, the last where it falls on the step', () => {
    const months = named(
      12,
      (at) => 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[at] ?? '',
    )
    const placed = placeLabels(months, axis(months, 330))
    const steps = new Set(placed.slice(1).map((one, place) => one.at - (placed[place]?.at ?? 0)))
    expect(steps.size).toBe(1)
  })

  test('are bounded by the length of the axis, whatever the number of readings', () => {
    const counts = [1_000, 10_000, 100_000].map(
      (count) => placeLabels(named(count), axis(named(count), 900)).length,
    )
    for (const one of counts) {
      expect(one).toBeLessThanOrEqual(900 / 6)
    }
  })

  test('are a regular share of plain names, every so many from the first', () => {
    const readings = named(1000)
    const placed = placeLabels(readings, axis(readings, 900))
    const inner = placed.slice(0, -1).map((one) => one.at)
    const step = inner[1] ?? 0
    expect([1, 2, 5, 10, 20, 50, 100, 200, 500]).toContain(step)
    expect(inner.every((at) => at % step === 0)).toBe(true)
  })

  test('cross a round number where the names are numbers in order', () => {
    const years = named(48, (at) => String(1993 + at))
    const placed = placeLabels(years, axis(years, 300))
    const inner = placed.slice(1, -1).map((one) => Number(years[one.at]?.label))
    expect(inner.length).toBeGreaterThan(0)
    expect(inner.every((year) => year % 5 === 0)).toBe(true)
  })

  test('start a period where the readings carry instants', () => {
    /* Two years of days, each named the way a page writes a day. */
    const start = Date.UTC(2025, 0, 3)
    const days = Array.from({ length: 730 }, (_, at): Category => {
      const day = new Date(start + at * 86_400_000)
      return {
        label: day.toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        when: day.toISOString().slice(0, 10),
      }
    })
    const placed = placeLabels(days, axis(days, 900))
    const inner = placed.slice(1, -1).map((one) => days[one.at]?.when ?? '')
    expect(inner.length).toBeGreaterThan(2)
    expect(inner.every((when) => when.endsWith('-01'))).toBe(true)
  })

  describe('of readings that are not evenly apart', () => {
    const dated = (days: readonly number[]): Category[] =>
      days.map((day) => {
        const date = new Date(Date.UTC(2026, 2, 2) + day * 86_400_000)
        return {
          label: date.toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
          when: date.toISOString().slice(0, 10),
        }
      })
    const drawn = (days: readonly number[], length: number): string[] => {
      const readings = dated(days)
      const places = timePlaces(readings)
      const lengths = axis(readings, length)
      const placed = placeLabels(
        readings,
        lengths,
        (at) => (places?.center(at) ?? 0) / 100,
        (places?.slot ?? 0) / 100,
      )
      expect(apart(placed, lengths)).toBe(true)
      return placed.map((one) => readings[one.at]?.label ?? '')
    }
    const checks = [0, 2, 3, 18, 21, 43]

    test('are every one that has room, at any width', () => {
      expect(drawn(checks, 1200)).toEqual(['Mar 2', 'Mar 4', 'Mar 20', 'Mar 23', 'Apr 14'])
      expect(drawn(checks, 570)).toEqual(['Mar 2', 'Mar 20', 'Apr 14'])
      expect(drawn(checks, 320)).toEqual(['Mar 2', 'Mar 20', 'Apr 14'])
      for (let length = 100; length < 1400; length += 7) {
        expect(drawn(checks, length)[0]).toBe('Mar 2')
      }
    })

    test('keep the step of a run that has one, and name what stands apart from it', () => {
      const run = Array.from({ length: 60 }, (_, at) => at)
      const alone = drawn([...run, 90], 900)
      expect(alone.at(-1)).toBe('May 31')
      /* Weeks, from the Monday it starts on. */
      expect(alone.slice(0, 4)).toEqual(['Mar 2', 'Mar 9', 'Mar 16', 'Mar 23'])
    })

    test('are the step alone where the readings are evenly apart, or a month apart', () => {
      const daily = Array.from({ length: 365 }, (_, at) => at)
      expect(
        drawn(daily, 900)
          .slice(1)
          .every((name) => name.endsWith(' 1')),
      ).toBe(true)
      const monthly = [30, 60, 91, 121, 152, 183, 213, 244, 274, 305, 336, 364]
      expect(drawn(monthly, 480)).toEqual(['Apr 1', 'Jul 1', 'Oct 1', 'Jan 1'])
    })

    test('measure a few names of ten thousand', () => {
      const readings = dated(Array.from({ length: 10_000 }, (_, at) => at + (at > 5000 ? 900 : 0)))
      const places = timePlaces(readings)
      const lengths = axis(readings, 900)
      let measured = 0
      placeLabels(
        readings,
        {
          ...lengths,
          name: (at) => {
            measured += 1
            return lengths.name(at)
          },
        },
        (at) => (places?.center(at) ?? 0) / 100,
        (places?.slot ?? 0) / 100,
      )
      expect(measured).toBeLessThan(500)
    })
  })

  test('give a name at either end room that keeps it on the axis', () => {
    /* 401, so the last falls on the step these names take. */
    const readings = named(401, (at) => `Reading number ${at}`)
    const lengths = axis(readings, 600)
    const placed = placeLabels(readings, lengths)
    const [first] = texts(placed, lengths)
    const last = texts(placed, lengths).at(-1)
    expect(first?.low).toBeCloseTo(lengths.gap / 2, 2)
    expect(last?.high).toBeCloseTo(600 - lengths.gap / 2, 2)
  })

  test('share the axis between the first and the last where only they would collide', () => {
    const readings = named(3, (at) => `A very long name ${at}`)
    const placed = placeLabels(readings, axis(readings, 120))
    expect(placed).toEqual([
      { at: 0, size: 50, start: 0 },
      { at: 2, size: 50, start: 50 },
    ])
  })

  test('are every name up to a bound, in its own slot, before the axis is measured', () => {
    expect(placeLabels(named(12)).map((one) => one.at)).toHaveLength(12)
    expect(placeLabels(named(4))[1]).toEqual({ at: 1, size: 25, start: 25 })
    const many = placeLabels(named(10_000))
    expect(many.length).toBeLessThanOrEqual(UNMEASURED_LABELS + 1)
    expect(many[0]?.at).toBe(0)
    expect(new Set(many.slice(1).map((one, place) => one.at - (many[place]?.at ?? 0))).size).toBe(1)
  })

  test('are none for no readings', () => {
    expect(placeLabels([], axis([], 900))).toEqual([])
  })
})
