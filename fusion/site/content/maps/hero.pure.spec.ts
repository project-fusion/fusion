import { describe, expect, test } from 'bun:test'
import { cameraOf, worldOf } from '@fusion.dev/helix-map/snapshot'
import { trimmed } from '../../utils/map-snapshot/trimmed'
import { cameraFor } from '../../utils/map-view/map-view'
import { HERO_VIEWS, type HeroLayout, PLACES, trimOf } from './hero'

/** The hero at a window's size, as `maps.module.css` lays it out. */
const laid = (width: number, height: number) => {
  const layout: HeroLayout = width <= 768 ? 'narrow' : width < 1280 ? 'middle' : 'wide'
  /* The page's type grows with a window past 1440, from 16 pixels to 20. */
  const rem = Math.min(Math.max(16, 16 + (width - 1440) * 0.0036), 20)
  const tall = Math.min(
    ...(layout === 'narrow' ? [height * 0.62, 32 * rem] : [height * 0.84, 50 * rem]),
  )
  const inset = Math.min(Math.max(width * 0.06, 1.5 * rem), 7 * rem)
  const start = Math.max(0, (width - 90 * rem) / 2 - inset)
  const words = layout === 'narrow' ? 0 : start + Math.min(48 * rem, width * 0.52)
  /* The map ends above its credit, a line of 1.75rem. */
  return { anchor: (words + width) / 2, height: tall - 1.75 * rem, layout, width, words }
}

/** Half of a marker's width, and a few pixels of air. */
const MARKER = 20

/** The bar over the map's foot, and the room under it. */
const BAR = 100

/** The frame's own controls, over the map's top corner. */
const CONTROLS = 60

describe('the hero cameras', () => {
  test.each([
    [360, 640],
    [390, 844],
    [430, 932],
    [768, 1024],
    [820, 1180],
    [1024, 768],
    [1024, 1366],
    [1279, 900],
    [1280, 720],
    [1280, 1000],
    [1440, 900],
    [1728, 1000],
    [1920, 1080],
    [2560, 1300],
  ])('keep every place clear of the words and the bar at %d by %d', (width, height) => {
    const page = laid(width, height)
    const { view } = HERO_VIEWS[page.layout]
    const camera = cameraOf(view)
    const scale = page.height / view.height
    for (const place of PLACES) {
      const [x, y] = camera.toScreen(worldOf(place, camera.size)) ?? [Number.NaN, Number.NaN]
      const across = page.anchor + (x - view.width / 2) * scale
      const down = y * scale
      expect(across).toBeGreaterThan(page.words + MARKER)
      expect(across).toBeLessThan(width - MARKER)
      expect(down).toBeGreaterThan(CONTROLS)
      expect(down).toBeLessThan(page.height - (page.layout === 'narrow' ? MARKER : BAR + MARKER))
    }
  })

  test.each([
    [390, 664],
    [768, 1024],
    [1024, 768],
    [1279, 800],
    [1440, 700],
    [1920, 800],
    [2560, 900],
    [2560, 1300],
  ])('are drawn past what the page shows at %d by %d', (width, height) => {
    const page = laid(width, height)
    const { reach, view } = HERO_VIEWS[page.layout]
    const scale = page.height / view.height
    expect(page.anchor + reach.right * scale).toBeGreaterThanOrEqual(width)
    /* Behind the words the page's own ground covers the map. */
    expect(page.anchor - reach.left * scale).toBeLessThanOrEqual(
      page.layout === 'narrow' ? 0 : width * 0.26,
    )
  })

  test('are as wide as the farther side needs', () => {
    for (const { reach, view } of Object.values(HERO_VIEWS)) {
      expect(view.width).toBe(2 * Math.max(reach.left, reach.right))
    }
  })
})

describe('the wide camera', () => {
  test.each([600, 900, 1400])('reads one level of tiles at a window %d tall', (height) => {
    const { view } = HERO_VIEWS.wide
    const box = laid(1440, height)
    expect(Math.floor(cameraFor(view, box, box.anchor).zoom)).toBe(Math.floor(view.zoom))
  })
})

describe('cameraFor', () => {
  const { view } = HERO_VIEWS.wide

  test('is the view itself in a box of its height about its middle', () => {
    expect(cameraFor(view, { height: view.height, width: 1000 }, 500)).toEqual({
      center: [view.center.lng, view.center.lat],
      padding: { bottom: 0, left: 0, right: 0, top: 0 },
      pitch: 45,
      zoom: view.zoom,
    })
  })

  test('zooms by one where the box is twice as tall', () => {
    expect(cameraFor(view, { height: view.height * 2, width: 1000 }, 500).zoom).toBeCloseTo(
      view.zoom + 1,
    )
  })

  test('pads the side the anchor is away from, so its middle is the anchor', () => {
    const { padding } = cameraFor(view, { height: 700, width: 1000 }, 760)
    expect((padding.left + 1000 - padding.right) / 2).toBe(760)
    expect(padding.right).toBe(0)
  })
})

describe('trimmed', () => {
  const picture = (style: string, d: string): string =>
    `<svg><path style="${style}" d="${d}"/></svg>`
  const only = { from: 100, least: 24, to: 300 }

  test('leaves out what is wholly to one side, and keeps what crosses in', () => {
    const drawn = trimmed(
      picture('stroke-width:2px', 'M10 10l50 0M60 10l50 0M200 10l50 0M290 10l50 0M310 10l50 0'),
      only,
    )
    expect(drawn).toBe(picture('stroke-width:2px', 'M60 10l50 0M200 10l50 0M290 10l50 0'))
  })

  test('leaves out small ground and short hairlines, and keeps a short piece of a road', () => {
    const shapes = 'M150 10l10 -10M150 10l30 -10'
    expect(trimmed(picture('stroke-width:0.6px', shapes), only)).toContain('d="M150 10l30 -10"')
    expect(trimmed(picture('fill:red', 'M150 10l10 10l-10 0zM150 10l40 40l-9 0z'), only)).toContain(
      'd="M150 10l40 40l-9 0z"',
    )
    expect(trimmed(picture('stroke-width:2px', shapes), only)).toContain(shapes)
  })

  test('says what of a layout is seen, in the picture’s own pixels', () => {
    expect(trimOf(HERO_VIEWS.wide)).toEqual({ from: 0, least: 24, to: 2000 })
  })
})
