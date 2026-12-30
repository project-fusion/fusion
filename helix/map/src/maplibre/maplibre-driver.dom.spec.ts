import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import type { MapLayerSpec } from '../connect-map/connect-map.js'
import type { MapMotion } from '../motion/motion.js'
import type { MapLibreMap } from './maplibre-driver.js'

/* Imported after the DOM is registered: the driver reaches
   `@fusion.dev/helix-core`, which evaluates Lit, and Lit's element class
   extends whatever `HTMLElement` exists when it first loads. */
let maplibre: typeof import('./maplibre-driver.js')

beforeAll(async () => {
  registerDom()
  maplibre = await import('./maplibre-driver.js')
})

/**
 * A MapLibre map as far as the driver can tell: what it was asked, its keyboard
 * handler, its sources and the credit control MapLibre draws in its container.
 */
const stand = (): {
  asked: string[]
  fire(
    type:
      | 'click'
      | 'error'
      | 'idle'
      | 'load'
      | 'mousemove'
      | 'move'
      | 'remove'
      | 'render'
      | 'resize'
      | 'sourcedata'
      | 'styledata',
    event?: {
      error?: { status?: number }
      point?: { x: number; y: number }
      sourceDataType?: string
      sourceId?: string
      tile?: unknown
    },
  ): void
  map: MapLibreMap
  notReady(): void
  ready(): void
  sources: Record<string, { attribution?: string; data?: unknown }>
  styleLayers: { id: string; type: string }[]
} => {
  const asked: string[] = []
  const listeners = new Map<
    string,
    Set<
      (event?: {
        error?: { status?: number }
        point?: { x: number; y: number }
        sourceDataType?: string
        sourceId?: string
      }) => void
    >
  >()
  const container = document.createElement('div')
  container.innerHTML = '<div class="maplibregl-ctrl-attrib">MapLibre credit</div>'
  const canvas = document.createElement('canvas')
  const sources: Record<
    string,
    { attribution?: string; data?: unknown; setData?(data: unknown): unknown }
  > = {}
  const styleLayers: { id: string; type: string }[] = [
    { id: 'land', type: 'background' },
    { id: 'road', type: 'line' },
    { id: 'label-city', type: 'symbol' },
  ]
  let keys = true
  let ready = true
  const map: MapLibreMap = {
    addLayer: (layer, before) => {
      const { id, type } = layer as unknown as { id: string; type: string }
      const at = before ? styleLayers.findIndex((one) => one.id === before) : styleLayers.length
      styleLayers.splice(at, 0, { id, type })
      asked.push(`addLayer ${id} before ${before}`)
    },
    addSource: (id, source) => {
      if (!ready) {
        throw new Error('Style is not done loading')
      }
      const { data } = source as unknown as { data: unknown }
      sources[id] = {
        data,
        setData(next) {
          this.data = next
          asked.push(`setData ${id}`)
        },
      }
      asked.push(`addSource ${id}`)
    },
    easeTo: ({ bearing, center, duration, easing, pitch, zoom }) => {
      if (center) {
        asked.push(`easeTo ${center.join(',')} ${zoom} ${duration} ${easing?.(0.5)}`)
      } else {
        asked.push(`easeTo bearing ${bearing} pitch ${pitch} ${duration}`)
      }
    },
    fitBounds: (bounds, options) => {
      asked.push(
        `fitBounds ${JSON.stringify(bounds)} ${JSON.stringify(options?.padding)} ${options?.duration ?? options?.animate}`,
      )
    },
    getBearing: () => 30,
    getCanvas: () => canvas,
    getContainer: () => container,
    getLayer: (id) => styleLayers.find((one) => one.id === id),
    getPitch: () => 20,
    getSource: (id) => sources[id],
    getStyle: () => ({ layers: styleLayers, sources }),
    jumpTo: ({ center, padding, zoom }) => {
      asked.push(
        padding
          ? `jumpTo ${center?.join(',')} padding ${JSON.stringify(padding)}`
          : `jumpTo ${center?.join(',')} ${zoom}`,
      )
    },
    keyboard: {
      disable: () => {
        keys = false
      },
      enable: () => {
        keys = true
      },
      isEnabled: () => keys,
    },
    off: (type, listener) => listeners.get(type)?.delete(listener),
    on: (type, listener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener))
    },
    panBy: ([x, y], options) => {
      asked.push(
        `panBy ${x} ${y} ${options?.animate} ${options?.duration} ${options?.easing?.(0.5)}`,
      )
    },
    // Ten pixels a degree from the origin, which is enough to tell the axes apart.
    project: ([lng, lat]) => ({ x: lng * 10, y: -lat * 10 }),
    queryRenderedFeatures: () => [],
    removeLayer: (id) => {
      styleLayers.splice(
        styleLayers.findIndex((one) => one.id === id),
        1,
      )
    },
    removeSource: (id) => {
      delete sources[id]
    },
    setLayoutProperty: (layer, name, value) => {
      asked.push(`setLayoutProperty ${layer} ${name} ${value}`)
    },
    setPaintProperty: (layer, name) => {
      asked.push(`setPaintProperty ${layer} ${name}`)
    },
    setStyle: () => {
      asked.push('setStyle')
    },
    zoomIn: (options) => {
      asked.push(`zoomIn ${options?.animate} ${options?.duration}`)
    },
    zoomOut: (options) => {
      asked.push(`zoomOut ${options?.animate} ${options?.duration}`)
    },
  }
  const fire = (
    type:
      | 'click'
      | 'error'
      | 'idle'
      | 'load'
      | 'mousemove'
      | 'move'
      | 'render'
      | 'resize'
      | 'sourcedata'
      | 'styledata',
    event?: {
      error?: { status?: number }
      point?: { x: number; y: number }
      sourceDataType?: string
      sourceId?: string
      tile?: unknown
    },
  ): void => {
    for (const listener of listeners.get(type) ?? []) {
      listener(event)
    }
  }
  return {
    asked,
    fire,
    map,
    notReady: () => {
      ready = false
    },
    ready: () => {
      ready = true
    },
    sources,
    styleLayers,
  }
}

/**
 * A motion as the connector hands one over, its curve a square so the call
 * shows it was the page's curve that arrived and not MapLibre's own.
 */
const glide: MapMotion = { duration: 250, easing: (t) => t * t }

describe('mapLibreDriver, gestures', () => {
  const handler = (on: boolean) => {
    let enabled = on
    return {
      disable: () => {
        enabled = false
      },
      enable: () => {
        enabled = true
      },
      isEnabled: () => enabled,
    }
  }

  test('each mode is MapLibre’s own handlers, and free is what the page had, its own choices kept', () => {
    const { map } = stand()
    map
      .getContainer()
      .insertAdjacentHTML('beforeend', '<div class="maplibregl-cooperative-gesture-screen"></div>')
    /* A page that switched dragging off on its own map. */
    const handlers = {
      cooperativeGestures: handler(false),
      dragPan: handler(false),
      scrollZoom: handler(true),
      touchZoomRotate: handler(true),
    }
    const driver = maplibre.mapLibreDriver({ ...map, ...handlers })
    const read = (): boolean[] =>
      [
        handlers.cooperativeGestures,
        handlers.dragPan,
        handlers.scrollZoom,
        handlers.touchZoomRotate,
      ].map((one) => one.isEnabled())
    driver.gestures?.('cooperative')
    expect(read()).toEqual([true, true, true, true])
    /* The frame says what passed, in the page's theme; MapLibre's own words are hidden. */
    expect(
      (map.getContainer().querySelector('.maplibregl-cooperative-gesture-screen') as HTMLElement)
        .style.display,
    ).toBe('none')
    driver.gestures?.('off')
    expect(read()).toEqual([false, false, false, false])
    driver.gestures?.('free')
    expect(read()).toEqual([false, false, true, true])
  })
})

describe('mapLibreDriver, ready', () => {
  test('at once where the view is drawn, and otherwise at load, once', () => {
    const drawn = stand()
    let heard = 0
    maplibre
      .mapLibreDriver({ ...drawn.map, areTilesLoaded: () => true, loaded: () => true })
      .ready?.(() => {
        heard += 1
      })
    expect(heard).toBe(1)

    const loading = stand()
    let waited = 0
    maplibre
      .mapLibreDriver({ ...loading.map, areTilesLoaded: () => false, loaded: () => true })
      .ready?.(() => {
        waited += 1
      })
    expect(waited).toBe(0)
    loading.fire('idle')
    expect(waited).toBe(0)
    loading.fire('load')
    loading.fire('load')
    expect(waited).toBe(1)
  })

  /* MapLibre fires `load` once, so a page connecting inside its own `load`
     handler had already had it: drawing the connector's layers dirties the
     style, `loaded()` answers false, and without `render` the snapshot over
     the live map stayed for good. */
  test('on a map that loaded before it was connected, at the first frame drawn in full', () => {
    let tiles = false
    const late = stand()
    let heard = 0
    maplibre
      .mapLibreDriver({
        ...late.map,
        areTilesLoaded: () => tiles,
        isStyleLoaded: () => true,
        loaded: () => false,
      })
      .ready?.(() => {
        heard += 1
      })
    late.fire('render')
    expect(heard).toBe(0)
    tiles = true
    late.fire('render')
    late.fire('render')
    expect(heard).toBe(1)
  })
})

describe('mapLibreDriver, ready on a map that answers for each source', () => {
  /** A map whose style lists sources by type, each loaded or not as the spec says. */
  const sourced = (types: Record<string, string>) => {
    const loaded = new Set<string>()
    let styled = false
    const stood = stand()
    const map: MapLibreMap = {
      ...stood.map,
      getStyle: () =>
        styled
          ? {
              layers: [],
              sources: Object.fromEntries(
                Object.entries(types).map(([id, type]) => [id, { type }]),
              ),
            }
          : undefined,
      isSourceLoaded: (id) => loaded.has(id),
      isStyleLoaded: () => false,
    }
    return {
      fire: stood.fire,
      load: (id: string) => loaded.add(id),
      map,
      style: () => {
        styled = true
      },
    }
  }

  test('waits for the style and every tiled source, and never for a shape the frame draws', () => {
    const map = sourced({ dem: 'raster-dem', route: 'geojson', streets: 'vector' })
    let heard = 0
    maplibre.mapLibreDriver(map.map).ready?.(() => {
      heard += 1
    })
    /* No style yet, which is no sources to ask, and not a map drawn whole. */
    map.fire('render')
    expect(heard).toBe(0)
    map.style()
    map.fire('styledata')
    map.load('streets')
    map.fire('render')
    expect(heard).toBe(0)
    /* The terrain's elevation is a tiled source like any other. */
    map.load('dem')
    map.fire('render')
    map.fire('render')
    /* The route never loads, as one rewritten every frame never does. */
    expect(heard).toBe(1)
  })

  /* MapLibre says a source that failed is loaded, which took the frame's
     notice down as soon as it was up. */
  test('never for a source that failed before a tile arrived, until one does', () => {
    const map = sourced({ streets: 'vector' })
    map.style()
    const driver = maplibre.mapLibreDriver(map.map)
    let unreached = 0
    let heard = 0
    driver.failed?.(() => {
      unreached += 1
    })
    driver.ready?.(() => {
      heard += 1
    })
    map.fire('error', { error: { status: 0 }, sourceId: 'streets' })
    map.load('streets')
    map.fire('render')
    map.fire('idle')
    expect(unreached).toBe(1)
    expect(heard).toBe(0)
    /* The source's own metadata is not a tile of it. */
    map.fire('sourcedata', { sourceDataType: 'metadata', sourceId: 'streets' })
    map.fire('render')
    expect(heard).toBe(0)
    map.fire('sourcedata', { sourceId: 'streets', tile: {} })
    map.fire('render')
    expect(heard).toBe(1)
  })

  test('for a source that lost one tile of several', () => {
    const map = sourced({ streets: 'vector' })
    map.style()
    const driver = maplibre.mapLibreDriver(map.map)
    driver.failed?.(() => {})
    let heard = 0
    driver.ready?.(() => {
      heard += 1
    })
    map.fire('sourcedata', { sourceId: 'streets', tile: {} })
    map.fire('error', { error: { status: 0 }, sourceId: 'streets' })
    map.load('streets')
    map.fire('render')
    expect(heard).toBe(1)
  })

  test('at once where it is whole already, and nothing after it is stopped', () => {
    const whole = sourced({ streets: 'vector' })
    whole.style()
    whole.load('streets')
    let heard = 0
    maplibre.mapLibreDriver(whole.map).ready?.(() => {
      heard += 1
    })
    expect(heard).toBe(1)

    const later = sourced({ streets: 'vector' })
    let waited = 0
    const stop = maplibre.mapLibreDriver(later.map).ready?.(() => {
      waited += 1
    })
    stop?.()
    later.style()
    later.load('streets')
    later.fire('render')
    expect(waited).toBe(0)
  })
})

describe('mapLibreDriver', () => {
  test('a pan and a zoom are MapLibre’s own calls, over the page’s duration and curve', () => {
    const { asked, map } = stand()
    const driver = maplibre.mapLibreDriver(map)
    driver.panBy(100, -50, glide)
    driver.zoomBy(1, null)
    driver.zoomBy(-1, glide)
    expect(asked).toEqual([
      'panBy 100 -50 undefined 250 0.25',
      'zoomIn false undefined',
      'zoomOut undefined 250',
    ])
  })

  test('says once the page removes the map, until told to stop', () => {
    const { fire, map } = stand()
    let removed = 0
    const stop = maplibre.mapLibreDriver(map).onRemove?.(() => {
      removed += 1
    })
    fire('remove')
    expect(removed).toBe(1)
    stop?.()
    fire('remove')
    expect(removed).toBe(1)
  })

  test('a place is behind only past a globe’s horizon, and never on a flat map', () => {
    const { map } = stand()
    Object.defineProperty(map.getContainer(), 'clientHeight', { value: 600 })
    const driver = maplibre.mapLibreDriver(map)
    const far = { lat: 0, lng: 180 }
    let type = 'globe'
    let zoom = 2
    map.getBearing = () => 0
    map.getPitch = () => 0
    expect(driver.behind?.(far)).toBe(false)
    map.getCenter = () => ({ lat: 0, lng: 0 })
    map.getProjection = () => ({ type })
    map.getZoom = () => zoom
    expect(driver.behind?.(far)).toBe(true)
    expect(driver.behind?.({ lat: 0, lng: 0 })).toBe(false)

    /* The camera is 900 pixels off a globe 326 in radius, so the horizon is
       at the angle whose cosine is 326 over 1,226: 74.6 degrees. */
    expect(driver.behind?.({ lat: 0, lng: 74 })).toBe(false)
    expect(driver.behind?.({ lat: 0, lng: 75.2 })).toBe(true)

    /* Tilted to look north, the camera stands south and sees further that way. */
    map.getPitch = () => 50
    expect(driver.behind?.({ lat: -80, lng: 0 })).toBe(false)
    expect(driver.behind?.({ lat: 60, lng: 0 })).toBe(true)
    map.getBearing = () => 180
    expect(driver.behind?.({ lat: 60, lng: 0 })).toBe(false)

    zoom = 12
    expect(driver.behind?.(far)).toBe(false)
    type = 'mercator'
    zoom = 2
    expect(driver.behind?.(far)).toBe(false)
  })

  test('the Satellite map type hides the style’s own roads and names, and hides them again after a restyle', async () => {
    const { asked, fire, map, styleLayers } = stand()
    styleLayers.push({ id: 'helix-points-p-points', type: 'symbol' })
    const shown = new Map<string, unknown>()
    map.getLayoutProperty = (layer) => shown.get(layer) ?? 'visible'
    map.setLayoutProperty = (layer, _name, value) => {
      shown.set(layer, value)
      asked.push(`${layer} ${value}`)
    }
    const driver = maplibre.mapLibreDriver(map)
    driver.labels?.(false)
    expect(asked).toEqual(['road none', 'label-city none'])
    shown.clear()
    fire('styledata')
    fire('styledata')
    await Promise.resolve()
    expect(asked.slice(2)).toEqual(['road none', 'label-city none'])
    driver.labels?.(true)
    expect(asked.slice(4)).toEqual(['road visible', 'label-city visible'])
    fire('styledata')
    await Promise.resolve()
    expect(asked).toHaveLength(6)
    expect(await driver.previews?.({ types: ['standard'] })).toEqual({})
  })

  test('its keys go quiet and come back only if they were on', () => {
    const { map } = stand()
    const restore = maplibre.mapLibreDriver(map).silenceKeyboard?.()
    expect(map.keyboard.isEnabled()).toBe(false)
    restore?.()
    expect(map.keyboard.isEnabled()).toBe(true)

    map.keyboard.disable()
    maplibre.mapLibreDriver(map).silenceKeyboard?.()?.()
    expect(map.keyboard.isEnabled()).toBe(false)
  })

  test('a place is where MapLibre projects it, longitude first as MapLibre takes it', () => {
    const { map } = stand()
    expect(maplibre.mapLibreDriver(map).project?.({ lat: 2, lng: 3 })).toEqual({ x: 30, y: -20 })
  })

  test('showing a place glides on the page’s curve, or jumps where there is no motion to have', () => {
    const { asked, map } = stand()
    const driver = maplibre.mapLibreDriver(map)
    driver.show?.({ lat: 2, lng: 3, zoom: 14 }, glide)
    driver.show?.({ lat: 2, lng: 3 }, null)
    expect(asked).toEqual(['easeTo 3,2 14 250 0.25', 'jumpTo 3,2 undefined'])
  })

  test('the view moving is heard until it is told to stop', () => {
    const { fire, map } = stand()
    let heard = 0
    const stop = maplibre.mapLibreDriver(map).onView?.(() => {
      heard += 1
    })
    fire('move')
    fire('resize')
    stop?.()
    fire('move')
    expect(heard).toBe(2)
  })

  test('a source whose request never got an answer is unreached, and a tile that is not there is not', () => {
    const { fire, map } = stand()
    let heard = 0
    const stop = maplibre.mapLibreDriver(map).failed?.(() => {
      heard += 1
    })
    // A tile that does not exist has a status, and the style's glyphs have no source.
    fire('error', { error: { status: 404 }, sourceId: 'base' })
    fire('error', { error: { status: 0 } })
    expect(heard).toBe(0)
    // What a content blocker's cancel looks like: a source, and no status but 0.
    fire('error', { error: { status: 0 }, sourceId: 'base' })
    expect(heard).toBe(1)
    stop?.()
    fire('error', { error: { status: 0 }, sourceId: 'base' })
    expect(heard).toBe(1)
  })

  /* The default tiles come from one server of Fusion's, behind a rate limit,
     and a map that lost them showed the land with nothing on it. */
  describe('the default tiles', () => {
    const FUSION = 'https://tiles.fusion.dev/basemap/2026-11-22.json'
    const OPENFREEMAP = 'https://tiles.openfreemap.org/backup_planet'
    /** A map on the default tiles, as far as the fallback reads it, and the URLs its source was moved to. */
    const onDefault = (
      fallbacks: Record<string, string> | null = { openmaptiles: OPENFREEMAP },
    ): {
      fire(
        event: { error?: { status?: number }; sourceId?: string; tile?: unknown },
        type?: 'error' | 'sourcedata',
      ): void
      map: MapLibreMap
      moved: string[]
    } => {
      const moved: string[] = []
      const heard = new Map<string, Set<(event?: unknown) => void>>()
      let style: {
        layers: { id: string; type: string }[]
        metadata: Record<string, unknown>
        sources: Record<string, { type: string; url?: string }>
      } = {
        layers: [{ id: 'water', type: 'fill' }],
        metadata: fallbacks ? { 'helix:fallbacks': fallbacks } : {},
        sources: {
          'helix-routes': { type: 'geojson' },
          openmaptiles: { type: 'vector', url: FUSION },
        },
      }
      const map = {
        getStyle: () => structuredClone(style),
        off: (type: string, listener: (event?: unknown) => void) =>
          heard.get(type)?.delete(listener),
        on: (type: string, listener: (event?: unknown) => void) =>
          heard.set(type, (heard.get(type) ?? new Set()).add(listener)),
        setStyle: (next: typeof style, options?: { diff?: boolean }) => {
          expect(options).toEqual({ diff: true })
          style = next
          moved.push(next.sources.openmaptiles?.url ?? '')
        },
      } as unknown as MapLibreMap
      return {
        fire: (event, type = 'error') => {
          for (const listener of heard.get(type) ?? []) {
            listener(event)
          }
        },
        map,
        moved,
      }
    }

    test('move to OpenFreeMap once when Fusion’s server goes unanswered, refuses, or fails', () => {
      for (const status of [0, 403, 429, 500, 503]) {
        const { fire, map, moved } = onDefault()
        let unreached = 0
        maplibre.mapLibreDriver(map).failed?.(() => {
          unreached += 1
        })
        fire({ error: { status }, sourceId: 'openmaptiles' })
        expect(moved).toEqual([OPENFREEMAP])
        expect(unreached).toBe(0)
      }
    })

    test('are unreached when OpenFreeMap turns the map away with nothing drawn, and not for one tile of a drawn map', () => {
      for (const [drawn, said] of [
        [false, 1],
        [true, 0],
      ] as const) {
        const { fire, map, moved } = onDefault()
        let unreached = 0
        maplibre.mapLibreDriver(map).failed?.(() => {
          unreached += 1
        })
        fire({ error: { status: 503 }, sourceId: 'openmaptiles' })
        if (drawn) {
          fire({ sourceId: 'openmaptiles', tile: {} }, 'sourcedata')
        }
        fire({ error: { status: 503 }, sourceId: 'openmaptiles' })
        expect(moved).toEqual([OPENFREEMAP])
        expect(unreached).toBe(said)
      }
    })

    /* MapLibre's diff replaces a source whose URL changed and keeps the rest,
       so the frame's routes and the layers stay as they were. */
    test('move by setting the style again with only the source’s URL changed', () => {
      const { fire, map } = onDefault()
      const before = map.getStyle()
      maplibre.mapLibreDriver(map).failed?.(() => {})
      fire({ error: { status: 429 }, sourceId: 'openmaptiles' })
      const after = map.getStyle() as typeof before & {
        sources: Record<string, { url?: string }>
      }
      expect(after).toEqual({
        ...before,
        sources: {
          ...before?.sources,
          openmaptiles: { type: 'vector', url: OPENFREEMAP },
        },
      } as never)
    })

    test('stay where they are for a tile that is not there, or a glyph', () => {
      const { fire, map, moved } = onDefault()
      maplibre.mapLibreDriver(map).failed?.(() => {})
      fire({ error: { status: 404 }, sourceId: 'openmaptiles' })
      fire({ error: { status: 0 } })
      expect(moved).toEqual([])
    })

    test('are unreached only when OpenFreeMap goes unanswered too, as with no network', () => {
      const { fire, map, moved } = onDefault()
      let unreached = 0
      maplibre.mapLibreDriver(map).failed?.(() => {
        unreached += 1
      })
      fire({ error: { status: 0 }, sourceId: 'openmaptiles' })
      expect(unreached).toBe(0)
      fire({ error: { status: 0 }, sourceId: 'openmaptiles' })
      expect(moved).toEqual([OPENFREEMAP])
      expect(unreached).toBe(1)
    })

    test('a source the style names no fallback for stays, and is unreached at once', () => {
      const { fire, map, moved } = onDefault(null)
      let unreached = 0
      maplibre.mapLibreDriver(map).failed?.(() => {
        unreached += 1
      })
      fire({ error: { status: 429 }, sourceId: 'openmaptiles' })
      fire({ error: { status: 0 }, sourceId: 'openmaptiles' })
      expect(moved).toEqual([])
      expect(unreached).toBe(1)
    })

    /* `followTheme` builds the style again on every theme change, which named
       Fusion's server again and sent the map back to it. */
    test('stay moved when the style is built again, and a style with tiles of its own keeps them', () => {
      const { fire, map } = onDefault()
      maplibre.mapLibreDriver(map).failed?.(() => {})
      const built = {
        metadata: { 'helix:fallbacks': { openmaptiles: OPENFREEMAP } },
        sources: { openmaptiles: { type: 'vector', url: FUSION } },
      }
      expect(maplibre.keptMoved(map, built)).toBe(built)
      fire({ error: { status: 429 }, sourceId: 'openmaptiles' })
      expect(maplibre.keptMoved(map, built)).toEqual({
        ...built,
        sources: { openmaptiles: { type: 'vector', url: OPENFREEMAP } },
      })
      const own = {
        metadata: {},
        sources: { openmaptiles: { type: 'vector', url: 'https://tiles.test/tiles.json' } },
      }
      expect(maplibre.keptMoved(map, own)).toEqual(own)
    })
  })

  test('the canvas is what it takes out of the tab order', () => {
    const { map } = stand()
    expect(maplibre.mapLibreDriver(map).focusTarget?.()).toBe(map.getCanvas())
  })

  test('its credit is every source’s, heard again as sources arrive, and its control is put back', () => {
    const { fire, map, sources } = stand()
    const control = map.getContainer().querySelector('.maplibregl-ctrl-attrib') as HTMLElement
    let heard = 0
    const credits = maplibre.mapLibreDriver(map).credits?.(() => {
      heard += 1
    })
    expect(control.style.display).toBe('none')
    expect(credits?.read()).toEqual([])
    sources.base = { attribution: '© OpenStreetMap contributors' }
    sources.hills = {}
    // A tile loading is not news for the credit; a source learning its metadata is.
    fire('sourcedata', { sourceDataType: 'content' })
    expect(heard).toBe(0)
    fire('sourcedata', { sourceDataType: 'metadata' })
    expect(heard).toBe(1)
    expect(credits?.read()).toEqual(['© OpenStreetMap contributors'])
    credits?.stop()
    fire('styledata')
    expect(heard).toBe(1)
    expect(control.style.display).toBe('')
  })

  test('routes and areas are MapLibre’s own layers, under the place names', () => {
    const { asked, map, sources, styleLayers } = stand()
    let color = 'rgb(1, 2, 3)'
    const drawn = maplibre.mapLibreDriver(map).layers?.(() => [
      {
        casing: 'rgb(250, 250, 250)',
        color,
        id: 'a',
        kind: 'route',
        label: 'Depot to Mission',
        points: [
          { lat: 1, lng: 2 },
          { lat: 3, lng: 4 },
        ],
      },
      {
        color,
        id: 'b',
        kind: 'area',
        label: 'Zone',
        points: [
          { lat: 0, lng: 0 },
          { lat: 0, lng: 1 },
          { lat: 1, lng: 1 },
        ],
      },
    ])
    expect(styleLayers.map((one) => one.id)).toEqual([
      'land',
      'road',
      'helix-areas',
      'helix-area-edges',
      'helix-route-casings',
      'helix-route-dots',
      'helix-routes',
      'label-city',
      /* The areas' captions over the place names, so a caption is placed
         before a name that would meet it. */
      'helix-area-captions',
    ])
    const data = sources['helix-layers']?.data as {
      features: { geometry: { coordinates: unknown }; properties: { casing?: string } }[]
    }
    // The route's edge travels with it, and an area has none.
    expect(data.features.map((one) => one.properties.casing)).toEqual([
      'rgb(250, 250, 250)',
      undefined,
    ])
    // Longitude first, and an area's ring closed, as GeoJSON has them.
    expect(data.features[0]?.geometry.coordinates).toEqual([
      [2, 1],
      [4, 3],
    ])
    expect(data.features[1]?.geometry.coordinates).toEqual([
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ])
    color = 'rgb(9, 9, 9)'
    drawn?.update()
    expect(asked.at(-1)).toBe('setData helix-layers')
    drawn?.stop()
    expect(styleLayers.map((one) => one.id)).toEqual(['land', 'road', 'label-city'])
    expect(sources['helix-layers']).toBeUndefined()
  })

  test('a style replaced takes the layers with it, and they come back with their colors read again', () => {
    const { fire, map, sources, styleLayers } = stand()
    let read = 0
    maplibre.mapLibreDriver(map).layers?.(() => {
      read += 1
      return [
        {
          color: `rgb(${read}, 0, 0)`,
          id: 'a',
          kind: 'route',
          label: 'R',
          points: [
            { lat: 1, lng: 2 },
            { lat: 3, lng: 4 },
          ],
        },
      ]
    })
    // What `setStyle(…, { diff: true })` does to a style that did not have them.
    for (const id of ['helix-routes', 'helix-area-edges', 'helix-areas']) {
      map.removeLayer(id)
    }
    map.removeSource('helix-layers')
    fire('styledata')
    expect(styleLayers.map((one) => one.id)).toContain('helix-routes')
    const data = sources['helix-layers']?.data as { features: { properties: { color: string } }[] }
    expect(data.features[0]?.properties.color).toBe('rgb(2, 0, 0)')
  })

  test('on a map whose style is still loading, they are drawn when it has', () => {
    const { fire, map, notReady, ready, styleLayers } = stand()
    notReady()
    maplibre.mapLibreDriver(map).layers?.(() => [
      {
        color: 'rgb(1, 2, 3)',
        id: 'a',
        kind: 'route',
        label: 'R',
        points: [
          { lat: 1, lng: 2 },
          { lat: 3, lng: 4 },
        ],
      },
    ])
    fire('styledata')
    expect(styleLayers.map((one) => one.id)).not.toContain('helix-routes')
    ready()
    fire('load')
    expect(styleLayers.map((one) => one.id)).toContain('helix-routes')
  })

  test('the layers it adds are a style MapLibre’s own validator accepts', () => {
    const style = {
      layers: maplibre.LAYERS,
      sources: { 'helix-layers': { data: maplibre.geoJson([]), type: 'geojson' } },
      version: 8,
    }
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('an area’s caption is a point of its own in the data, drawn by a layer the validator accepts', () => {
    const data = maplibre.geoJson([
      {
        caption: {
          anchor: 'bottom',
          at: { lat: 2, lng: 3 },
          halo: '#ffffff',
          ink: '#123456',
          text: 'A',
        },
        color: '#0000ff',
        id: 'a1',
        kind: 'area',
        label: 'Sector A',
        points: [
          { lat: 0, lng: 0 },
          { lat: 0, lng: 1 },
          { lat: 1, lng: 1 },
        ],
      },
    ])
    expect(data.features.map((one) => one.geometry.type)).toEqual(['Polygon', 'Point'])
    expect(data.features[1]).toMatchObject({
      geometry: { coordinates: [3, 2] },
      properties: { anchor: 'bottom', halo: '#ffffff', ink: '#123456', kind: 'caption', text: 'A' },
    })
    const style = {
      glyphs: 'https://example.com/{fontstack}/{range}.pbf',
      layers: [...maplibre.LAYERS, maplibre.captionLayer(['Noto Sans Medium'])],
      sources: { 'helix-layers': { data, type: 'geojson' } },
      version: 8,
    }
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('so do a points layer’s, over a clustered source', () => {
    const spec = {
      casing: '#ffffff',
      cluster: true,
      color: '#0000ff',
      id: 'p1',
      ink: '#ffffff',
      kind: 'points' as const,
      label: 'Cafés',
      points: [{ lat: 1, lng: 2 }],
    }
    const style = {
      glyphs: 'https://example.com/{fontstack}/{range}.pbf',
      layers: maplibre.pointsLayers('p1', spec, ['Noto Sans Regular']),
      sources: {
        'helix-points-p1': {
          cluster: true,
          data: { features: [], type: 'FeatureCollection' },
          type: 'geojson',
        },
      },
      version: 8,
    }
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('fitting is MapLibre’s fitBounds, west-south first, over the page’s motion', () => {
    const { asked, map } = stand()
    maplibre
      .mapLibreDriver(map)
      .fit?.({ northEast: { lat: 3, lng: 4 }, southWest: { lat: 1, lng: 2 } }, 24, glide)
    expect(asked).toEqual(['fitBounds [[2,1],[4,3]] 24 250'])
  })

  test('a points layer is a source of its own, clustered where it asks, over everything the style draws', () => {
    const { asked, map, sources } = stand()
    const points = [
      { lat: 1, lng: 2 },
      { lat: 3, lng: 4 },
    ]
    const spec = {
      casing: 'rgb(255, 255, 255)',
      cluster: true,
      color: 'rgb(0, 0, 255)',
      id: 'p1',
      ink: 'rgb(255, 255, 255)',
      kind: 'points' as const,
      label: 'Cafés',
      points,
    }
    let color = spec.color
    const drawn = maplibre.mapLibreDriver(map).layers?.(() => [{ ...spec, color }])
    expect(asked.filter((one) => one.startsWith('addLayer helix-points'))).toEqual([
      'addLayer helix-points-p1-halo before undefined',
      'addLayer helix-points-p1-clusters before undefined',
      'addLayer helix-points-p1-count before undefined',
      'addLayer helix-points-p1-points before undefined',
    ])
    expect(sources['helix-points-p1']?.data).toMatchObject({
      features: [{ geometry: { coordinates: [2, 1] }, properties: { at: 0 } }, {}],
    })
    // A new color is painted, and the same points are not sent again.
    asked.length = 0
    color = 'rgb(255, 0, 0)'
    drawn?.update()
    expect(asked.some((one) => one.startsWith('setData helix-points'))).toBe(false)
    expect(asked).toContain('setPaintProperty helix-points-p1-points circle-color')
  })

  test('a point pressed is told to the connector, and a count pressed zooms in to where it comes apart', async () => {
    const { asked, fire, map, sources } = stand()
    const pressed: string[] = []
    const found: ReturnType<MapLibreMap['queryRenderedFeatures']> = []
    map.queryRenderedFeatures = () => found
    maplibre.mapLibreDriver(map).layers?.(
      () => [
        {
          cluster: true,
          color: 'rgb(0, 0, 255)',
          id: 'p1',
          kind: 'points',
          label: 'Cafés',
          points: [{ lat: 1, lng: 2 }],
        },
      ],
      { motion: () => null, press: (id, at) => pressed.push(`${id} ${at}`) },
    )
    found.push({
      geometry: { coordinates: [2, 1], type: 'Point' },
      layer: { id: 'helix-points-p1-points' },
      properties: { at: 0 },
    })
    fire('click', { point: { x: 10, y: 10 } })
    expect(pressed).toEqual(['p1 0'])

    found.length = 0
    found.push({
      geometry: { coordinates: [2, 1], type: 'Point' },
      layer: { id: 'helix-points-p1-clusters' },
      properties: { cluster_id: 7 },
    })
    ;(
      sources['helix-points-p1'] as { getClusterExpansionZoom?(id: number): Promise<number> }
    ).getClusterExpansionZoom = async (id) => (id === 7 ? 14 : 0)
    fire('click', { point: { x: 10, y: 10 } })
    await new Promise((done) => setTimeout(done, 0))
    expect(asked.at(-1)).toBe('jumpTo 2,1 14')
    expect(pressed).toHaveLength(1)
  })

  test('what is drawn in view is each point and count once, and a still map says so', () => {
    const { fire, map } = stand()
    const found: ReturnType<MapLibreMap['queryRenderedFeatures']> = [
      {
        geometry: { coordinates: [2, 1], type: 'Point' },
        layer: { id: 'helix-points-p1-points' },
        properties: { at: 3 },
      },
      {
        geometry: { coordinates: [2, 1], type: 'Point' },
        layer: { id: 'helix-points-p1-points' },
        properties: { at: 3 },
      },
      {
        geometry: { coordinates: [5, 6], type: 'Point' },
        layer: { id: 'helix-points-p1-clusters' },
        properties: { cluster_id: 9, point_count: 40 },
      },
    ]
    map.queryRenderedFeatures = () => found
    let settled = 0
    const drawn = maplibre.mapLibreDriver(map).layers?.(
      () => [
        {
          cluster: true,
          color: '#00f',
          id: 'p1',
          kind: 'points',
          label: 'Cafés',
          points: [{ lat: 1, lng: 2 }],
        },
      ],
      { motion: () => null, press: () => {}, settled: () => (settled += 1) },
    )
    expect(drawn?.inView?.('p1')).toEqual([
      { at: 3, place: { lat: 1, lng: 2 } },
      { cluster: 9, count: 40, place: { lat: 6, lng: 5 } },
    ])
    fire('idle')
    expect(settled).toBe(1)
  })

  test('buildings are raised from the style’s own building data, under the routes and areas', () => {
    const { asked, map, styleLayers } = stand()
    styleLayers.splice(1, 0, {
      id: 'building',
      source: 'openmaptiles',
      'source-layer': 'building',
      type: 'fill',
    } as { id: string; type: string })
    let color = 'rgb(40, 40, 40)'
    const drawn = maplibre
      .mapLibreDriver(map)
      .layers?.(() => [{ color, id: 'b', kind: 'buildings', label: '3D buildings', points: [] }])
    expect(styleLayers.map((one) => one.id)).toContain('helix-buildings-b')
    expect(asked).toContain('addLayer helix-buildings-b before helix-areas')
    color = 'rgb(200, 200, 200)'
    drawn?.update()
    expect(asked.at(-1)).toBe('setPaintProperty helix-buildings-b fill-extrusion-color')
    drawn?.stop()
    expect(styleLayers.map((one) => one.id)).not.toContain('helix-buildings-b')
  })

  test('a style without building data raises no buildings', () => {
    const { map, styleLayers } = stand()
    maplibre
      .mapLibreDriver(map)
      .layers?.(() => [
        { color: 'red', id: 'b', kind: 'buildings', label: '3D buildings', points: [] },
      ])
    expect(styleLayers.map((one) => one.id)).not.toContain('helix-buildings-b')
  })

  test('a raster layer loads every frame once and shows one at a time by its opacity', () => {
    const { asked, map, sources, styleLayers } = stand()
    let frame = 1
    const frames = ['https://tiles.test/a/{z}/{x}/{y}.png', 'https://tiles.test/b/{z}/{x}/{y}.png']
    const drawn = maplibre.mapLibreDriver(map).layers?.(() => [
      {
        attribution: 'Radar credit',
        color: 'red',
        frame,
        frames,
        id: 'w',
        kind: 'raster',
        label: 'Weather radar',
        opacity: 0.6,
        points: [],
      },
    ])
    expect(Object.keys(sources)).toEqual(
      expect.arrayContaining(['helix-raster-w-0', 'helix-raster-w-1']),
    )
    expect(styleLayers.map((one) => one.id)).toEqual(
      expect.arrayContaining(['helix-raster-w-0', 'helix-raster-w-1']),
    )
    const added = asked.filter((one) => one.startsWith('addSource helix-raster')).length
    frame = 0
    drawn?.update()
    // The same frames again: no source added, only the opacities set.
    expect(asked.filter((one) => one.startsWith('addSource helix-raster')).length).toBe(added)
    expect(asked.slice(-2)).toEqual([
      'setPaintProperty helix-raster-w-0 raster-opacity',
      'setPaintProperty helix-raster-w-1 raster-opacity',
    ])
    drawn?.stop()
    expect(sources['helix-raster-w-0']).toBeUndefined()
    expect(styleLayers.map((one) => one.id)).not.toContain('helix-raster-w-1')
  })

  test('imagery drawn as the ground goes under the roads, other tiles over them, and a deepest zoom reaches the source', () => {
    const { map, styleLayers } = stand()
    const sent: Record<string, unknown> = {}
    const addSource = map.addSource.bind(map)
    map.addSource = (id, source) => {
      sent[id] = source
      return addSource(id, source)
    }
    maplibre.mapLibreDriver(map).layers?.(() => [
      {
        color: 'red',
        frame: 0,
        frames: ['https://tiles.test/radar/{z}/{x}/{y}.png'],
        id: 'w',
        kind: 'raster',
        label: 'Weather radar',
        points: [],
      },
      {
        color: 'red',
        frame: 0,
        frames: ['https://tiles.test/photo/{z}/{y}/{x}.jpg'],
        ground: true,
        id: 'p',
        kind: 'raster',
        label: 'Satellite imagery',
        maxZoom: 16,
        minZoom: 15,
        points: [],
      },
    ])
    const order = styleLayers.map((one) => one.id)
    expect(order.indexOf('helix-raster-p-0')).toBeLessThan(order.indexOf('road'))
    expect(order.indexOf('helix-raster-w-0')).toBeGreaterThan(order.indexOf('road'))
    expect(order.indexOf('helix-raster-w-0')).toBeLessThan(order.indexOf('label-city'))
    expect(sent['helix-raster-p-0']).toMatchObject({ maxzoom: 16, minzoom: 15 })
    expect(sent['helix-raster-w-0']).not.toHaveProperty('maxzoom')
    expect(sent['helix-raster-w-0']).not.toHaveProperty('minzoom')
  })

  test('terrain is shaded under the roads, raised from a source of its own, and laid flat when it goes', () => {
    const { map, sources, styleLayers } = stand()
    const held: { terrain: { exaggeration?: number; source: string } | null } = { terrain: null }
    const sent: Record<string, unknown> = {}
    const addSource = map.addSource.bind(map)
    map.addSource = (id, source) => {
      sent[id] = source
      return addSource(id, source)
    }
    map.getTerrain = () => held.terrain
    map.setTerrain = (next) => {
      held.terrain = next
    }
    let raised = true
    const drawn = maplibre.mapLibreDriver(map).layers?.(() => [
      {
        attribution: 'Elevation credit',
        color: 'rgba(0, 0, 0, 0.4)',
        encoding: 'terrarium',
        exaggeration: 1.5,
        highlight: 'rgba(255, 255, 255, 0.25)',
        id: 't',
        kind: 'terrain',
        label: 'Terrain',
        maxZoom: 15,
        points: [],
        raised,
        src: 'https://tiles.test/dem/{z}/{x}/{y}.png',
      },
    ])
    const order = styleLayers.map((one) => one.id)
    expect(order.indexOf('helix-terrain-t')).toBeLessThan(order.indexOf('road'))
    expect(sent['helix-terrain-t-shade']).toMatchObject({
      attribution: 'Elevation credit',
      encoding: 'terrarium',
      maxzoom: 15,
      type: 'raster-dem',
    })
    expect(held.terrain).toEqual({ exaggeration: 1.5, source: 'helix-terrain-t-dem' })

    raised = false
    drawn?.update()
    expect(held.terrain).toBeNull()
    expect(sources['helix-terrain-t-dem']).toBeUndefined()
    expect(styleLayers.map((one) => one.id)).toContain('helix-terrain-t')

    drawn?.stop()
    expect(styleLayers.map((one) => one.id)).not.toContain('helix-terrain-t')
    expect(sources['helix-terrain-t-shade']).toBeUndefined()
  })

  test('looking straight down, buildings and raised ground lie flat, and they stand when the map tilts', () => {
    const { asked, fire, map, styleLayers } = stand()
    styleLayers.splice(1, 0, {
      id: 'building',
      source: 'openmaptiles',
      'source-layer': 'building',
      type: 'fill',
    } as { id: string; type: string })
    let pitch = 0
    map.getPitch = () => pitch
    const held: { terrain: { exaggeration?: number; source: string } | null } = { terrain: null }
    map.getTerrain = () => held.terrain
    map.setTerrain = (next) => {
      held.terrain = next
    }
    const added: Record<string, unknown> = {}
    const addLayer = map.addLayer.bind(map)
    map.addLayer = (layer, before) => {
      added[(layer as unknown as { id: string }).id] = layer
      return addLayer(layer, before)
    }
    maplibre.mapLibreDriver(map).layers?.(() => [
      { color: 'gray', id: 'b', kind: 'buildings', label: '3D buildings', points: [] },
      {
        color: 'black',
        id: 't',
        kind: 'terrain',
        label: 'Terrain',
        points: [],
        raised: true,
        src: 'https://tiles.test/dem/{z}/{x}/{y}.png',
      },
    ])
    expect(added['helix-buildings-b']).toMatchObject({ layout: { visibility: 'none' } })
    expect(held.terrain).toBeNull()

    pitch = 50
    fire('move')
    expect(asked).toContain('setLayoutProperty helix-buildings-b visibility visible')
    expect(held.terrain).toEqual({ exaggeration: 1, source: 'helix-terrain-t-dem' })

    pitch = 0
    fire('move')
    expect(asked.at(-1)).toBe('setLayoutProperty helix-buildings-b visibility none')
    expect(held.terrain).toBeNull()
  })

  test('imagery goes over the style’s flat buildings and under its first line after them', () => {
    const { map, styleLayers } = stand()
    styleLayers.splice(1, 0, { id: 'waterway', type: 'line' }, { id: 'building', type: 'fill' })
    maplibre.mapLibreDriver(map).layers?.(() => [
      {
        color: 'red',
        frame: 0,
        frames: ['https://tiles.test/photo/{z}/{y}/{x}.jpg'],
        ground: true,
        id: 'p',
        kind: 'raster',
        label: 'Satellite imagery',
        points: [],
      },
    ])
    const order = styleLayers.map((one) => one.id)
    expect(order.indexOf('helix-raster-p-0')).toBeGreaterThan(order.indexOf('building'))
    expect(order.indexOf('helix-raster-p-0')).toBeLessThan(order.indexOf('road'))
  })

  /* A page adds layers of its own to the map: a fill for its counties over
     everything, or one under the roads. Each was taken for the last of the
     style's land, and imagery was drawn over the page's own data. */
  describe('on a map the page has added layers to', () => {
    const LAND = [
      { id: 'land', type: 'background' },
      { id: 'landcover', source: 'openmaptiles', 'source-layer': 'landcover', type: 'fill' },
      { id: 'building', type: 'fill' },
    ]
    const OVER = [
      { id: 'road', type: 'line' },
      { id: 'label-city', type: 'symbol' },
    ]
    type Layer = { id: string; type: string }
    const layer = (kind: string, more: Record<string, unknown> = {}): MapLayerSpec =>
      ({ color: 'rgb(120, 90, 60)', id: 'x', kind, label: kind, points: [], ...more }) as never
    const IMAGERY = layer('raster', {
      frame: 0,
      frames: ['https://tiles.test/photo/{z}/{y}/{x}.jpg'],
      ground: true,
      id: 'p',
    })
    const DEM = 'https://tiles.test/dem/{z}/{x}/{y}.png'
    /** Each layer placed over the land, by name, with the id the driver gives it. */
    const GROUND: [string, MapLayerSpec, string][] = [
      ['imagery', IMAGERY, 'helix-raster-p-0'],
      ['land cover', layer('landcover'), 'helix-landcover-x'],
      ['contour lines', layer('contours', { src: DEM }), 'helix-contours-x'],
      ['contour labels', layer('contours', { src: DEM }), 'helix-contours-x-label'],
      ['shaded terrain', layer('terrain', { src: DEM }), 'helix-terrain-x'],
    ]
    /** A map that keeps the style it was set with, as MapLibre does, whatever is added to it. */
    const styled = () => {
      const made = stand()
      const restyle = (): void => {
        made.styleLayers.splice(0, made.styleLayers.length, ...LAND, ...OVER)
        for (const id of Object.keys(made.sources)) {
          delete made.sources[id]
        }
        made.map.style = { stylesheet: { layers: [...LAND, ...OVER] } }
      }
      restyle()
      const order = (): string[] => made.styleLayers.map((one) => one.id)
      const addUnder = (one: Layer, before?: string): void => {
        made.map.addLayer(one as never, before)
      }
      return { ...made, addUnder, order, restyle }
    }

    for (const [name, spec, id] of GROUND) {
      test(`${name}: stays over the land and under the roads, with a fill of the page’s on top`, () => {
        const { addUnder, map, order } = styled()
        addUnder({ id: 'track', type: 'line' })
        addUnder({ id: 'county', type: 'fill' })
        maplibre.mapLibreDriver(map).layers?.(() => [spec])
        expect(order()).toContain(id)
        expect(order().indexOf(id)).toBeGreaterThan(order().indexOf('building'))
        expect(order().indexOf(id)).toBeLessThan(order().indexOf('road'))
      })

      test(`${name}: stays under a fill the page put under the roads`, () => {
        const { addUnder, map, order } = styled()
        addUnder({ id: 'county', type: 'fill' }, 'road')
        maplibre.mapLibreDriver(map).layers?.(() => [spec])
        expect(order()).toContain(id)
        expect(order().indexOf(id)).toBeGreaterThan(order().indexOf('building'))
        expect(order().indexOf(id)).toBeLessThan(order().indexOf('county'))
      })
    }

    test('imagery turned off and on goes back where it was', () => {
      const { addUnder, map, order } = styled()
      let shown = true
      const drawn = maplibre.mapLibreDriver(map).layers?.(() => (shown ? [IMAGERY] : []))
      addUnder({ id: 'county', type: 'fill' })
      const before = order()
      shown = false
      drawn?.update()
      expect(order()).not.toContain('helix-raster-p-0')
      shown = true
      drawn?.update()
      expect(order()).toEqual(before)
    })

    test('imagery goes back over the land when the style is set again, before or after the page’s own', () => {
      for (const first of ['the page', 'the frame']) {
        const { addUnder, fire, map, order, restyle } = styled()
        addUnder({ id: 'county', type: 'fill' })
        maplibre.mapLibreDriver(map).layers?.(() => [IMAGERY])
        restyle()
        if (first === 'the page') {
          addUnder({ id: 'county', type: 'fill' })
          fire('styledata')
        } else {
          fire('styledata')
          addUnder({ id: 'county', type: 'fill' })
        }
        expect(order().indexOf('helix-raster-p-0')).toBe(order().indexOf('building') + 1)
        expect(order().indexOf('helix-raster-p-0')).toBeLessThan(order().indexOf('road'))
      }
    })

    /* The move sets the style as it stands, the page's layers and all, so
       MapLibre's own copy has them from then on. */
    test('imagery goes over the land after the default tiles moved to their fallback', () => {
      const { addUnder, fire, map, order } = styled()
      const current = map.getStyle
      map.getStyle = () => ({
        ...current(),
        metadata: { 'helix:fallbacks': { openmaptiles: 'https://tiles.openfreemap.org/planet' } },
        sources: { openmaptiles: { url: 'https://tiles.fusion.dev/basemap/2026-11-22.json' } },
      })
      let moved = 0
      map.setStyle = (next) => {
        moved += 1
        map.style = { stylesheet: structuredClone(next) }
      }
      const driver = maplibre.mapLibreDriver(map)
      driver.failed?.(() => {})
      addUnder({ id: 'county', type: 'fill' })
      fire('error', { error: { status: 503 }, sourceId: 'openmaptiles' })
      expect(moved).toBe(1)
      driver.layers?.(() => [IMAGERY])
      expect(order().indexOf('helix-raster-p-0')).toBe(order().indexOf('building') + 1)
    })

    test('the page’s fill stays its own after the move where MapLibre builds the style from scratch', () => {
      const { addUnder, fire, map, order } = styled()
      const current = map.getStyle
      map.getStyle = () => ({
        ...current(),
        metadata: { 'helix:fallbacks': { openmaptiles: 'https://tiles.openfreemap.org/planet' } },
        sources: { openmaptiles: { url: 'https://tiles.fusion.dev/basemap/2026-11-22.json' } },
      })
      let built = (): void => {}
      map.setStyle = (next) => {
        map.style = {}
        built = () => {
          map.style = { stylesheet: { ...(next as { layers: Layer[] }) } }
        }
      }
      const driver = maplibre.mapLibreDriver(map)
      driver.failed?.(() => {})
      addUnder({ id: 'county', type: 'fill' })
      fire('error', { error: { status: 503 }, sourceId: 'openmaptiles' })
      built()
      driver.layers?.(() => [IMAGERY])
      expect(order().indexOf('helix-raster-p-0')).toBe(order().indexOf('building') + 1)
    })

    /* A page may start from a style with nothing in it, or a background, and
       add its whole map with `addLayer`. */
    for (const [name, sheet] of [
      ['nothing', []],
      ['a background alone', LAND.slice(0, 1)],
    ] as const) {
      test(`a style of ${name}: the map the page built on it is the base map`, () => {
        const { asked, map, order } = styled()
        map.style = { stylesheet: { layers: [...sheet] } }
        const driver = maplibre.mapLibreDriver(map)
        driver.layers?.(() => [
          IMAGERY,
          layer('terrain', { src: DEM }),
          layer('contours', { src: DEM }),
        ])
        expect(order().filter((id) => !/^helix-(area|route)/.test(id))).toEqual([
          'land',
          'landcover',
          'building',
          'helix-raster-p-0',
          'helix-terrain-x',
          'helix-contours-x',
          'helix-contours-x-label',
          'road',
          'label-city',
        ])
        map.getLayoutProperty = () => 'visible'
        map.setLayoutProperty = (id, _name, value) => {
          asked.push(`${id} ${value}`)
        }
        asked.length = 0
        driver.labels?.(false)
        expect(asked).toEqual(['road none', 'label-city none'])
      })
    }

    test('two land covers keep the frame’s order under the water, whichever was turned on first', () => {
      const [first, second] = [layer('landcover', { id: 'a' }), layer('landcover', { id: 'b' })]
      for (const pressed of [first, second]) {
        const { map, order, styleLayers } = styled()
        styleLayers.splice(2, 0, { id: 'water', 'source-layer': 'water', type: 'fill' } as never)
        let on = [pressed]
        const drawn = maplibre.mapLibreDriver(map).layers?.(() => on)
        on = [first, second]
        drawn?.update()
        expect(order().slice(0, 5)).toEqual([
          'land',
          'landcover',
          'helix-landcover-a',
          'helix-landcover-b',
          'water',
        ])
      }
    })

    test('the Satellite map type hides the style’s roads and names, and leaves the page’s lines and names as they are', () => {
      const { addUnder, asked, map } = styled()
      addUnder({ id: 'track', type: 'line' })
      addUnder({ id: 'track-name', type: 'symbol' })
      const driver = maplibre.mapLibreDriver(map)
      const shown = new Map<string, unknown>([['track-name', 'none']])
      map.getLayoutProperty = (id) => shown.get(id) ?? 'visible'
      map.setLayoutProperty = (id, _name, value) => {
        shown.set(id, value)
        asked.push(`${id} ${value}`)
      }
      asked.length = 0
      driver.labels?.(false)
      expect(asked).toEqual(['road none', 'label-city none'])
      driver.labels?.(true)
      expect(asked.slice(2)).toEqual(['road visible', 'label-city visible'])
    })

    /* A layer turned on went over the ones already drawn, so imagery turned on
       after the shading covered it, and a page loaded with both did not. */
    test('layers are drawn in one order, whichever was turned on first', () => {
      const radar = (id: string): MapLayerSpec =>
        layer('raster', { frame: 0, frames: [`https://tiles.test/${id}/{z}/{x}/{y}.png`], id })
      const all = [
        layer('contours', { src: DEM }),
        radar('rain'),
        IMAGERY,
        layer('terrain', { src: DEM }),
        layer('landcover'),
        radar('wind'),
      ]
      const orders = (left: MapLayerSpec[]): MapLayerSpec[][] =>
        left.length === 0
          ? [[]]
          : left.flatMap((one) =>
              orders(left.filter((other) => other !== one)).map((rest) => [one, ...rest]),
            )
      const drawnBy = (pressed: MapLayerSpec[]): string[] => {
        const { map, order } = styled()
        const on = new Set<MapLayerSpec>()
        const drawn = maplibre.mapLibreDriver(map).layers?.(() => all.filter((one) => on.has(one)))
        for (const one of pressed) {
          on.add(one)
          drawn?.update()
        }
        return order().filter((id) => !/^helix-(area|route)/.test(id))
      }
      const wrong = orders(all).filter(
        (pressed) =>
          drawnBy(pressed).join() !==
          [
            'land',
            'landcover',
            'building',
            'helix-landcover-x',
            'helix-raster-p-0',
            'helix-terrain-x',
            'helix-contours-x',
            'helix-contours-x-label',
            'road',
            'helix-raster-rain-0',
            'helix-raster-wind-0',
            'label-city',
          ].join(),
      )
      expect(wrong.map((pressed) => pressed.map((one) => `${one.kind} ${one.id}`).join())).toEqual(
        [],
      )
    })

    const pictured = async (sheet?: Layer[]) => {
      const drawn: { layers: Layer[]; sources: Record<string, unknown> }[] = []
      class Picture {
        constructor(options?: { style: (typeof drawn)[number] }) {
          if (options) {
            drawn.push(options.style)
          }
        }
        getCanvas(): unknown {
          return { toDataURL: () => 'data:' }
        }
        getStyle(): undefined {
          return undefined
        }
        on(): void {}
        once(_: string, done: () => void): void {
          done()
        }
        remove(): void {}
      }
      const { addUnder, map: plain } = styled()
      if (sheet) {
        plain.style = { stylesheet: { layers: sheet } }
      }
      addUnder({ id: 'track', type: 'line' })
      addUnder({ id: 'county', source: 'counties', type: 'fill' } as Layer)
      const map = Object.assign(new Picture() as unknown as MapLibreMap, plain, {
        getCenter: () => ({ lat: 0, lng: 0 }),
        getStyle: () => ({
          layers: plain.getStyle()?.layers,
          sources: { counties: { type: 'geojson' }, openmaptiles: { type: 'vector' } },
        }),
        getZoom: () => 12,
      })
      await maplibre.mapLibreDriver(map).previews?.({
        imagery: { src: 'https://tiles.test/photo/{z}/{y}/{x}.jpg' },
        types: ['standard', 'satellite'],
      } as never)
      return drawn
    }

    test('a picture of a map type drawn on an empty style has the map the page built', async () => {
      const [standard] = await pictured([])
      expect(standard?.layers.map((one) => one.id)).toEqual([
        'land',
        'landcover',
        'building',
        'road',
        'label-city',
        'track',
        'county',
      ])
    })

    test('a picture of a map type is drawn of the style alone, its imagery over the land', async () => {
      const drawn = await pictured()
      expect(drawn.map(({ layers }) => layers.map((one) => one.id))).toEqual([
        ['land', 'landcover', 'building', 'road', 'label-city'],
        ['land', 'landcover', 'building', 'helix-picture-imagery', 'road', 'label-city'],
      ])
      expect(Object.keys(drawn[1]?.sources ?? {})).toEqual([
        'openmaptiles',
        'helix-picture-imagery',
      ])
    })
  })

  test('land cover is laid over the style’s own and its parks, under its water, and contour lines under the roads, empty while zoomed out', () => {
    const { map, sources, styleLayers } = stand()
    styleLayers.splice(
      1,
      0,
      { id: 'landcover', source: 'openmaptiles', 'source-layer': 'landcover', type: 'fill' } as {
        id: string
        type: string
      },
      { id: 'park', type: 'fill' },
      { id: 'water', 'source-layer': 'water', type: 'fill' } as { id: string; type: string },
    )
    const added: Record<string, unknown> = {}
    const addLayer = map.addLayer.bind(map)
    map.addLayer = (layer, before) => {
      added[(layer as unknown as { id: string }).id] = layer
      return addLayer(layer, before)
    }
    const data: unknown[] = []
    const addSource = map.addSource.bind(map)
    map.addSource = (id, source) => {
      addSource(id, source)
      const made = sources[id] as { setData?(next: unknown): unknown }
      made.setData = (next) => data.push(next)
    }
    map.getZoom = () => 6
    maplibre.mapLibreDriver(map).layers?.(() => [
      { color: 'rgb(250, 250, 250)', id: 'l', kind: 'landcover', label: 'Land cover', points: [] },
      {
        color: 'rgb(120, 90, 60)',
        id: 'c',
        kind: 'contours',
        label: 'Contour lines',
        points: [],
        src: 'https://tiles.test/dem/{z}/{x}/{y}.png',
        unit: 'feet',
      },
    ])
    const order = styleLayers.map((one) => one.id)
    expect(order.indexOf('helix-landcover-l')).toBe(order.indexOf('park') + 1)
    expect(order.indexOf('helix-landcover-l')).toBe(order.indexOf('water') - 1)
    expect(order.indexOf('helix-contours-c')).toBeLessThan(order.indexOf('road'))
    expect(order.indexOf('helix-contours-c-label')).toBeLessThan(order.indexOf('road'))
    expect(JSON.stringify(added['helix-landcover-l'])).toContain('wood')
    expect(JSON.stringify(added['helix-contours-c-label'])).toContain(' ft')
    expect(data.at(-1)).toEqual({ features: [], type: 'FeatureCollection' })
  })

  test('the buildings and raster layers it adds are a style MapLibre’s own validator accepts', () => {
    const style = {
      layers: [
        maplibre.buildingsExtrusion(
          { color: '#888888', id: 'b', kind: 'buildings', label: '', points: [] },
          'openmaptiles',
        ),
        {
          id: 'helix-raster-w-0',
          paint: { 'raster-fade-duration': 0, 'raster-opacity': 0.7 },
          source: 'helix-raster-w-0',
          type: 'raster',
        },
      ],
      sources: {
        'helix-raster-w-0': {
          tileSize: 256,
          tiles: ['https://tiles.test/{z}/{x}/{y}.png'],
          type: 'raster',
        },
        openmaptiles: { type: 'vector', url: 'https://tiles.test/planet' },
      },
      version: 8,
    }
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('the terrain it adds, raised, is a style MapLibre’s own validator accepts', () => {
    const { map } = stand()
    const layers: unknown[] = []
    const sources: Record<string, unknown> = {}
    const held: { terrain: unknown } = { terrain: undefined }
    const addLayer = map.addLayer.bind(map)
    const addSource = map.addSource.bind(map)
    map.addLayer = (layer, before) => {
      layers.push(layer)
      return addLayer(layer, before)
    }
    map.addSource = (id, source) => {
      sources[id] = source
      return addSource(id, source)
    }
    map.setTerrain = (terrain) => {
      held.terrain = terrain
    }
    maplibre.mapLibreDriver(map).layers?.(() => [
      {
        color: 'rgba(0, 0, 0, 0.4)',
        encoding: 'terrarium',
        exaggeration: 1.5,
        highlight: 'rgba(255, 255, 255, 0.25)',
        id: 't',
        kind: 'terrain',
        label: 'Terrain',
        maxZoom: 15,
        points: [],
        raised: true,
        src: 'https://tiles.test/dem/{z}/{x}/{y}.png',
      },
    ])
    const style = {
      layers: layers.filter((layer) => (layer as { type: string }).type === 'hillshade'),
      sources: Object.fromEntries(
        Object.entries(sources).filter(([id]) => id.startsWith('helix-terrain')),
      ),
      terrain: held.terrain,
      version: 8,
    }
    expect(style.layers).toHaveLength(1)
    expect(validateStyleMin(style as never)).toEqual([])
  })

  test('a rotate or tilt during a glide aims from where the glide is headed, a tilt can go to an angle, and tilting stops at flat', () => {
    const { asked, map } = stand()
    const driver = maplibre.mapLibreDriver(map)
    driver.rotate?.({ by: 15 }, glide)
    driver.rotate?.({ by: 15 }, glide)
    driver.tilt?.({ by: 10 }, glide)
    driver.rotate?.({ to: 0 }, null)
    driver.tilt?.({ by: -40 }, null)
    driver.tilt?.({ to: 50 }, null)
    expect(asked).toEqual([
      'easeTo bearing 45 pitch 20 250',
      'easeTo bearing 60 pitch 20 250',
      'easeTo bearing 60 pitch 30 250',
      'easeTo bearing 0 pitch 30 undefined',
      'easeTo bearing 30 pitch 0 undefined',
      'easeTo bearing 30 pitch 50 undefined',
    ])
  })
})
