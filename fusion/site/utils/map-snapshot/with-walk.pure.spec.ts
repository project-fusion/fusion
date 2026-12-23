import { describe, expect, test } from 'bun:test'
import { cameraOf, worldOf } from '@fusion.dev/helix-map/snapshot'
import { HERO_VIEWS } from '../../content/maps/hero'
import { WALK } from '../../content/maps/routes'
import { walkOn, withWalk } from './with-walk'

const { view } = HERO_VIEWS.wide

describe('walkOn', () => {
  test('keeps every point, and meets itself where it is cut', () => {
    const [behind, ahead] = walkOn(view, WALK.path, 0.35)
    /* The cut is in both. */
    expect(behind.length + ahead.length).toBe(WALK.path.length + 2)
    expect(behind.at(-1)).toEqual(ahead[0] as [number, number])
  })

  test('puts a point where the camera does', () => {
    const camera = cameraOf(view)
    const [lat, lng] = WALK.path[0] ?? [0, 0]
    expect(walkOn(view, WALK.path, 0.35)[0][0]).toEqual(
      camera.toScreen(worldOf({ lat, lng }, camera.size)) as [number, number],
    )
  })

  test('cuts a straight walk where its share of the way ends', () => {
    const flat = { ...view, pitch: 0 }
    const [[from, cut] = [], [, to] = []] = walkOn(
      flat,
      [
        [30.27, -97.76],
        [30.27, -97.74],
      ],
      0.25,
    )
    expect(((cut?.[0] ?? 0) - (from?.[0] ?? 0)) / ((to?.[0] ?? 0) - (from?.[0] ?? 0))).toBeCloseTo(
      0.25,
    )
  })
})

describe('withWalk', () => {
  test('draws the walk over the streets, in the theme’s own tokens', () => {
    const drawn = withWalk('<div><svg><path id="street"/></svg></div>', view, WALK.path, 0.35)
    expect(drawn).toStartWith('<div><svg><path id="street"/><path data-walk="behind"')
    expect(drawn).toEndWith('</svg></div>')
    expect(drawn.match(/data-walk="ahead"/g)).toHaveLength(2)
    expect(drawn).toContain('stroke:var(--helix-color-primary)')
    expect(drawn).not.toContain('NaN')
    /* Little beside the streets, which are about 100 KB. */
    expect(drawn.length).toBeLessThan(4000)
  })
})
