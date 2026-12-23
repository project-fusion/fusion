import { describe, expect, test } from 'bun:test'
import { cameraOf, worldOf } from '@fusion.dev/helix-map/snapshot'
import { PLACES } from './hero'
import { WALK_VIEWS, walkLayoutFor } from './walk'

/** Half of a marker's width, and a few pixels of air. */
const MARKER = 20

/** The frame's own controls, down the map's end edge from its top corner. */
const CONTROLS = { height: 210, width: 56 }

describe("the home page's map", () => {
  test.each([
    [272, 480],
    [327, 480],
    [342, 480],
    [382, 480],
    [559, 480],
    [560, 520],
    [604, 520],
    [896, 520],
  ])('opens with every place clear of its edges and its controls at %d by %d', (width, height) => {
    const view = WALK_VIEWS[walkLayoutFor(width)]
    expect(width).toBeLessThanOrEqual(view.width)
    const camera = cameraOf(view)
    for (const place of PLACES) {
      const [x, y] = camera.toScreen(worldOf(place, camera.size)) ?? [Number.NaN, Number.NaN]
      const across = x - view.width / 2 + width / 2
      const down = y - view.height / 2 + height / 2
      expect(across).toBeGreaterThan(MARKER)
      expect(across).toBeLessThan(
        width - MARKER - (down < CONTROLS.height + MARKER ? CONTROLS.width : 0),
      )
      expect(down).toBeGreaterThan(MARKER)
      expect(down).toBeLessThan(height - MARKER)
    }
  })
})
