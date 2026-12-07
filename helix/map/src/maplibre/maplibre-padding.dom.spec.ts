import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { MapLibreMap } from './maplibre-driver.js'

/* The camera's padding as MapLibre holds it: changed without moving anything
   on screen, and a fit's own padding added to it. */

let maplibre: typeof import('./maplibre-driver.js')

beforeAll(async () => {
  registerDom()
  maplibre = await import('./maplibre-driver.js')
})

type Box = { bottom: number; left: number; right: number; top: number }

/**
 * A camera with a flat projection, a hundred pixels a degree, whose center
 * sits at the middle of its padded box as MapLibre's does.
 */
const camera = () => {
  const width = 800
  const height = 600
  const state = {
    center: { lat: 30, lng: -97 },
    fits: [] as unknown[],
    padding: { bottom: 0, left: 0, right: 0, top: 0 } as Box,
  }
  const middle = () => ({
    x: state.padding.left + (width - state.padding.left - state.padding.right) / 2,
    y: state.padding.top + (height - state.padding.top - state.padding.bottom) / 2,
  })
  const project = (lng: number, lat: number) => ({
    x: middle().x + (lng - state.center.lng) * 100,
    y: middle().y - (lat - state.center.lat) * 100,
  })
  const map = {
    fitBounds: (_bounds: unknown, options: unknown) => {
      state.fits.push(options)
    },
    getCanvas: () => ({ clientHeight: height, clientWidth: width }),
    getPadding: () => state.padding,
    jumpTo: ({ center, padding }: { center?: [number, number]; padding?: Box }) => {
      if (padding) {
        state.padding = padding
      }
      if (center) {
        state.center = { lat: center[1], lng: center[0] }
      }
    },
    unproject: ([x, y]: [number, number]) => ({
      lat: state.center.lat - (y - middle().y) / 100,
      lng: state.center.lng + (x - middle().x) / 100,
    }),
  } as unknown as MapLibreMap
  return { map, project, state }
}

describe('mapLibreDriver, camera padding', () => {
  test('a padding change leaves every place under the pixel it was under', () => {
    const { map, project } = camera()
    const driver = maplibre.mapLibreDriver(map)
    const before = [project(-97.5, 30.2), project(-96.8, 29.7)]
    driver.padding?.({ bottom: 40, left: 220, right: 0, top: 60 })
    const after = [project(-97.5, 30.2), project(-96.8, 29.7)]
    for (const [at, one] of before.entries()) {
      expect(after[at]?.x).toBeCloseTo(one.x, 6)
      expect(after[at]?.y).toBeCloseTo(one.y, 6)
    }
  })

  test('reads the padding back as four edges', () => {
    const { map } = camera()
    const driver = maplibre.mapLibreDriver(map)
    driver.padding?.({ bottom: 1, left: 2, right: 3, top: 4 })
    expect(driver.getPadding?.()).toEqual({ bottom: 1, left: 2, right: 3, top: 4 })
  })

  test("a fit's padding is added to the camera's, said outright", () => {
    const { map, state } = camera()
    maplibre
      .mapLibreDriver(map)
      .fit?.({ northEast: { lat: 1, lng: 1 }, southWest: { lat: 0, lng: 0 } }, 48, null)
    expect(state.fits).toEqual([{ absolutePadding: false, animate: false, padding: 48 }])
  })
})
