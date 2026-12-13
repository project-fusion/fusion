import { describe, expect, test } from 'bun:test'
import { bowFrom, HUB, INNER, OUTER, RING, radialLayout, stack } from './geometry.js'

const distance = (point: { x: number; y: number }): number => Math.hypot(point.x, point.y)

describe('radialLayout', () => {
  const notes = [
    { group: 'Cortex', id: 'a' },
    { group: 'Cortex', id: 'b' },
    { group: 'Cortex', id: 'c' },
    { group: 'Helix', id: 'd' },
    { group: 'Company', id: 'e' },
    { id: 'f' },
  ]

  test('puts each group’s hub on the inner ring, the first straight up, in the order given', () => {
    const { hubs } = radialLayout(notes, ['Cortex', 'Helix'])
    const cortex = hubs.get('Cortex')
    const helix = hubs.get('Helix')
    expect(distance(cortex ?? { x: 0, y: 0 })).toBeCloseTo(HUB * RING)
    expect(cortex?.x).toBeCloseTo(0)
    expect(cortex?.y).toBeCloseTo(-HUB * RING)
    /* Two groups face each other across the ring. */
    expect(helix?.y).toBeCloseTo(HUB * RING)
  })

  test('fans a small group’s notes out from its hub on one arc, the middle one straight out', () => {
    const { places } = radialLayout(notes, ['Cortex', 'Helix'])
    const [a, b, c] = ['a', 'b', 'c'].map((id) => places.get(id) ?? { x: 0, y: 0 })
    expect(distance(a as never)).toBeCloseTo(((INNER + OUTER) / 2) * RING)
    expect(distance(b as never)).toBeCloseTo(((INNER + OUTER) / 2) * RING)
    expect(b?.x).toBeCloseTo(0)
    /* The outer two sit either side of the hub's bearing. */
    expect(Math.sign(a?.x ?? 0)).toBe(-Math.sign(c?.x ?? 0))
  })

  test('puts the center group in the middle, with every note that has no group', () => {
    const { hubs, places } = radialLayout(notes, ['Company', 'Cortex', 'Helix'], 'Company')
    expect(hubs.get('Company')).toEqual({ angle: 0, x: 0, y: 0 })
    /* A few flank the middle hub, one each side, level with it. */
    const e = places.get('e') ?? { x: 99, y: 99 }
    const f = places.get('f') ?? { x: 99, y: 99 }
    expect(distance(e)).toBeLessThan(0.5 * RING)
    expect(distance(f)).toBeLessThan(0.5 * RING)
    expect(Math.sign(e.x)).toBe(-Math.sign(f.x))
    expect(Math.abs(e.y)).toBeLessThan(0.1 * RING)
    /* The center group takes no place on the ring, so the other two still face each other. */
    expect(hubs.get('Helix')?.y).toBeCloseTo(HUB * RING)
  })

  test('alternates a large group’s fan between two rows', () => {
    const many = Array.from({ length: 8 }, (_, index) => ({ group: 'Big', id: `n${index}` }))
    const { places } = radialLayout(many, ['Big'])
    expect(distance(places.get('n0') ?? { x: 0, y: 0 })).toBeCloseTo(INNER * RING)
    expect(distance(places.get('n1') ?? { x: 0, y: 0 })).toBeCloseTo(OUTER * RING)
  })

  test('opens a large group’s fan no wider than its widest', () => {
    const many = Array.from({ length: 30 }, (_, index) => ({ group: 'Big', id: `n${index}` }))
    const { places } = radialLayout(many, ['Big'])
    const first = places.get('n0') ?? { x: 0, y: 0 }
    const last = places.get('n29') ?? { x: 0, y: 0 }
    const angle = (point: { x: number; y: number }): number => Math.atan2(point.y, point.x)
    expect(Math.abs(angle(last) - angle(first))).toBeLessThanOrEqual(0.56 + 1e-9)
  })
})

describe('bowFrom', () => {
  test('bends a link away from the hub it would otherwise run through', () => {
    const hub = { x: 0, y: 0 }
    const bend = bowFrom({ x: -2, y: 0.1 }, { x: 2, y: 0.1 }, hub, 1)
    /* The middle of the link is just below the hub, so the curve bows further down. */
    expect(bend.y).toBeGreaterThan(0.1)
  })

  test('never bows by more than a third of the link’s length', () => {
    const bend = bowFrom({ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0.0001 }, 100)
    expect(Math.abs(bend.y)).toBeLessThanOrEqual(0.7 + 1e-9)
  })
})

describe('stack', () => {
  test('keeps each name level with its note where there is room', () => {
    const at = stack(
      [
        { height: 10, id: 'a', y: 20 },
        { height: 10, id: 'b', y: 60 },
      ],
      0,
      100,
      4,
    )
    expect(at.get('a')).toBe(15)
    expect(at.get('b')).toBe(55)
  })

  test('pushes a name down past the one above, in the order of the notes', () => {
    const at = stack(
      [
        { height: 10, id: 'b', y: 22 },
        { height: 10, id: 'a', y: 20 },
      ],
      0,
      100,
      4,
    )
    expect(at.get('a')).toBe(15)
    expect(at.get('b')).toBe(29)
  })

  test('pulls the column back up where it runs past the bottom', () => {
    const at = stack(
      [
        { height: 10, id: 'a', y: 40 },
        { height: 10, id: 'b', y: 95 },
      ],
      0,
      100,
      4,
    )
    expect((at.get('b') ?? 0) + 10).toBeLessThanOrEqual(100)
    expect(at.get('a')).toBe(35)
  })
})
