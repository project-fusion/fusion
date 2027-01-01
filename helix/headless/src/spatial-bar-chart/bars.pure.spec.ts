import { describe, expect, test } from 'bun:test'
import { mostArguments } from '@fusion.dev/helix-testing/most-arguments'
import { boxView, SPATIAL_VIEW } from '../spatial-scatter-chart/view.js'
import {
  barItems,
  barKeys,
  barsBetween,
  barsDrawn,
  barsOf,
  climbing,
  type DrawnBar,
  floorOf,
  heightened,
  namesOf,
  paintOrder,
  rowFits,
  tallestTimes,
  widthOf,
} from './bars.js'

const row = (label: string, ...values: Array<number | undefined>) => ({
  cells: values.map((value, at) => ({
    name: `Q${at + 1}`,
    text: value === undefined ? '' : String(value),
    value,
  })),
  label,
})

describe('the bars', () => {
  test('each row is a category and each column a series, across first', () => {
    const field = barsOf([row('North', 4, 6), row('South', 2, undefined)], [0, 1])
    expect(field.categories).toEqual(['North', 'South'])
    expect(field.series).toEqual(['Q1', 'Q2'])
    expect(field.cells.map((cell) => [cell.across, cell.depth, cell.value])).toEqual([
      [0, 0, 4],
      [0, 1, 6],
      [1, 0, 2],
      [1, 1, undefined],
    ])
    expect(field.readings).toBe(3)
  })

  test('the value axis runs from zero, so a bar twice as tall is twice as much', () => {
    expect(barsOf([row('A', 30), row('B', 70)], [0]).axes.y.range[0]).toBe(0)
    /* A value below zero widens it below zero. */
    expect(barsOf([row('A', -20), row('B', 70)], [0]).axes.y.range[0]).toBeLessThan(0)
  })

  test('the names stand at whole places, the grid between them, and the first series in front', () => {
    const { axes } = barsOf([row('North', 4, 6, 8)], [0, 1, 2])
    expect(axes.x.labels).toEqual(['North'])
    expect(axes.x.rules).toEqual([-0.5, 0.5])
    expect(axes.z.labels).toEqual(['Q1', 'Q2', 'Q3'])
    expect(axes.z.range).toEqual([2.5, -0.5])
  })

  test('one series is a single long, low row, and the series names the value axis', () => {
    const field = barsOf([row('Mon', 3), row('Tue', 5), row('Wed', 4), row('Thu', 6)], [0])
    expect(field.axes.y.name).toBe('Q1')
    expect(field.axes.z.labels).toEqual([])
    const [across, , depth] = field.axes.extent
    expect(across).toBe(1)
    expect(depth).toBeCloseTo(0.25)
  })
})

/* Tokens per call read as three series one behind another in depth: the
   cached input, the tallest, hid the other two on every call. Stacked, each
   call is one column of its parts. */
describe('stacked bars', () => {
  test('each block starts on the ones before it, in one row, and colors by its series', () => {
    const field = barsOf([row('1', 4, 6, 2), row('2', 3, undefined, 5)], [0, 1, 2], true)
    expect(field.lanes).toBe(1)
    expect(field.cells.map((cell) => [cell.lane, cell.depth, cell.from, cell.value])).toEqual([
      [0, 0, 0, 4],
      [0, 1, 4, 6],
      [0, 2, 10, 2],
      [0, 0, 0, 3],
      [0, 1, 3, undefined],
      [0, 2, 3, 5],
    ])
    expect(field.axes.z.labels).toEqual([])
  })

  test('the value axis fits the tallest stack, and a negative hangs on the negatives before it', () => {
    const tall = barsOf([row('1', 40, 50), row('2', 10, 5)], [0, 1], true)
    expect(tall.axes.y.range[1]).toBeGreaterThanOrEqual(90)
    const mixed = barsOf([row('1', 10, -4, -6)], [0, 1, 2], true)
    expect(mixed.cells.map((cell) => cell.from)).toEqual([0, 0, -4])
    expect(mixed.axes.y.range[0]).toBeLessThanOrEqual(-10)
  })

  test('a column is painted from the floor up, so a block below never shows through one above', () => {
    const field = barsOf([row('1', 4, 6, 2)], [0, 1, 2], true)
    const { projection } = boxView(field.axes, SPATIAL_VIEW)
    const order = paintOrder(projection, barsDrawn(field, projection))
    expect(order.map((bar) => field.cells[bar.index]?.depth)).toEqual([0, 1, 2])
  })
})

test('a zero in a stack draws no block, and a zero standing alone is still a plate', () => {
  const stacked = barsOf([row('1', 0, 9, 4)], [0, 1, 2], true)
  const { projection } = boxView(stacked.axes, SPATIAL_VIEW)
  expect(barsDrawn(stacked, projection).map((bar) => stacked.cells[bar.index]?.depth)).toEqual([
    1, 2,
  ])
  const alone = barsOf([row('1', 0, 9, 4)], [0, 1, 2])
  expect(barsDrawn(alone, boxView(alone.axes, SPATIAL_VIEW).projection)).toHaveLength(3)
})

/* A pane's row of calls read as a line receding at an angle. In a row the
   bars stand along the line the camera reads as level, so the row is level
   on the page from any turn, and each block shows the turn. */
test('a row stands level on the page whichever way the camera turns', () => {
  const field = barsOf([row('1', 4), row('2', 6), row('3', 2), row('4', 5)], [0], true)
  for (const turn of [0, 25, 42, 90, 140]) {
    const { projection } = boxView(field.axes, { tilt: 25, turn }, [], true)
    const feet = barsDrawn(field, projection, 'row').map((bar) => projection.at(bar.x, bar.y, 0).y)
    for (const foot of feet) {
      expect(foot).toBeCloseTo(feet[0] ?? 0, 6)
    }
  }
})

/* Switchyard's row of days climbs to the right as it recedes, 15 up for
   every 72 across. A diagonal row keeps that climb from any turn, and each
   place stands further back than the one before. */
describe('a diagonal row', () => {
  const field = barsOf([row('1', 4), row('2', 6), row('3', 2), row('4', 5)], [0])

  test('climbs to the right at the same rise from any turn, each place further back', () => {
    for (const turn of [0, 25, 42, 90, 140]) {
      const { projection } = boxView(field.axes, { tilt: 25, turn }, [], true)
      const feet = barsDrawn(field, projection, 'diagonal').map((bar) =>
        projection.at(bar.x, bar.y, 0),
      )
      for (const [at, foot] of feet.entries()) {
        const next = feet[at + 1]
        if (next) {
          expect(next.x).toBeGreaterThan(foot.x)
          expect((foot.y - next.y) / (next.x - foot.x)).toBeCloseTo(15 / 72, 6)
        }
      }
      const depths = barsDrawn(field, projection, 'diagonal').map((bar) =>
        projection.depth(bar.x, bar.y),
      )
      expect(depths).toEqual([...depths].sort((one, other) => other - one))
    }
  })

  test('its plates and names climb with it, and names that would touch are left out', () => {
    const { projection } = boxView(field.axes, SPATIAL_VIEW, [], true)
    const plates = floorOf(field, projection, 'diagonal')
    for (const [at, plate] of plates.entries()) {
      const next = plates[at + 1]
      if (next) {
        expect(next.front.y).toBeLessThan(plate.front.y)
      }
    }
    expect(namesOf(field, plates, 0.05).map((name) => name.text)).toEqual(['1', '2', '3', '4'])
    expect(namesOf(field, plates, 0.8).length).toBeLessThan(4)
  })

  test('a long row climbs less, so it rises no more than it is given', () => {
    const { projection } = boxView(field.axes, SPATIAL_VIEW, [], true)
    const feet = (one: typeof field) =>
      barsDrawn(one, projection, 'diagonal').map((bar) => projection.at(bar.x, bar.y, 0))
    const steep = feet(field)
    const length = (steep.at(-1)?.x ?? 0) - (steep[0]?.x ?? 0)
    const shallow = feet(climbing(field, length * 0.1, length))
    expect((shallow[0]?.y ?? 0) - (shallow.at(-1)?.y ?? 0)).toBeCloseTo(length * 0.1, 6)
    /* Given more room than it climbs, it keeps its own climb. */
    const kept = feet(climbing(field, length, length))
    expect((kept[0]?.y ?? 0) - (kept.at(-1)?.y ?? 0)).toBeCloseTo((length * 15) / 72, 6)
  })

  test('stands its bars as far apart across the page as a level row does', () => {
    const { projection } = boxView(field.axes, SPATIAL_VIEW, [], true)
    const across = (layout: 'diagonal' | 'row') =>
      barsDrawn(field, projection, layout).map((bar) => projection.at(bar.x, bar.y, 0).x)
    const level = across('row')
    for (const [at, x] of across('diagonal').entries()) {
      expect(x).toBeCloseTo(level[at] ?? 0, 6)
    }
  })
})

/* One call's bar filled the Usage pane's card, and forty-two were slivers.
   A row's bars keep one width: every bar is as wide on the page whatever the
   count, so the drawing's scale follows the bar, and a plot holds a count of
   them. */
describe('a row of one width', () => {
  test('every bar in a row is the same width on the page, as a share of its place', () => {
    for (const count of [1, 8, 42]) {
      const field = barsOf(
        Array.from({ length: count }, (_, at) => row(String(at + 1), (at % 5) + 1)),
        [0],
      )
      const { projection } = boxView(field.axes, SPATIAL_VIEW, [], true)
      const bars = barsDrawn(field, projection, 'diagonal')
      const width = widthOf(bars[0] as DrawnBar)
      for (const bar of bars) {
        expect(widthOf(bar)).toBeCloseTo(width, 9)
      }
      if (bars[1]) {
        const step =
          projection.at(bars[1].x, bars[1].y).x - projection.at(bars[0]?.x ?? 0, bars[0]?.y ?? 0).x
        expect(width / step).toBeCloseTo(0.6, 6)
      }
    }
  })

  test('a plot holds as many places as its width over a bar and its gap, and at least one', () => {
    /* A bar covers three fifths of its place: 18px bars take 30px each. */
    expect(rowFits(540, 18)).toBe(18)
    expect(rowFits(300, 18)).toBe(10)
    expect(rowFits(20, 18)).toBe(1)
  })

  test('a row of one stands no taller than its place and a quarter again, and a long row is not held', () => {
    const fall = (projection: ReturnType<typeof boxView>['projection']) =>
      Math.abs(projection.at(0, 0, 1).y - projection.at(0, 0, 0).y)
    const one = barsOf([row('1', 9)], [0])
    const { projection } = boxView(one.axes, SPATIAL_VIEW, [], true)
    const bars = barsDrawn(one, projection, 'diagonal')
    const times = tallestTimes(one, projection, bars)
    const place = widthOf(bars[0] as DrawnBar) / 0.6
    expect((bars[0]?.height ?? 0) * times * fall(projection)).toBeCloseTo(place * 1.25, 6)
    /* Eight places are ten times as long, so the same bar may stand far taller. */
    const eight = barsOf(
      Array.from({ length: 8 }, (_, at) => row(String(at + 1), at === 0 ? 9 : 3)),
      [0],
    )
    const long = boxView(eight.axes, SPATIAL_VIEW, [], true).projection
    const drawn = barsDrawn(eight, long, 'diagonal')
    const allowed = (drawn[0]?.height ?? 0) * tallestTimes(eight, long, drawn) * fall(long)
    expect(allowed).toBeCloseTo((8 * widthOf(drawn[0] as DrawnBar) * 1.25) / 0.6, 6)
  })

  test('a taller value axis stands every bar taller by as much, on the same floor', () => {
    const field = barsOf([row('1', 4), row('2', 6)], [0])
    const { projection } = boxView(field.axes, SPATIAL_VIEW, [], true)
    const once = barsDrawn(field, projection, 'diagonal')
    const twice = barsDrawn(heightened(field, 2), projection, 'diagonal')
    expect(twice[1]?.height).toBeCloseTo((once[1]?.height ?? 0) * 2, 9)
    expect(widthOf(twice[1] as DrawnBar)).toBeCloseTo(widthOf(once[1] as DrawnBar), 9)
  })
})

/* A week of runs with today lit, read as Switchyard draws it: neutral bars,
   one in the brand color, its value over it, the days under the row. */
describe('a lit bar, and a row with its floor', () => {
  const week = barsOf(
    [row('Mon', 59), row('Tue', 64), row('Wed', 61), row('Thu', 63)],
    [0],
    false,
    (at) => (at === 1 ? 'primary' : undefined),
  )

  test('a cell names its own tone, and the others name none', () => {
    expect(week.cells.map((cell) => cell.tone)).toEqual([
      undefined,
      'primary',
      undefined,
      undefined,
    ])
  })

  test('the floor has a plate for each place, wider than its bar, level across the row', () => {
    const { projection } = boxView(week.axes, SPATIAL_VIEW, [], true)
    const plates = floorOf(week, projection)
    expect(plates.map((plate) => plate.across)).toEqual([0, 1, 2, 3])
    const bars = barsDrawn(week, projection, 'row')
    const wide = (points: { x: number }[]) =>
      Math.max(...points.map((point) => point.x)) - Math.min(...points.map((point) => point.x))
    expect(wide(plates[0]?.corners ?? [])).toBeGreaterThan(
      wide((bars[0]?.corners ?? []).filter((_, at) => at % 2 === 0)),
    )
    for (const plate of plates) {
      expect(plate.front.y).toBeCloseTo(plates[0]?.front.y ?? 0, 6)
    }
  })

  test('each name stands under its plate, and the toned one carries its tone', () => {
    const { projection } = boxView(week.axes, SPATIAL_VIEW, [], true)
    const plates = floorOf(week, projection)
    const names = namesOf(week, plates, 0.05)
    expect(names.map((name) => name.text)).toEqual(['Mon', 'Tue', 'Wed', 'Thu'])
    expect(names[1]?.tone).toBe('primary')
    expect(names[0]?.y).toBeGreaterThan(plates[0]?.front.y ?? 0)
  })

  test('names that would touch are left out, the toned one kept first', () => {
    const { projection } = boxView(week.axes, SPATIAL_VIEW, [], true)
    const names = namesOf(week, floorOf(week, projection), 0.4)
    expect(names.length).toBeLessThan(4)
    expect(names.map((name) => name.text)).toContain('Tue')
    for (const [at, name] of names.entries()) {
      const next = names[at + 1]
      if (next) {
        expect(next.x - name.x).toBeGreaterThan(name.text.length * 0.4 * 0.58)
      }
    }
  })
})

describe('moving between two tables', () => {
  const at = (share: number, floor = false) => ({
    axes: share,
    floor: () => floor,
    share: () => share,
  })

  test('keys each bar by its category and its series, and grows a category in with its step', () => {
    const field = barsOf([row('Mon', 4, 6), row('Tue', 2, 3)], [0, 1])
    expect(new Set(barKeys(field)).size).toBe(4)
    expect(barItems(field).map((item) => item.step)).toEqual([0, 0, 1, 1])
  })

  test('with no table before, every bar grows from the floor, a stack as a whole', () => {
    const field = barsOf([row('Mon', 4, 6)], [0, 1], true)
    const half = barsBetween(undefined, field, at(0.5, true))
    expect(half.cells.map((cell) => [cell.from, cell.value])).toEqual([
      [0, 2],
      [2, 3],
    ])
    expect(half.axes).toBe(field.axes)
  })

  test('a bar both tables hold moves from its old value to its new one, and slides to its new place', () => {
    const from = barsOf([row('Mon', 4), row('Tue', 8)], [0])
    const to = barsOf([row('Sun', 1), row('Mon', 6), row('Tue', 8)], [0])
    const half = barsBetween(from, to, at(0.5))
    const monday = half.cells[1]
    expect(monday?.value).toBe(5)
    expect(monday?.across).toBe(0.5)
    /* Sunday is new, and grows from the floor where it stands. */
    expect(half.cells[0]?.value).toBe(0.5)
    expect(half.cells[0]?.across).toBe(0)
  })

  test('a bar the new table drops shrinks to the floor after the others, and then goes', () => {
    const from = barsOf([row('Mon', 4), row('Tue', 8)], [0])
    const to = barsOf([row('Mon', 4)], [0])
    const half = barsBetween(from, to, at(0.5))
    expect(half.cells).toHaveLength(2)
    expect(half.cells[1]?.label).toBe('Tue')
    expect(half.cells[1]?.value).toBe(4)
    expect(barsBetween(from, to, at(1)).cells).toHaveLength(1)
  })

  test("a bar moving to a dropped series' place moves to its color, and the dropped bar keeps its own", () => {
    const from = barsOf([row('Mon', 4, 6, 8)], [0, 1, 2])
    const to = barsOf([row('Mon', 4, 6, 8)], [0, 2])
    const half = barsBetween(from, to, at(0.5))
    const [first, moved, dropped] = half.cells
    expect(first?.wore).toBeUndefined()
    expect(moved?.depth).toBe(1)
    expect(moved?.wore).toEqual({ depth: 2, share: 0.5 })
    expect(dropped?.depth).toBe(1)
    expect(dropped?.wore).toBeUndefined()
    expect(barsBetween(from, to, at(1)).cells.every((cell) => cell.wore === undefined)).toBe(true)
  })

  test('the value axis eases to its new range, and writes only the ticks inside it', () => {
    const from = barsOf([row('Mon', 4)], [0])
    const to = barsOf([row('Mon', 40)], [0])
    const half = barsBetween(from, to, at(0.5))
    const [low, high] = half.axes.y.range
    expect(low).toBe(0)
    expect(high).toBeCloseTo((from.axes.y.range[1] + to.axes.y.range[1]) / 2, 9)
    expect(half.axes.y.ticks.every((tick) => tick <= high)).toBe(true)
  })

  test('a field drawn between two moves on from where it is, keeping its cells known', () => {
    const one = barsOf([row('Mon', 4)], [0])
    const two = barsOf([row('Mon', 8), row('Tue', 2)], [0])
    const three = barsOf([row('Mon', 0)], [0])
    const half = barsBetween(one, two, at(0.5))
    const next = barsBetween(half, three, at(0.5))
    expect(next.cells[0]?.value).toBe(3)
    /* Tuesday was growing, and shrinks from where it had got to. */
    expect(next.cells[1]?.label).toBe('Tue')
    expect(next.cells[1]?.value).toBeCloseTo(0.5, 9)
  })

  test('a growing bar stands from the floor at its share of its height', () => {
    const field = barsOf([row('1', 4, 6)], [0, 1], true)
    const { projection } = boxView(field.axes, SPATIAL_VIEW, [], true)
    const full = barsDrawn(field, projection, 'row')
    const half = barsDrawn(field, projection, 'row', () => 0.5)
    expect(half[1]?.height).toBeCloseTo((full[1]?.height ?? 0) / 2, 6)
    expect(half[1]?.base).toBeCloseTo(((full[1]?.base ?? 0) + (full[0]?.base ?? 0)) / 2, 6)
  })
})

/* A list spread into one call throws past an engine's limit. */
test('a long table is not passed as arguments', async () => {
  const many = Array.from({ length: 400 }, (_, at) => row(String(at), at))
  let times = 0
  const most = await mostArguments(() => {
    const field = barsOf(many, [0])
    const { projection } = boxView(field.axes, SPATIAL_VIEW)
    times = tallestTimes(field, projection, barsDrawn(field, projection))
  })
  expect(Number.isFinite(times)).toBe(true)
  expect(most).toBeLessThan(100)
})
