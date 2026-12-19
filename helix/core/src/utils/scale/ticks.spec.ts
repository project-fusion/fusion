import { describe, expect, test } from 'bun:test'
import { boundedDomain, headroom, ticks } from './ticks.js'

describe('ticks', () => {
  test('lands on numbers a reader would have picked', () => {
    expect(ticks([0, 1000])).toEqual([0, 200, 400, 600, 800, 1000])
    expect(ticks([0, 12])).toEqual([0, 2, 4, 6, 8, 10, 12])
  })

  /* The count is a target. Forcing it would mean forcing the step, which is the
     thing worth keeping round, so both of the above overshoot five and neither
     is a bug. */
  test('the count is a target and the step is what is kept round', () => {
    expect(ticks([0, 1000], 5)).toHaveLength(6)
    expect(ticks([0, 1000], 2)).toEqual([0, 500, 1000])
  })

  test('anchors to the number line, not to where the data starts', () => {
    /* 1180 to 1410 steps by 50 from 1200, not by 46 from 1180. Two charts over
       different ranges then rule at the same levels and can be compared. */
    expect(ticks([1180, 1410])).toEqual([1200, 1250, 1300, 1350, 1400])
  })

  test('drops what falls outside rather than clamping it', () => {
    expect(ticks([3, 17]).every((one) => one >= 3 && one <= 17)).toBe(true)
  })

  test('a flat domain has one level, its own value', () => {
    /* A flat series is drawn halfway up, and the axis beside it was empty.
       Its value is the number a reader reads it against. */
    expect(ticks([7, 7])).toEqual([7])
    expect(ticks([0, 0])).toEqual([0])
    expect(ticks([-3.5, -3.5])).toEqual([-3.5])
    expect(ticks(headroom([7, 7]))).toEqual([7])
  })

  test('a domain the wrong way round or not finite has no levels', () => {
    expect(ticks([8, 7])).toEqual([])
    expect(ticks([0, Number.NaN])).toEqual([])
    expect(ticks([0, Number.POSITIVE_INFINITY])).toEqual([])
  })

  /* Each of these counted the same step forever: past 2^53 adding one to the
     count of steps changes nothing, and the page hung. */
  test('a span finer than a double can count returns its ends instead of hanging', () => {
    expect(ticks([1e15, 1e15 + 0.125])).toEqual([1e15, 1e15 + 0.125])
    expect(ticks([1e16, 1e16 + 2])).toEqual([1e16, 1e16 + 2])
    expect(ticks([1e14, 1e14 + 0.01])).toEqual([1e14, 1e14 + 0.01])
    expect(ticks([1e12, 1e12 + 0.001])).toEqual([1e12, 1e12 + 0.001])
    expect(ticks([-1e16 - 2, -1e16])).toEqual([-1e16 - 2, -1e16])
  })

  test('large numbers with a span that still resolves step evenly', () => {
    const found = ticks([1e12, 1e12 + 1000])
    expect(found).toEqual([1e12, 1e12 + 200, 1e12 + 400, 1e12 + 600, 1e12 + 800, 1e12 + 1000])
    const steps = ticks([1e9, 1e9 + 0.01]).map((one, index, all) => one - (all[index - 1] ?? one))
    expect(new Set(steps.slice(1).map((one) => one.toFixed(6))).size).toBe(1)
  })

  test('no count gives more than a thousand levels', () => {
    expect(ticks([0, 1], 1e9).length).toBeLessThanOrEqual(1000)
    expect(ticks([0, 1e-300])).toHaveLength(6)
  })

  test('the tenths are tenths, not floating point', () => {
    expect(ticks([0, 1])).toEqual(
      [0, 0.2, 0.4, 0.6000000000000001, 0.8, 1].map((n) => Number(n.toFixed(1))),
    )
    expect(ticks([0, 1]).some((one) => String(one).length > 3)).toBe(false)
  })

  test('negatives cross zero without a gap', () => {
    expect(ticks([-40, 40])).toContain(0)
  })

  test('a top on a level keeps its rule, which summed steps lost', () => {
    expect(ticks([0, 1.2])).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1, 1.2])
  })
})

describe('headroom', () => {
  test('raises the top to a level clear of the highest reading', () => {
    /* 1,410 was drawn on the top edge with 1,400 the highest rule under it. */
    expect(headroom([1180, 1410])).toEqual([1150, 1450])
    expect(ticks(headroom([1180, 1410])).at(-1)).toBe(1450)
  })

  test('lowers the floor to a level clear of the lowest reading', () => {
    /* 1,180 was drawn on the bottom edge with 1,200 the lowest rule over it,
       and a diverging bar of -14,000 ran past the last rule, -10,000. */
    expect(ticks(headroom([1180, 1410]))[0]).toBe(1150)
    const [floor] = headroom([-14_000, 12_000])
    expect(floor).toBeLessThan(-14_000)
    expect(ticks(headroom([-14_000, 12_000]))[0]).toBe(floor)
    /* And no further than the next level: a twentieth of the span took it to
       -20,000, a third of the plot under the lowest bar. */
    expect(headroom([-14_000, 12_000])).toEqual([-15_000, 15_000])
  })

  test('a floor of zero stays, and a floor above zero is lowered no further than zero', () => {
    expect(headroom([0, 1000])[0]).toBe(0)
    expect(headroom([3, 100])[0]).toBe(0)
  })

  test('a peak exactly on a level takes the next one', () => {
    expect(headroom([0, 1000])).toEqual([0, 1200])
  })

  test('works the step out again when raising the top widens it', () => {
    /* 0 to 147 rules every 20 and 0 to 160 every 50, so 160 would be off the
       scale. 150 is on it. */
    expect(headroom([0, 140])).toEqual([0, 150])
    expect(ticks(headroom([0, 140])).at(-1)).toBe(150)
  })

  test('tenths stay tenths', () => {
    expect(headroom([0, 0.93])).toEqual([0, 1])
  })

  test('a top at zero stays, and a flat domain is left alone', () => {
    expect(headroom([-40, 0])).toEqual([-50, 0])
    expect(headroom([7, 7])).toEqual([7, 7])
  })

  test('fewer levels asked for round to a coarser step', () => {
    expect(headroom([0, 140], 2)).toEqual([0, 200])
    expect(ticks(headroom([0, 140], 2), 2)).toEqual([0, 100, 200])
  })

  test('a span finer than a double can count comes back', () => {
    const [low, high] = headroom([1e16, 1e16 + 2])
    expect(low).toBeLessThanOrEqual(1e16)
    expect(high).toBeGreaterThanOrEqual(1e16 + 2)
  })
})

/* `min` and `max` pin a value axis, so several charts share one scale. The
   padding stays the default, and an end that is set is kept exactly. */
describe('boundedDomain', () => {
  const pad = (span: [number, number]): [number, number] => headroom(span)

  test('pads the data where neither end is set', () => {
    expect(boundedDomain([1180, 1410], undefined, undefined, pad)).toEqual([1150, 1450])
  })

  test('keeps a set end exactly, and pads the other from it', () => {
    expect(boundedDomain([600, 1800], 0, undefined, pad)).toEqual([0, 2000])
    expect(boundedDomain([600, 1800], undefined, 1500, pad)[1]).toBe(1500)
    expect(boundedDomain([600, 1800], 0, 1500, pad)).toEqual([0, 1500])
  })

  test('takes no range from a min at or above the max', () => {
    expect(boundedDomain([1180, 1410], 10, 10, pad)).toEqual([1150, 1450])
    expect(boundedDomain([1180, 1410], Number.NaN, undefined, pad)).toEqual([1150, 1450])
  })
})
