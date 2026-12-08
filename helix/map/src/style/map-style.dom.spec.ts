import { describe, expect, test } from 'bun:test'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { MAP_LANDMARKS, mapLibreStyle } from './map-style.js'
import { contrast, parseColor } from './oklab.js'
import { FUSION_TILES, OPENFREEMAP_TILES } from './tiles.js'

const LIGHT = {
  foreground: '#111111',
  info: '#1d6fd8',
  primary: '#7c3aed',
  success: '#2f8a3b',
  surface: '#f7f7f7',
}
const DARK = {
  foreground: '#f2f2f2',
  info: '#5aa0f2',
  primary: '#a78bfa',
  success: '#5fbf6c',
  surface: '#161616',
}

/** How light a paint is, which is all the direction of a mix needs. */
const lightness = (value: unknown): number => {
  const rgb = parseColor(String(value))
  if (!rgb) {
    throw new Error(`not a color: ${String(value)}`)
  }
  return 0.2126 * rgb.red + 0.7152 * rgb.green + 0.0722 * rgb.blue
}

const paint = (style: ReturnType<typeof mapLibreStyle>, id: string, key: string): unknown =>
  (style.layers.find((layer) => layer.id === id)?.paint as Record<string, unknown> | undefined)?.[
    key
  ]

describe('mapLibreStyle', () => {
  test('writes a style MapLibre accepts, in either theme', () => {
    for (const colors of [LIGHT, DARK]) {
      expect(validateStyleMin(mapLibreStyle(colors) as never)).toEqual([])
    }
  })

  test('draws a globe by default, and the style is one MapLibre accepts', () => {
    for (const style of [mapLibreStyle(LIGHT), mapLibreStyle(LIGHT, { globe: true })]) {
      expect(style.projection).toEqual({ type: 'globe' })
      expect(style.sky?.['atmosphere-blend']).toBeDefined()
      expect(validateStyleMin(style as never)).toEqual([])
    }
  })

  test('asked for no landmarks, it draws none and carries no icon for one', () => {
    const style = mapLibreStyle(LIGHT, { landmarks: false })
    expect(style.layers.filter((layer) => String(layer.id).startsWith('label-landmark'))).toEqual(
      [],
    )
    expect(
      Object.keys(style.metadata['helix:images']).filter((id) => id.startsWith('helix-landmark-')),
    ).toEqual([])
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('asked for some kinds of landmark, it draws those and no others', () => {
    const style = mapLibreStyle(LIGHT, { landmarks: ['nature', 'food'] })
    const filterOf = (id: string): string =>
      JSON.stringify(style.layers.find((layer) => layer.id === id)?.filter)
    expect(filterOf('label-landmark')).toContain('park')
    expect(filterOf('label-landmark')).not.toContain('museum')
    expect(filterOf('label-landmark-everyday')).toContain('restaurant')
    expect(filterOf('label-landmark-everyday')).not.toContain('shop')
    const kinds = Object.keys(style.metadata['helix:images'])
      .filter((id) => id.startsWith('helix-landmark-'))
      .map((id) => id.split('-')[2])
    expect(kinds.sort()).toEqual(['food', 'nature'])
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('a list of kinds with nothing everyday leaves the everyday layer out', () => {
    const style = mapLibreStyle(LIGHT, { landmarks: ['transit'] })
    expect(style.layers.some((layer) => layer.id === 'label-landmark')).toBe(true)
    expect(style.layers.some((layer) => layer.id === 'label-landmark-everyday')).toBe(false)
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('by default, and asked for all of them, it draws every kind', () => {
    for (const landmarks of [undefined, true, MAP_LANDMARKS] as const) {
      const style = mapLibreStyle(LIGHT, landmarks === undefined ? {} : { landmarks })
      const kinds = Object.keys(style.metadata['helix:images']).filter((id) =>
        id.startsWith('helix-landmark-'),
      )
      expect(kinds).toHaveLength(MAP_LANDMARKS.length)
    }
  })

  test('asked for a flat map, it draws no globe and no sky', () => {
    const style = mapLibreStyle(LIGHT, { globe: false })
    expect(style.projection).toBeUndefined()
    expect(style.sky).toBeUndefined()
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('given a typeface, labels are drawn from it in the page, with no glyphs to fetch', () => {
    const style = mapLibreStyle(LIGHT, { font: 'Geist' })
    expect(style.glyphs).toBeUndefined()
    const fonts = style.layers
      .map((layer) => (layer.layout as Record<string, unknown> | undefined)?.['text-font'])
      .filter(Boolean)
    expect(fonts).toContainEqual(['Geist'])
    expect(fonts).toContainEqual(['Geist Bold', 'Geist'])
    expect(fonts).toContainEqual(['Geist Italic', 'Geist'])
    expect(validateStyleMin(style as never)).toEqual([])
    expect(mapLibreStyle(LIGHT).glyphs).toContain('openfreemap')
  })

  test('landmarks and highway signs name images the style describes, and neighborhoods are in capitals', () => {
    const style = mapLibreStyle(LIGHT)
    const images = style.metadata['helix:images']
    const layoutOf = (id: string): Record<string, unknown> =>
      (style.layers.find((layer) => layer.id === id)?.layout ?? {}) as Record<string, unknown>
    const named = JSON.stringify(layoutOf('label-landmark')['icon-image'])
    const ids = Object.keys(images).filter((id) => id.startsWith('helix-landmark-'))
    expect(ids.length).toBeGreaterThan(5)
    for (const id of ids) {
      expect(named).toContain(id)
      expect(images[id]).toMatchObject({ kind: 'landmark' })
    }
    const interstate = Object.keys(images).find(
      (id) => id.startsWith('helix-sign-') && id.endsWith('-interstate'),
    )
    expect(images[interstate ?? '']).toMatchObject({ design: 'interstate', kind: 'sign' })
    const shield = JSON.stringify(layoutOf('label-shield')['icon-image'])
    expect(shield).toContain('"|",["get","ref"]')
    expect(shield).toContain(interstate?.replace(/interstate$/, '') ?? 'none')
    expect(layoutOf('label-neighbourhood')['text-transform']).toBe('uppercase')
  })

  /* MapLibre keeps an image it has, and a restyle's diff keeps them all, so a
     name that left out part of the drawing kept the old theme's ring on a
     dark map, and the old face on the signs. */
  test('names each image by everything it draws, so a new theme or face draws new ones', () => {
    const light = Object.keys(mapLibreStyle(LIGHT).metadata['helix:images'])
    const dark = Object.keys(mapLibreStyle(DARK).metadata['helix:images'])
    const faced = Object.keys(mapLibreStyle(LIGHT, { font: 'Geist' }).metadata['helix:images'])
    const landmarks = (ids: string[]): string[] =>
      ids.filter((id) => id.startsWith('helix-landmark-'))
    const signs = (ids: string[]): string[] => ids.filter((id) => id.startsWith('helix-sign-'))
    expect(landmarks(light).some((id) => landmarks(dark).includes(id))).toBe(false)
    expect(signs(light).some((id) => signs(faced).includes(id))).toBe(false)
  })

  test('draws on the land, reads its tiles from Fusion with OpenFreeMap as their fallback, and its type from OpenFreeMap', () => {
    const style = mapLibreStyle(LIGHT)
    expect(style.layers[0]).toMatchObject({ id: 'land', type: 'background' })
    expect(paint(style, 'land', 'background-color')).toBe('rgb(247, 247, 247)')
    expect(style.sources.openmaptiles).toEqual({
      type: 'vector',
      url: 'https://tiles.fusion.dev/basemap/2026-11-22.json',
    })
    expect(FUSION_TILES).toBe('https://tiles.fusion.dev/basemap/2026-11-22.json')
    expect(style.metadata['helix:fallbacks']).toEqual({
      openmaptiles: 'https://tiles.openfreemap.org/backup_planet',
    })
    expect(OPENFREEMAP_TILES).toBe('https://tiles.openfreemap.org/backup_planet')
    expect(style.glyphs).toContain('tiles.openfreemap.org/fonts/{fontstack}/{range}')
    expect(validateStyleMin(style as never)).toEqual([])
  })

  /* A page that names its tiles chose them, and a map that moved off them
     when they failed would show tiles the page never asked for. */
  test('names no fallback for tiles the page gives', () => {
    const style = mapLibreStyle(LIGHT, { tiles: OPENFREEMAP_TILES })
    expect(style.sources.openmaptiles).toEqual({ type: 'vector', url: OPENFREEMAP_TILES })
    expect(style.metadata['helix:fallbacks']).toBeUndefined()
  })

  test('a light theme draws darker roads, and a dark one lighter, from the same roles', () => {
    const light = mapLibreStyle(LIGHT)
    const dark = mapLibreStyle(DARK)
    const road = (style: typeof light) => lightness(paint(style, 'road-minor', 'line-color'))
    const land = (style: typeof light) => lightness(paint(style, 'land', 'background-color'))
    expect(road(light)).toBeLessThan(land(light))
    expect(road(dark)).toBeGreaterThan(land(dark))
  })

  test('the more a thing has to be seen, the further it is toward the ink', () => {
    const style = mapLibreStyle(LIGHT)
    const land = lightness(paint(style, 'land', 'background-color'))
    const key = (id: string): string =>
      id === 'building' ? 'fill-color' : id.startsWith('label') ? 'text-color' : 'line-color'
    const order = ['building', 'road-minor', 'label-village', 'label-city'].map(
      (id) => land - lightness(paint(style, id, key(id))),
    )
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  test('every label clears the contrast target against the land it is haloed in', () => {
    /* A theme whose ink is already gray, where the designed steps toward it
       fell short: a mid gray on near-black. */
    const GRAY = { ...DARK, foreground: '#8c8c8c' }
    for (const colors of [LIGHT, DARK, GRAY]) {
      for (const target of [4.5, 7]) {
        const style = mapLibreStyle(colors, { contrast: target })
        const land = parseColor(String(paint(style, 'land', 'background-color')))
        /* Not a sign's number, which is read against the sign. */
        const labels = style.layers.filter(
          (layer) => String(layer.id).startsWith('label') && layer.id !== 'label-shield',
        )
        expect(labels.length).toBeGreaterThan(5)
        for (const label of labels) {
          /* Every color a label can be, a landmark's being one per kind. */
          const given = paint(style, String(label.id), 'text-color')
          const inks = (Array.isArray(given) ? given.flat(2) : [given])
            .map((one) => parseColor(String(one)))
            .filter((one): one is NonNullable<typeof one> => one !== null && one !== undefined)
          expect(inks.length).toBeGreaterThan(0)
          for (const ink of inks) {
            const ratio = land ? contrast(ink, land) : 0
            const inkRatio = contrast(parseColor(colors.foreground) as never, land as never)
            // Clears it, or is the ink itself where not even the ink can.
            expect(ratio).toBeGreaterThanOrEqual(Math.min(target, inkRatio) - 0.01)
          }
        }
      }
    }
  })

  test('a label that clears the target already keeps its place in the order', () => {
    const relaxed = mapLibreStyle(LIGHT, { contrast: 1 })
    const strict = mapLibreStyle(LIGHT, { contrast: 7 })
    const village = (style: typeof relaxed) =>
      lightness(paint(style, 'label-village', 'text-color'))
    // Designed as it is where nothing is asked of it, and darker where 7:1 is.
    expect(village(strict)).toBeLessThan(village(relaxed))
    // The city was always the darkest, and still is.
    expect(lightness(paint(strict, 'label-city', 'text-color'))).toBeLessThanOrEqual(
      village(strict),
    )
  })

  test('the roads a reader navigates by are drawn in the brand, and the rest are not', () => {
    // How much blue is in a paint beyond its green, which violet has and gray has not.
    const violet = (value: unknown): number => {
      const rgb = parseColor(String(value))
      if (!rgb) {
        throw new Error(`not a color: ${String(value)}`)
      }
      return rgb.blue - rgb.green
    }
    const style = mapLibreStyle(LIGHT)
    expect(violet(paint(style, 'road-motorway', 'line-color'))).toBeGreaterThan(0.1)
    expect(violet(paint(style, 'road-major', 'line-color'))).toBeGreaterThan(0.05)
    expect(Math.abs(violet(paint(style, 'road-secondary', 'line-color')))).toBeLessThan(0.02)
    expect(Math.abs(violet(paint(style, 'road-minor', 'line-color')))).toBeLessThan(0.02)
  })

  test('a heritage district is not drawn as a park', () => {
    const park = mapLibreStyle(LIGHT).layers.find((layer) => layer.id === 'park')
    expect(JSON.stringify(park?.filter)).toContain('["!=",["get","class"],"historic"]')
  })

  test('labels are written in the language asked for, then the Latin name, then the local one', () => {
    const style = mapLibreStyle(LIGHT, { language: 'fr' })
    const layout = style.layers.find((layer) => layer.id === 'label-city')?.layout as Record<
      string,
      unknown
    >
    expect(layout['text-field']).toEqual([
      'coalesce',
      ['get', 'name:fr'],
      ['get', 'name:latin'],
      ['get', 'name'],
    ])
  })

  test('its own tiles and type, where a page serves them', () => {
    const style = mapLibreStyle(LIGHT, {
      glyphs: 'https://example.com/fonts/{fontstack}/{range}.pbf',
      tiles: 'https://example.com/tiles.json',
    })
    expect(style.sources.openmaptiles?.url).toBe('https://example.com/tiles.json')
    expect(style.glyphs).toBe('https://example.com/fonts/{fontstack}/{range}.pbf')
  })

  test('a color a map style cannot parse is refused by name, not drawn black', () => {
    expect(() => mapLibreStyle({ ...LIGHT, surface: 'oklch(98% 0 0)' })).toThrow(/`surface`/)
  })
})
