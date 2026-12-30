import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'
import type { MapLayerSpec } from '../connect-map/connect-map.js'
import type { MapLibreMap } from './maplibre-driver.js'

/* Imported after the DOM is registered, like the elements: the connector
   reaches `@fusion.dev/helix-core`, which evaluates Lit. */
let connectMap: typeof import('../connect-map/connect-map.js').connectMap
let mapLibreDriver: typeof import('./maplibre-driver.js').mapLibreDriver

beforeAll(async () => {
  registerDom()
  await import('@fusion.dev/helix-headless/map')
  ;({ connectMap } = await import('../connect-map/connect-map.js'))
  ;({ mapLibreDriver } = await import('./maplibre-driver.js'))
})

/** Waits for `done` to hold, a frame at a time, for up to a second and a half. */
const until = async (done: () => boolean): Promise<boolean> => {
  const end = performance.now() + 1500
  while (!done() && performance.now() < end) {
    await new Promise((next) => requestAnimationFrame(next))
  }
  return done()
}

/** A key pressed on an element, as a reader presses it. */
const key = (target: Element, name: string, shiftKey = false): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: name,
      shiftKey,
    }),
  )
}

/**
 * A style with no tiles and nothing to fetch: the land as one color. What the
 * frame drives is the camera, which a style of one layer moves as a style of a
 * city does.
 */
const STYLE = {
  layers: [{ id: 'land', paint: { 'background-color': '#dddddd' }, type: 'background' }],
  sources: {},
  version: 8,
}

/** MapLibre's map, as far as these specs read it. */
type Drawn = MapLibreMap & {
  getCenter(): { lat: number; lng: number }
  getPitch(): number
  getZoom(): number
  remove(): void
}

/** What each spec is handed: the frame, the map MapLibre draws in it, and its markers. */
interface Made {
  host: HTMLElement
  map: Drawn
  markers: HTMLElement[]
}

/**
 * Runs `body` against a frame on a real MapLibre map, made fresh for it, and
 * takes both down after.
 *
 * **MapLibre's worker is one that answers nothing.** MapLibre 6 runs its
 * worker from a file beside its own, which the spec bundle does not serve, and
 * a style with no sources gives the worker nothing to do. The camera, the
 * projection and the events the driver reads are MapLibre's own.
 */
const onMap = async (
  body: (made: Made) => Promise<void>,
  view: { bearing?: number } = {},
): Promise<void> => {
  const maplibre = (await import('maplibre-gl')) as unknown as {
    Map: new (options: Record<string, unknown>) => Drawn
    setWorkerUrl(url: string): void
  }
  maplibre.setWorkerUrl(
    URL.createObjectURL(new Blob(['self.onmessage = () => {}'], { type: 'text/javascript' })),
  )
  const host = await mount(
    `<helix-headless-map label="Harbor" controls="zoom compass tilt" style="display: block; inline-size: 400px">
      <div data-renderer style="inline-size: 400px; block-size: 300px"></div>
      <helix-headless-map-marker label="Depot" lat="51.505" lng="-0.1"></helix-headless-map-marker>
      <helix-headless-map-marker label="Quay" lat="51.51" lng="-0.08"></helix-headless-map-marker>
    </helix-headless-map>`,
  )
  const map = new maplibre.Map({
    attributionControl: false,
    bearing: view.bearing ?? 0,
    center: [-0.09, 51.505],
    container: host.querySelector('[data-renderer]') as HTMLElement,
    fadeDuration: 0,
    style: STYLE,
    zoom: 13,
  })
  const connection = connectMap(host, mapLibreDriver(map))
  try {
    await body({
      host,
      map,
      markers: [...host.querySelectorAll('helix-headless-map-marker')] as HTMLElement[],
    })
  } finally {
    connection.disconnect()
    map.remove()
  }
}

const live = (host: HTMLElement): string => part(host, 'live')?.textContent?.trim() ?? ''

/**
 * MapLibre draws in WebGL 2. A browser without it cannot make the map, and
 * happy-dom has no layout, so these run in a browser that has both
 * (`bun run specs:browser map`).
 */
const webgl2 = hasLayout() && document.createElement('canvas').getContext('webgl2') !== null
const drawn = webgl2 ? test : (): void => {}

/* **A skipped spec is an absence in the browser run**, which reports passes and
   failures and nothing else, so a browser with no WebGL 2 would drop every spec
   below without a word. In a browser the missing context is a failure that
   names itself. Headless Chromium on a GitHub runner draws WebGL 2 in
   SwiftShader, so the specs below run there. */
if (hasLayout()) {
  test('the browser draws in WebGL 2, so every spec on a MapLibre map runs', () => {
    expect(webgl2).toBe(true)
  })
}

/**
 * The frame on a map MapLibre draws, end to end.
 *
 * The driver specs hand the connector a stand-in that writes down what it is
 * asked. These hand it MapLibre itself, so what is heard and walked is what a
 * page with the renderer gets: each key and control moves the real camera, and
 * the frame says where it went once the camera stops, in its own words. One
 * map, a step at a time, in order.
 */
describe('a frame on a MapLibre map', () => {
  drawn('stands its markers on their places, and is the one tab stop', () =>
    onMap(async ({ map, markers }) => {
      expect(await until(() => markers.every((marker) => hasState(marker, 'placed')))).toBe(true)
      expect(map.getCanvas().getAttribute('tabindex')).toBe('-1')
    }),
  )

  drawn('leaves a map alone once the page removes it, with the connection still standing', () =>
    onMap(async ({ map, markers }) => {
      expect(await until(() => markers.every((marker) => hasState(marker, 'placed')))).toBe(true)
      const errors: string[] = []
      const heard = (event: ErrorEvent): void => {
        errors.push(event.message)
      }
      window.addEventListener('error', heard)
      try {
        /* The move starts the walk's timer, which ends after the removal. */
        map.jumpTo({ center: [-0.095, 51.505] })
        const remove = map.remove.bind(map)
        map.remove = () => undefined
        remove()
        ;(markers[0] as HTMLElement & { lat: number }).lat = 51.506
        await new Promise((next) => setTimeout(next, 400))
      } finally {
        window.removeEventListener('error', heard)
      }
      expect(errors).toEqual([])
    }),
  )

  drawn('pans the camera on an arrow key, and says so once it stops', () =>
    onMap(async ({ host, map }) => {
      const region = part(host, 'region') as HTMLElement
      const east = map.getCenter().lng
      region.focus()
      key(region, 'ArrowRight')
      expect(await until(() => map.getCenter().lng > east)).toBe(true)
      expect(await until(() => live(host) === 'Moved right')).toBe(true)
    }),
  )

  drawn('zooms the camera a level from the zoom button, and says the level', () =>
    onMap(async ({ host, map }) => {
      ;(part(host, 'zoom-in') as HTMLElement).click()
      expect(await until(() => map.getZoom() === 14)).toBe(true)
      expect(await until(() => live(host) === 'Zoom level 14')).toBe(true)
    }),
  )

  drawn('turns the camera with Shift and Right, and says the bearing', () =>
    onMap(async ({ host, map }) => {
      key(part(host, 'region') as HTMLElement, 'ArrowRight', true)
      expect(await until(() => Math.round(map.getBearing()) === 15)).toBe(true)
      expect(await until(() => live(host) === 'Facing 15 degrees')).toBe(true)
    }),
  )

  drawn('tilts the camera with Shift and Up, and says the tilt', () =>
    onMap(async ({ host, map }) => {
      key(part(host, 'region') as HTMLElement, 'ArrowUp', true)
      expect(await until(() => Math.round(map.getPitch()) === 10)).toBe(true)
      expect(await until(() => live(host) === 'Tilted 10 degrees')).toBe(true)
    }),
  )

  drawn('turns the camera back to north from Face north, and says so', () =>
    onMap(
      async ({ host, map }) => {
        ;(part(host, 'face-north') as HTMLElement).click()
        expect(await until(() => Math.round(map.getBearing()) === 0)).toBe(true)
        expect(await until(() => live(host) === 'Facing north')).toBe(true)
      },
      { bearing: 30 },
    ),
  )

  drawn('walks its markers with the arrows, one tab stop for them all', () =>
    onMap(async ({ markers }) => {
      const button = (marker: HTMLElement): HTMLElement =>
        marker.shadowRoot?.querySelector('[part="marker"]') as HTMLElement
      const [depot, quay] = markers as [HTMLElement, HTMLElement]
      expect(await until(() => hasState(depot, 'placed'))).toBe(true)
      expect(button(depot).getAttribute('tabindex')).toBe('0')
      expect(button(quay).getAttribute('tabindex')).toBe('-1')
      depot.focus()
      key(button(depot), 'ArrowDown')
      expect(await until(() => document.activeElement === quay)).toBe(true)
    }),
  )

  /** The empty TileJSON the spec's tiles come from. Only its address differs from its fallback's. */
  const tiles = (name: string): string =>
    `data:application/json,${encodeURIComponent(JSON.stringify({ name, tilejson: '3.0.0', tiles: [] }))}`
  const base = {
    ...STYLE,
    layers: [
      ...STYLE.layers,
      { id: 'building', source: 'base', type: 'fill' },
      { id: 'road', source: 'base', type: 'line' },
    ],
    metadata: { 'helix:fallbacks': { tiles: tiles('fallback') } },
    sources: {
      base: { data: { features: [], type: 'FeatureCollection' }, type: 'geojson' },
      tiles: { type: 'raster', url: tiles('first') },
    },
  }
  const imagery: MapLayerSpec = {
    color: 'red',
    frame: 0,
    frames: ['data:image/png;base64,{z}{x}{y}'],
    ground: true,
    id: 'p',
    kind: 'raster',
    label: 'Satellite imagery',
    points: [],
  }
  const county = { id: 'county', source: 'base', type: 'fill' }
  /** The map's layers in order, without the frame's own routes and areas. */
  const orderOf = (map: MapLibreMap): string[] =>
    (map.getStyle()?.layers ?? [])
      .map((layer) => layer.id)
      .filter((id) => !/^helix-(area|route)/.test(id))
  const OVER_THE_LAND = ['land', 'building', 'helix-raster-p-0', 'road', 'county']

  /* What tells the page's layers from the style's: MapLibre keeps the style it
     was set with apart from what is added. A source that moves to its fallback
     sets the style again with the page's layers in it, which MapLibre copies as
     it diffs, and keeps the list of as it builds one from scratch. All are held
     here on MapLibre itself, since the driver's specs stand in for it. */
  drawn('puts imagery over the style’s land and under a fill the page added on top', () =>
    onMap(async ({ map }) => {
      expect(await until(() => map.getLayer('land') !== undefined)).toBe(true)
      let shown: MapLayerSpec[] = []
      const layers = mapLibreDriver(map).layers?.(() => shown)
      /* Twice, since the second style takes the first one's added layers away. */
      for (let time = 0; time < 2; time += 1) {
        map.setStyle(base as never, { diff: true })
        expect(map.getLayer('county')).toBeUndefined()
        map.addLayer(county as never)
        shown = [imagery]
        layers?.update()
        expect(orderOf(map)).toEqual(OVER_THE_LAND)
        shown = []
        layers?.update()
      }
      layers?.stop()
    }),
  )

  for (const diff of [true, false]) {
    drawn(
      `keeps a fill the page added over the imagery after a source moves to its fallback, where MapLibre ${diff ? 'diffs the style' : 'builds the style from scratch'}`,
      () =>
        onMap(async ({ map }) => {
          expect(await until(() => map.getLayer('land') !== undefined)).toBe(true)
          map.setStyle(base as never, { diff: true })
          map.addLayer(county as never)
          const setStyle = map.setStyle.bind(map)
          let moved = 0
          map.setStyle = (style) => {
            moved += 1
            return setStyle(style, { diff })
          }
          /* As MapLibre reports a tile its server refused. The frame hears it. */
          const reports = map as unknown as { fire(type: string, properties: object): void }
          reports.fire('error', { error: { status: 503 }, sourceId: 'tiles' })
          expect(moved).toBe(1)
          expect(await until(() => map.style?.stylesheet?.layers !== undefined)).toBe(true)
          expect(map.style?.stylesheet?.layers?.map((layer) => layer.id)).toContain('county')
          const layers = mapLibreDriver(map).layers?.(() => [imagery])
          layers?.update()
          expect(orderOf(map)).toEqual(OVER_THE_LAND)
          layers?.stop()
        }),
    )
  }
})
