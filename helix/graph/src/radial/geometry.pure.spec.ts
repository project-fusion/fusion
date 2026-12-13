import { describe, expect, test } from 'bun:test'
import { bowFrom, HUB, INNER, OUTER, RING, radialLayout } from './geometry.js'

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
    /* Cortex second of four, so its hub sits level, to the right. */
    const { places } = radialLayout(notes, ['Helix', 'Cortex', 'Docs', 'Site'])
    const [a, b, c] = ['a', 'b', 'c'].map((id) => places.get(id) ?? { x: 0, y: 0 })
    expect(distance(a as never)).toBeCloseTo(OUTER * RING)
    expect(distance(b as never)).toBeCloseTo(OUTER * RING)
    expect(b?.y).toBeCloseTo(0)
    /* The outer two sit either side of the hub's bearing. */
    expect(Math.sign(a?.y ?? 0)).toBe(-Math.sign(c?.y ?? 0))
  })

  test('splits an upright hub’s notes either side of its spoke, with an odd last one further out', () => {
    const { hubs, places } = radialLayout(notes, ['Cortex', 'Helix'])
    const hub = hubs.get('Cortex') ?? { x: 0, y: 0 }
    const [a, b, c] = ['a', 'b', 'c'].map((id) => places.get(id) ?? { x: 0, y: 0 })
    /* A pair, level, either side; the third further out, to the end side, so it is named beside its dot. */
    expect(a?.y).toBeCloseTo(b?.y ?? 0)
    expect(Math.sign((a?.x ?? 0) - hub.x)).toBe(-Math.sign((b?.x ?? 0) - hub.x))
    expect(c?.x ?? 0).toBeGreaterThan(hub.x)
    expect(c?.y).toBeCloseTo(-OUTER * RING)
    expect(a?.y ?? 0).toBeGreaterThan(c?.y ?? 0)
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
