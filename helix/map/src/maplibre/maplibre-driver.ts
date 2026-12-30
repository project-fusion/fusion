import { watchTheme } from '@fusion.dev/helix-core'
import type {
  MapDriver,
  MapInView,
  MapLayerSpec,
  MapPadding,
  MapType,
} from '../connect-map/connect-map.js'
import {
  type ContourLine,
  contourInterval,
  contoursOf,
  type HeightEncoding,
  type HeightTile,
  heightsFrom,
  joinedAcross,
  tilesCovering,
} from '../contours/contours.js'
import type { MapMotion } from '../motion/motion.js'
import { colorsNow, type MapColors, mapColorsFrom, PATIENCE } from '../style/map-colors.js'
import type { MapImage } from '../style/map-style.js'
import { cssColor, mix, oklch, parseColor, type Rgb } from '../style/oklab.js'
import { drawMapImage, IMAGE_RATIO } from './map-images.js'

/** What MapLibre hands a listener, as far as the driver reads it. */
interface MapLibreEvent {
  /** On `error`: what went wrong, with `status` 0 for a request that never got an answer. */
  error?: { status?: number }
  /** On `error`: the source it was loading, absent for the style's own glyphs and sprites. */
  sourceId?: string
  /** On `styleimagemissing`: the image a layer names and the style has not got. */
  id?: string
  /** On a press or a move: where the pointer is, in the map's box. */
  point?: { x: number; y: number }
  /** On `sourcedata`: `metadata` where a source learned its TileJSON, credit and all. */
  sourceDataType?: string
  /** On `sourcedata`: the tile that arrived, absent where the source said something else. */
  tile?: unknown
}

/** The frame's routes and areas, as MapLibre draws GeoJSON. */
interface GeoJson {
  features: (
    | {
        geometry: { coordinates: unknown; type: 'LineString' | 'Polygon' }
        properties: {
          casing?: string
          color: string
          faded?: boolean
          kind: 'area' | 'route'
          label: string
          pattern?: 'dotted'
        }
        type: 'Feature'
      }
    | {
        geometry: { coordinates: [number, number]; type: 'Point' }
        properties: {
          anchor: 'bottom' | 'center'
          halo: string
          ink: string
          kind: 'caption'
          text: string
        }
        type: 'Feature'
      }
  )[]
  type: 'FeatureCollection'
}

/**
 * A style layer as far as the driver writes one: a fill or a line, which
 * MapLibre types apart and so must this.
 */
type MapLibreLayer =
  | { filter: unknown[]; id: string; paint: Record<string, unknown>; source: string; type: 'fill' }
  | {
      filter: unknown[]
      id: string
      layout: Record<string, unknown>
      paint: Record<string, unknown>
      source: string
      type: 'line'
    }

/** Where the frame's routes and areas are drawn from, one source for all of them. */
const SOURCE = 'helix-layers'

/** Their layers, from the bottom up: areas under their own edges, routes over both. */
export const LAYERS: MapLibreLayer[] = [
  {
    filter: ['==', ['get', 'kind'], 'area'],
    id: 'helix-areas',
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 },
    source: SOURCE,
    type: 'fill',
  },
  {
    filter: ['==', ['get', 'kind'], 'area'],
    id: 'helix-area-edges',
    layout: { 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 },
    source: SOURCE,
    type: 'line',
  },
  /* **A casing under each route that has one**, wider by an edge's width
     either side, so a route in the brand is not one more brand road. */
  {
    filter: ['all', ['==', ['get', 'kind'], 'route'], ['has', 'casing']],
    id: 'helix-route-casings',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'casing'],
      'line-opacity': ['case', ['boolean', ['get', 'faded'], false], 0.4, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 5.5, 14, 9],
    },
    source: SOURCE,
    type: 'line',
  },
  /* **A dotted leg in a layer of its own**: MapLibre takes a dash pattern
     per layer and not per line, so the dotted legs cannot share the solid
     routes' layer. Dashes of no length with round caps are dots. */
  {
    filter: ['all', ['==', ['get', 'kind'], 'route'], ['==', ['get', 'pattern'], 'dotted']],
    id: 'helix-route-dots',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-dasharray': [0, 2],
      'line-opacity': ['case', ['boolean', ['get', 'faded'], false], 0.4, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 14, 5],
    },
    source: SOURCE,
    type: 'line',
  },
  {
    filter: ['all', ['==', ['get', 'kind'], 'route'], ['!=', ['get', 'pattern'], 'dotted']],
    id: 'helix-routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    /* The part of a route already traveled, quieter than the part ahead. */
    paint: {
      'line-color': ['get', 'color'],
      'line-opacity': ['case', ['boolean', ['get', 'faded'], false], 0.4, 1],
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 14, 5],
    },
    source: SOURCE,
    type: 'line',
  },
]

/**
 * The areas' captions, a layer of their own over the place names, so a
 * caption is placed before a street's name that would meet it, and never
 * hidden for one: a sector's letter is what the reader is looking for.
 */
const CAPTIONS = 'helix-area-captions'

/** The caption layer, in the face the style draws its names in. */
export const captionLayer = (font: readonly string[]): Record<string, unknown> => ({
  filter: ['==', ['get', 'kind'], 'caption'],
  id: CAPTIONS,
  layout: {
    'text-allow-overlap': true,
    'text-anchor': ['get', 'anchor'],
    'text-field': ['get', 'text'],
    'text-font': font,
    /* Words above a place stand a little clear of it. */
    'text-offset': [
      'case',
      ['==', ['get', 'anchor'], 'bottom'],
      ['literal', [0, -0.3]],
      ['literal', [0, 0]],
    ],
    'text-size': 14,
  },
  paint: { 'text-color': ['get', 'ink'], 'text-halo-color': ['get', 'halo'], 'text-halo-width': 2 },
  source: SOURCE,
  type: 'symbol',
})

/**
 * The face the style draws its names in, a heavier one where it has one, as
 * a caption is short and has to be found: from the style's own symbol
 * layers, since a face it does not have is a request for glyphs that fails.
 */
const faceOf = (map: MapLibreMap): string[] => {
  const faces = (map.getStyle()?.layers ?? [])
    .filter((layer) => layer.type === 'symbol')
    .map((layer) => (layer.layout as Record<string, unknown> | undefined)?.['text-font'])
    .filter(
      (face): face is string[] =>
        Array.isArray(face) &&
        face.every((one) => typeof one === 'string') &&
        !face.some((one) => /italic/i.test(one)),
    )
  return (
    faces.find((face) => face.some((one) => /medium|semibold|bold/i.test(one))) ??
    faces[0] ?? ['Noto Sans Regular']
  )
}

/** The routes and areas as GeoJSON, longitude first, an area's ring closed as GeoJSON requires. */
export const geoJson = (layers: MapLayerSpec[]): GeoJson => ({
  features: layers.flatMap((layer): GeoJson['features'] => {
    if (layer.kind !== 'area' && layer.kind !== 'route') {
      return []
    }
    const coordinates = layer.points.map(({ lat, lng }) => [lng, lat])
    const caption = layer.caption
      ? [
          {
            geometry: {
              coordinates: [layer.caption.at.lng, layer.caption.at.lat] as [number, number],
              type: 'Point' as const,
            },
            properties: {
              anchor: layer.caption.anchor,
              halo: layer.caption.halo,
              ink: layer.caption.ink,
              kind: 'caption' as const,
              text: layer.caption.text,
            },
            type: 'Feature' as const,
          },
        ]
      : []
    const shape = {
      geometry:
        layer.kind === 'route'
          ? { coordinates, type: 'LineString' as const }
          : { coordinates: [[...coordinates, coordinates[0]]], type: 'Polygon' as const },
      properties: {
        ...(layer.casing ? { casing: layer.casing } : {}),
        color: layer.color,
        ...(layer.faded ? { faded: true } : {}),
        ...(layer.pattern ? { pattern: layer.pattern } : {}),
        kind: layer.kind,
        label: layer.label,
      },
      type: 'Feature' as const,
    }
    return [shape, ...caption]
  }),
  type: 'FeatureCollection',
})

/** A buildings layer's style layer, one per element. */
const buildingsLayer = (id: string): string => `helix-buildings-${id}`

/** The kinds of layer drawn apart from the routes, areas, and points. */
const EXTRAS = new Set<MapLayerSpec['kind']>([
  'buildings',
  'contours',
  'landcover',
  'raster',
  'terrain',
])

/** A contours layer's lines and their labels, one GeoJSON source for both. */
const contoursSource = (id: string): string => `helix-contours-${id}`

/** A land cover layer's fill. */
const landcoverLayer = (id: string): string => `helix-landcover-${id}`

/**
 * The covers the schema names, each a color mixed into the land by how much
 * it covers the ground, at a lightness between a light and a dark land:
 * forest greener than grass, farmland wheat, sand tan, rock gray, ice pale.
 */
const COVERS: readonly [string, Rgb, number][] = [
  ['wood', oklch(0.55, 0.11, 145), 0.42],
  ['grass', oklch(0.68, 0.1, 130), 0.3],
  ['farmland', oklch(0.75, 0.08, 90), 0.32],
  ['wetland', oklch(0.62, 0.07, 185), 0.35],
  ['sand', oklch(0.8, 0.06, 80), 0.4],
  ['rock', oklch(0.62, 0.015, 60), 0.35],
  ['ice', oklch(0.93, 0.03, 230), 0.55],
]

/** No lines, for a contours layer while the map is too far out to draw any. */
const NO_LINES = { features: [], type: 'FeatureCollection' }

/** A terrain layer's hill shading, one style layer. */
const terrainLayer = (id: string): string => `helix-terrain-${id}`

/**
 * A terrain layer's sources: one for the shading and one for the raised
 * ground, since MapLibre draws both better from sources of their own.
 */
const terrainSource = (id: string, use: 'dem' | 'shade'): string => `helix-terrain-${id}-${use}`

/** A raster layer's frame, one source and one style layer each, so every frame's tiles stay loaded. */
const rasterFrame = (id: string, at: number): string => `helix-raster-${id}-${at}`

/** The lowest layer a kind of extra draws, whose absence means it is not drawn. */
const firstLayerOf = (kind: MapLayerSpec['kind'], id: string): string =>
  kind === 'buildings'
    ? buildingsLayer(id)
    : kind === 'contours'
      ? contoursSource(id)
      : kind === 'landcover'
        ? landcoverLayer(id)
        : kind === 'terrain'
          ? terrainLayer(id)
          : rasterFrame(id, 0)

/**
 * The buildings raised to the heights the tiles record, where the tiles mark a
 * building as one to raise.
 */
export const buildingsExtrusion = (spec: MapLayerSpec, source: string) => ({
  filter: ['!=', ['get', 'hide_3d'], true],
  id: buildingsLayer(spec.id),
  minzoom: 13,
  paint: {
    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
    'fill-extrusion-color': spec.color,
    'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0],
    'fill-extrusion-opacity': 0.9,
  },
  source,
  'source-layer': 'building',
  type: 'fill-extrusion' as const,
})

/** A points layer's source, one each, since MapLibre clusters by source. */
const pointsSource = (id: string): string => `helix-points-${id}`

/**
 * A points layer's points as GeoJSON, each carrying where it is in the list,
 * which is how a press finds it again.
 */
const pointsJson = (points: MapLayerSpec['points']) => ({
  features: points.map(({ lat, lng }, at) => ({
    geometry: { coordinates: [lng, lat], type: 'Point' as const },
    properties: { at },
    type: 'Feature' as const,
  })),
  type: 'FeatureCollection' as const,
})

/**
 * A points layer's style layers, bottom up: a halo round each count, the
 * count's circle, the count, and the points on their own. **A count grows by
 * the step**, so a hundred reads larger than ten at a glance rather than by
 * its figures alone; **its figures take the style's own face**, the one its
 * place names are set in, since a style carries only the faces it names.
 */
export const pointsLayers = (
  id: string,
  spec: MapLayerSpec,
  font: unknown,
): {
  id: string
  layout?: Record<string, unknown>
  paint: Record<string, unknown>
  type: string
}[] => {
  const source = pointsSource(id)
  const clustered = ['has', 'point_count']
  const size = ['step', ['get', 'point_count'], 14, 25, 17, 100, 21, 1000, 26]
  return [
    {
      id: `${source}-halo`,
      paint: {
        'circle-color': spec.color,
        'circle-opacity': 0.22,
        'circle-radius': ['+', size, 6],
      },
      type: 'circle',
    },
    {
      id: `${source}-clusters`,
      paint: {
        'circle-color': spec.color,
        'circle-radius': size,
        'circle-stroke-color': spec.casing ?? spec.color,
        'circle-stroke-width': 2,
      },
      type: 'circle',
    },
    {
      id: `${source}-count`,
      layout: {
        'text-allow-overlap': true,
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': font,
        'text-size': 12,
      },
      paint: { 'text-color': spec.ink ?? '#ffffff' },
      type: 'symbol',
    },
    {
      id: `${source}-points`,
      paint: {
        'circle-color': spec.color,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3, 15, 6],
        'circle-stroke-color': spec.casing ?? spec.color,
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 15, 1.5],
      },
      type: 'circle',
    },
  ].map((layer, at) => ({
    ...layer,
    filter: at === 3 ? ['!', clustered] : clustered,
    source,
  })) as never
}

/** How MapLibre is told to move: over a time and a curve, or at once. */
interface MapLibreAnimation {
  animate?: boolean
  duration?: number
  easing?: (t: number) => number
}

/** One of MapLibre's gesture handlers, as far as the driver switches it. */
export interface MapLibreHandler {
  disable(): unknown
  enable(): unknown
  isEnabled(): boolean
}

/**
 * The part of a MapLibre `Map` the driver uses, so this package imports no
 * renderer and a page brings whichever version it has.
 */
export interface MapLibreMap {
  /** Whether every tile the view needs has loaded. */
  areTilesLoaded?(): boolean
  /** Whether the style and every tile have loaded, and nothing is waiting to be drawn. */
  loaded?(): boolean
  /** Whether the style has loaded: `true`, and anything else is not yet. MapLibre 6 types it loosely. */
  isStyleLoaded?(): unknown
  /**
   * Whether one source has every tile the view needs, once the view has asked
   * for them; a source no shown layer draws from has nothing to wait for.
   */
  isSourceLoaded?(id: string): boolean
  /** The canvas, which MapLibre makes focusable. */
  getCanvas(): HTMLElement
  /** The wheel's zoom, one of the handlers a frame's `gestures` switches. */
  scrollZoom?: MapLibreHandler
  /** Dragging the map, by a mouse or one finger. */
  dragPan?: MapLibreHandler
  /** Two fingers zooming and turning the map. */
  touchZoomRotate?: MapLibreHandler
  /** MapLibre's own cooperative gestures: Ctrl or ⌘ with the wheel, and two fingers. */
  cooperativeGestures?: MapLibreHandler
  /** The middle of the view, which a map-type picture is drawn around. */
  getCenter?(): { lat: number; lng: number }
  /** One layout property of one layer, read before it is set again. */
  getLayoutProperty?(layer: string, name: string): unknown
  /** How far the view is zoomed in. */
  getZoom?(): number
  /** The element the map was made in, which holds its controls. */
  getContainer(): HTMLElement
  /**
   * Adds a style layer, under the one named where one is. **Typed `never`**
   * because MapLibre types a layer as its whole style specification, which
   * this package does not import; what the driver adds is held to MapLibre's
   * own validator by a spec instead, which is a stricter check than a type.
   */
  addLayer(layer: never, beforeId?: string): unknown
  /** Adds an image a layer names, drawn at `pixelRatio` times its size. */
  addImage?(
    id: string,
    image: { data: Uint8Array; height: number; width: number },
    options?: { pixelRatio?: number },
  ): unknown
  /** Whether the style has an image of that id. */
  hasImage?(id: string): boolean
  /** Adds a source, which the frame's routes and areas are one of. `never` for `addLayer`'s reason. */
  addSource(id: string, source: never): unknown
  /** Frames a stretch of the world, west-south then east-north. */
  fitBounds(
    bounds: [[number, number], [number, number]],
    options?: MapLibreAnimation & { absolutePadding?: boolean; padding?: MapPadding },
  ): unknown
  getPadding?(): { bottom?: number; left?: number; right?: number; top?: number }
  isMoving?(): boolean
  once?(type: 'moveend', listener: () => void): unknown
  unproject?(point: [number, number]): { lat: number; lng: number }
  /** A layer by its id, or nothing where there is none. */
  getLayer(id: string): unknown
  /**
   * A source by its id: `attribution` is its credit, `setData` what redraws a
   * GeoJSON one, and `getClusterExpansionZoom` how far in a count comes apart.
   */
  getSource(id: string):
    | {
        attribution?: string | undefined
        getClusterExpansionZoom?(clusterId: number): Promise<number>
        setData?(data: never): unknown
      }
    | undefined
  /** The style as it stands: its sources are the ones to credit, and its layers what to draw under. */
  getStyle():
    | {
        layers?:
          | {
              id: string
              layout?: unknown
              source?: string
              'source-layer'?: string
              type: string
            }[]
          | undefined
        metadata?: unknown
        sources?: Record<string, unknown> | undefined
      }
    | undefined
  /**
   * MapLibre's own style object. Its `stylesheet` is the style as it was last
   * set, without the layers added to the map since.
   */
  style?:
    | { stylesheet?: { layers?: { id: string; type?: string }[] | undefined } | null | undefined }
    | undefined
  /** Which way the view is turned, in degrees clockwise from north. */
  getBearing(): number
  /** The stretch of the world in view, which a contours layer traces the tiles of. */
  getBounds?(): { getEast(): number; getNorth(): number; getSouth(): number; getWest(): number }
  /** How far the view is tilted from looking straight down, in degrees. */
  getPitch(): number
  /** Goes to a place, gliding. */
  easeTo(
    options: MapLibreAnimation & {
      bearing?: number
      center?: [number, number]
      pitch?: number
      zoom?: number
    },
  ): unknown
  /** Goes to a place at once. */
  jumpTo(options: {
    center?: [number, number]
    padding?: { bottom: number; left: number; right: number; top: number }
    zoom?: number
  }): unknown
  /** The arrow-key handler MapLibre adds unless told not to. */
  keyboard: { disable(): void; enable(): void; isEnabled(): boolean }
  off(
    type:
      | 'click'
      | 'error'
      | 'idle'
      | 'load'
      | 'mousemove'
      | 'move'
      | 'resize'
      | 'sourcedata'
      | 'moveend'
      | 'remove'
      | 'render'
      | 'styledata'
      | 'styleimagemissing',
    listener: (event?: MapLibreEvent) => void,
  ): unknown
  on(
    type:
      | 'click'
      | 'error'
      | 'idle'
      | 'load'
      | 'mousemove'
      | 'move'
      | 'resize'
      | 'sourcedata'
      | 'moveend'
      | 'remove'
      | 'render'
      | 'styledata'
      | 'styleimagemissing',
    listener: (event?: MapLibreEvent) => void,
  ): unknown
  removeLayer(id: string): unknown
  removeSource(id: string): unknown
  panBy(offset: [number, number], options?: MapLibreAnimation): unknown
  /** Where a place falls in the map's box, in pixels. */
  project(lngLat: [number, number]): { x: number; y: number }
  /** What is drawn in a box of the map's, of the layers named. */
  queryRenderedFeatures(
    box: [[number, number], [number, number]],
    options: { layers: string[] },
  ): {
    geometry: { coordinates?: unknown; type: string }
    layer: { id: string }
    properties: Record<string, unknown> | null
  }[]
  /** The raised ground, where the map has one. */
  getTerrain?(): { source: string } | null | undefined
  /** Raises the ground from an elevation source, or lays it flat with `null`. */
  setTerrain?(terrain: { exaggeration?: number; source: string } | null): unknown
  /** The style's projection: `behind` asks whether it draws a globe. */
  getProjection?(): { type?: unknown } | undefined
  /** How tall the view opens, in degrees, which sets how far off the camera stands. */
  getVerticalFieldOfView?(): number
  /** Draws each image a style names as it is asked for. MapLibre 6. */
  setMissingStyleImageResolver?(resolver: ((id: string) => unknown) | null): unknown
  /** Sets one paint property of one layer, which is how a points layer takes a new color. */
  setPaintProperty(layer: string, name: string, value: unknown): unknown
  /** Sets one layout property of one layer, which is how the buildings are shown and hidden. */
  setLayoutProperty(layer: string, name: string, value: unknown): unknown
  /** Replaces the style, by a diff against the one it has where `diff` is set. `never` for `addLayer`'s reason. */
  setStyle(style: never, options?: { diff?: boolean }): unknown
  zoomIn(options?: MapLibreAnimation): unknown
  zoomOut(options?: MapLibreAnimation): unknown
}

/** The class MapLibre's own credit control draws, by its documented name. */
const CONTROL = '.maplibregl-ctrl-attrib'

/**
 * The page's motion as MapLibre takes it: its own duration and curve rather
 * than MapLibre's, so a map pans the way the page's panels slide.
 */
const animation = (motion: MapMotion | null): MapLibreAnimation =>
  motion ? { duration: motion.duration, easing: motion.easing } : { animate: false }

/** A turn and tilt the map is gliding to, and when it arrives. */
interface Aim {
  bearing: number
  pitch: number
  until: number
}

/* Where the last rotate or tilt was headed, per map. A press during the glide
   aims from there: two quick presses turn the map twice as far, and a tilt
   does not stop a turn partway. After the glide, a press aims from the view,
   which a user may have dragged since. */
const aims = new WeakMap<MapLibreMap, Aim>()

const aimFrom = (map: MapLibreMap): Omit<Aim, 'until'> => {
  const aim = aims.get(map)
  return aim && performance.now() < aim.until
    ? aim
    : { bearing: map.getBearing(), pitch: map.getPitch() }
}

const turn = (map: MapLibreMap, bearing: number, pitch: number, motion: MapMotion | null): void => {
  aims.set(map, { bearing, pitch, until: performance.now() + (motion?.duration ?? 0) })
  map.easeTo({ bearing, pitch, ...animation(motion) })
}

/** Whether the Satellite map type hides a map's own roads and names, per map. */
const bared = new WeakMap<MapLibreMap, boolean>()

/** A layer of the style's own that draws a road or a name: a line or a label, and not ours. */
const isLabel = (layer: { id: string; type: string }): boolean =>
  !layer.id.startsWith('helix-') && (layer.type === 'line' || layer.type === 'symbol')

/**
 * The base style's layers, for a style that was set with a page's layers
 * already in it, by that style's own list of layers. MapLibre keeps the list
 * it is given where it builds the style from scratch, and copies it where it
 * diffs.
 */
const carriedBase = new WeakMap<object, ReadonlySet<string>>()

/**
 * The ids of the layers the map's style came with, without those a page or
 * this driver added to the map since. `undefined` where the map does not say,
 * and where its style came with nothing but a background: a page that builds
 * its map with `addLayer` has its land, roads, and names there, and none of
 * them can be told from what it adds over them.
 */
const baseLayers = (map: MapLibreMap): ReadonlySet<string> | undefined => {
  const layers = map.style?.stylesheet?.layers
  if (!layers?.some((layer) => layer.type !== 'background' && !layer.id.startsWith('helix-'))) {
    return undefined
  }
  return carriedBase.get(layers) ?? new Set(layers.map((layer) => layer.id))
}

/* Each line and label shown or hidden, where it is not already, since a
   layout set is itself a style change and one set on every `styledata`
   would be heard as another. A line or a name the page added is its own to
   show or hide. */
const showLabels = (map: MapLibreMap, shown: boolean): void => {
  const base = baseLayers(map)
  const visibility = shown ? 'visible' : 'none'
  for (const layer of map.getStyle()?.layers ?? []) {
    if (
      isLabel(layer) &&
      base?.has(layer.id) !== false &&
      (map.getLayoutProperty?.(layer.id, 'visibility') ?? 'visible') !== visibility
    ) {
      map.setLayoutProperty(layer.id, 'visibility', visibility)
    }
  }
}

/** A small map drawn off the page and read back as a picture, which MapLibre's own class makes. */
interface PictureMap extends ImageHolder {
  getCanvas(): HTMLCanvasElement
  off?(type: 'styleimagemissing', listener: (event?: MapLibreEvent) => void): unknown
  on(type: 'styleimagemissing', listener: (event?: MapLibreEvent) => void): unknown
  setMissingStyleImageResolver?(resolver: ((id: string) => unknown) | null): unknown
  once(type: 'idle', listener: () => void): unknown
  remove(): void
}

/** What an image is added to: a map, the connected one or a picture's. */
type ImageHolder = Pick<MapLibreMap, 'addImage' | 'getStyle' | 'hasImage'>

/** What asks for images: a map, which asks through a resolver in MapLibre 6 and an event in 5. */
type ImageAsker = ImageHolder & {
  off?(type: 'styleimagemissing', listener: (event?: MapLibreEvent) => void): unknown
  on(type: 'styleimagemissing', listener: (event?: MapLibreEvent) => void): unknown
  setMissingStyleImageResolver?(resolver: ((id: string) => unknown) | null): unknown
}

/**
 * The style's image descriptions, read once for a burst of missing images.
 * `getStyle()` serializes the whole style, and a view's first frame asks for
 * dozens of images at once.
 */
const described = new WeakMap<
  object,
  { metadata?: { 'helix:images'?: Record<string, MapImage> } }
>()
const describedOf = (
  holder: ImageHolder,
): { metadata?: { 'helix:images'?: Record<string, MapImage> } } => {
  const had = described.get(holder)
  if (had) {
    return had
  }
  const style = (holder.getStyle() ?? {}) as {
    metadata?: { 'helix:images'?: Record<string, MapImage> }
  }
  described.set(holder, style)
  queueMicrotask(() => described.delete(holder))
  return style
}

/**
 * **Draws an image the style describes and the map has asked for**: a
 * landmark's icon or a highway sign, named in `helix:images` in the style's
 * metadata by `mapLibreStyle`. Nothing for an image of another's.
 */
const supplyImage = (holder: ImageHolder, id: string | undefined): void => {
  if (!id?.startsWith('helix-') || holder.hasImage?.(id)) {
    return
  }
  const style = describedOf(holder)
  /* A sign is named for its design and its number, `helix-sign-us|290`, so
     one description draws every number the design carries. */
  const [named = '', text = ''] = id.split('|')
  const image = style?.metadata?.['helix:images']?.[named]
  const drawn = image ? drawMapImage(image, text) : undefined
  if (drawn) {
    holder.addImage?.(id, drawn, { pixelRatio: IMAGE_RATIO })
  }
}

/**
 * **Draws each image a style names as the map asks for it**, and returns what
 * stops it. MapLibre 6 asks through `setMissingStyleImageResolver`, and its
 * `styleimagemissing` only says an image is missing; MapLibre 5 asks through
 * that event. A map with the resolver is answered by it, since in 6 an image
 * added from the event comes too late for the layer that asked.
 */
const answerImages = (holder: ImageAsker): (() => void) => {
  if (typeof holder.setMissingStyleImageResolver === 'function') {
    /* **The page's own resolver kept**, and asked for every image that is not
       Helix's. MapLibre 6 holds one resolver a map, so taking the slot took a
       page's on-demand sprites away while connected and for good after,
       which the note above says this never does. Read from MapLibre's own
       field, since it offers no getter; absent, there was none. */
    const before =
      (holder as { _missingStyleImageResolver?: ((id: string) => unknown) | null })
        ._missingStyleImageResolver ?? null
    holder.setMissingStyleImageResolver((id) =>
      id.startsWith('helix-') ? supplyImage(holder, id) : before?.(id),
    )
    return () => holder.setMissingStyleImageResolver?.(before)
  }
  const missing = (event?: MapLibreEvent): void => supplyImage(holder, event?.id)
  holder.on('styleimagemissing', missing)
  return () => holder.off?.('styleimagemissing', missing)
}

/** The width and height of a map-type picture, in CSS pixels, drawn at twice that. */
const PICTURE = { height: 90, width: 120 }

/** The zoom from which MapLibre draws its `globe` projection flat. */
const GLOBE_ENDS = 12

/** MapLibre's own vertical field of view, for a map that does not say. */
const FIELD_OF_VIEW = 36.87

const RADIANS = Math.PI / 180

/**
 * Whether a place is past a globe's horizon, on the side turned away. Never on
 * a flat map, which `globe` is from zoom 12.
 *
 * **Worked out from the view, because MapLibre has no public way to ask.** Its
 * private one moved in 6.0 and went out of reach in 6.19, where the driver
 * then called every place in sight. The center, zoom, pitch, and bearing are
 * public in every version.
 *
 * With the globe's radius as 1, a point on it is in sight where its dot
 * product with the camera's position is 1 or more: that plane cuts the globe
 * at the horizon. Both are taken in the axes at the view's center, which are
 * east, north, and up.
 */
const beyondHorizon = (map: MapLibreMap, place: { lat: number; lng: number }): boolean => {
  const type = map.getProjection?.()?.type
  const center = map.getCenter?.()
  const zoom = map.getZoom?.()
  if (!center || zoom === undefined) {
    return false
  }
  if (type !== 'vertical-perspective' && !(type === 'globe' && zoom < GLOBE_ENDS)) {
    return false
  }
  const middle = center.lat * RADIANS
  const lat = place.lat * RADIANS
  const across = (place.lng - center.lng) * RADIANS
  const east = Math.cos(lat) * Math.sin(across)
  const north =
    Math.cos(middle) * Math.sin(lat) - Math.sin(middle) * Math.cos(lat) * Math.cos(across)
  const up = Math.sin(middle) * Math.sin(lat) + Math.cos(middle) * Math.cos(lat) * Math.cos(across)

  /* A world is 512 pixels wide at zoom 0, and the globe is drawn larger away
     from the equator, to match the flat map's scale at the center. */
  const radius = (512 * 2 ** zoom) / (2 * Math.PI) / Math.cos(middle)
  const view = (map.getVerticalFieldOfView?.() ?? FIELD_OF_VIEW) * RADIANS
  const distance = map.getContainer().clientHeight / 2 / Math.tan(view / 2) / radius
  const pitch = map.getPitch() * RADIANS
  const bearing = map.getBearing() * RADIANS
  const back = distance * Math.sin(pitch)
  return (
    up * (1 + distance * Math.cos(pitch)) -
      back * (east * Math.sin(bearing) + north * Math.cos(bearing)) <
    1
  )
}

/** Which gestures each map had before a frame first told it, by map. */
const originalGestures = new WeakMap<MapLibreMap, Record<string, boolean>>()

/**
 * Drives a MapLibre map from the Map frame.
 *
 * **The credit is every source's `attribution`**, read again whenever a style
 * or a source changes, since a vector source learns its credit from its
 * TileJSON after the style has loaded. **MapLibre's own credit control is
 * hidden while connected** rather than removed, because the map was made with
 * it and there is no public way to take it off: making the map with
 * `attributionControl: false` avoids it altogether, and is the better way.
 */
export const mapLibreDriver = (map: MapLibreMap): MapDriver => ({
  bearing: () => map.getBearing(),
  behind: (place) => beyondHorizon(map, place),
  credits(changed) {
    const control = map.getContainer().querySelector<HTMLElement>(CONTROL)
    const display = control?.style.display ?? ''
    if (control) {
      control.style.display = 'none'
    }
    /* **A source's credit arrives with its metadata**, and only then: every
       tile it loads and every route redrawn is a `sourcedata` as well, and
       reading every source's credit for each serialized the whole style. */
    const learned = (event?: MapLibreEvent): void => {
      if (event?.sourceDataType === 'metadata') {
        changed()
      }
    }
    map.on('styledata', changed)
    map.on('sourcedata', learned)
    return {
      read: () =>
        Object.keys(map.getStyle()?.sources ?? {})
          .map((id) => map.getSource(id)?.attribution ?? '')
          .filter((one) => one !== ''),
      stop: () => {
        map.off('styledata', changed)
        map.off('sourcedata', learned)
        if (control) {
          control.style.display = display
        }
      },
    }
  },
  /* **A request that never got an answer**, `status` 0 as MapLibre says it for
     a content blocker's cancel and for no network, on a source: its TileJSON
     or one of its tiles. A 404 for a tile that does not exist has a status
     and is the map being the map, and a glyph or a sprite has no source.

     **The default tiles move to their fallback first.** A source the style
     names a fallback for, which `mapLibreStyle` does for `FUSION_TILES`, is
     read from the fallback once its own server goes unanswered, refuses it
     (403, a firewall's rate limit, 429) or fails (5xx). It moves once, and
     the map is unreached only where the fallback goes unanswered too, or
     turns it away before a tile of it has arrived.

     **Moved by setting the style again**, with the source's URL changed,
     which MapLibre's diff does by replacing the source. Its own `setUrl`
     read the new TileJSON and left every tile that had already failed
     loading for good, measured on MapLibre 6.18 against tiles answering
     429: the map stayed empty. */
  failed: (unreached) => {
    const { arrived, empty } = tilesOf(map)
    const came = (event?: MapLibreEvent): void => {
      if (event?.sourceId !== undefined && event.tile) {
        arrived.add(event.sourceId)
        empty.delete(event.sourceId)
      }
    }
    const heard = (event?: MapLibreEvent): void => {
      const id = event?.sourceId
      const status = event?.error?.status
      if (id === undefined || status === undefined) {
        return
      }
      const style = turnedAway(status) ? map.getStyle() : undefined
      const fallback = style ? fallbackFor(map, style, id) : undefined
      if (style && fallback !== undefined) {
        movedTo(map).set(id, fallback)
        /* The source is replaced, and the tiles it had go with it. */
        arrived.delete(id)
        /* The style is set as it stands, a page's added layers in it, so which
           of them were the base style's is kept from before. */
        const base = baseLayers(map)
        const next = keptMoved(map, style) as typeof style
        map.setStyle(next as never, { diff: true })
        for (const layers of base ? [next.layers, map.style?.stylesheet?.layers] : []) {
          if (base && layers) {
            carriedBase.set(layers, base)
          }
        }
        return
      }
      const refused = turnedAway(status) && MOVED.get(map)?.has(id) === true
      if (!arrived.has(id) && (status === 0 || refused)) {
        empty.add(id)
      }
      if (status === 0 || empty.has(id)) {
        unreached()
      }
    }
    map.on('sourcedata', came)
    map.on('error', heard)
    return () => {
      map.off('sourcedata', came)
      map.off('error', heard)
    }
  },
  /* **The padding is added to the camera's**, which holds a Stage's safe
     area: said outright, because MapLibre 7 makes the other reading its
     default, and a fit would then frame under the panels. */
  fit: ({ northEast, southWest }, padding, motion) => {
    map.fitBounds(
      [
        [southWest.lng, southWest.lat],
        [northEast.lng, northEast.lat],
      ],
      { ...animation(motion), absolutePadding: false, padding },
    )
  },
  focusTarget: () => map.getCanvas(),
  /* **What the page had, kept from the first time the frame asks**, and put
     back for `free`: a page that switched the wheel off on its own map does
     not find it switched on by a frame that let it go. MapLibre's own
     message for a gesture it let pass is hidden, since the frame says it in
     the page's theme and its words. */
  gestures: (mode) => {
    const handlers = {
      cooperative: map.cooperativeGestures,
      drag: map.dragPan,
      scroll: map.scrollZoom,
      touch: map.touchZoomRotate,
    }
    const had = (originalGestures.get(map) ??
      Object.fromEntries(
        Object.entries(handlers).map(([name, handler]) => [name, handler?.isEnabled() ?? false]),
      )) as Record<keyof typeof handlers, boolean>
    originalGestures.set(map, had)
    const want =
      mode === 'free'
        ? had
        : mode === 'cooperative'
          ? { cooperative: true, drag: true, scroll: true, touch: true }
          : { cooperative: false, drag: false, scroll: false, touch: false }
    for (const [name, handler] of Object.entries(handlers) as [
      keyof typeof handlers,
      MapLibreHandler | undefined,
    ][]) {
      if (handler && handler.isEnabled() !== want[name]) {
        if (want[name]) {
          handler.enable()
        } else {
          handler.disable()
        }
      }
    }
    const screen = map
      .getContainer()
      .querySelector<HTMLElement>('.maplibregl-cooperative-gesture-screen')
    if (screen) {
      screen.style.display = 'none'
    }
  },
  getPadding: () => {
    const { bottom = 0, left = 0, right = 0, top = 0 } = map.getPadding?.() ?? {}
    return { bottom, left, right, top }
  },
  /* **Roads and names hidden for the Satellite map type**, and hidden again
     when a restyle for the theme brings them back. */
  labels: (shown) => {
    const heard = bared.has(map)
    bared.set(map, !shown)
    showLabels(map, shown)
    if (!heard) {
      /* **Once a burst, not once an event.** MapLibre fires `styledata` for
         every image added and every paint change, a radar frame switching
         among them, and each ran a full pass over the layers while Satellite
         was on. Before the next frame, so a restyle never shows its labels. */
      let pending = false
      map.on('styledata', () => {
        if (!bared.get(map) || pending) {
          return
        }
        pending = true
        queueMicrotask(() => {
          pending = false
          if (bared.get(map)) {
            showLabels(map, false)
          }
        })
      })
    }
  },
  /* **Under the place names**, which is the one thing a page drawing its own
     canvas over the map could not do: a route crossing a city is under the
     city's name, not through it. And **drawn again whenever the style is
     replaced**: a page re-theming its map with `setStyle` hands MapLibre a
     style without these, and the diff takes them away, so they come back on
     the next `styledata` with their colors read again, which is how a
     route follows the theme. */
  layers: (read, events) => {
    /* The points layers drawn, by spec id: whether each clusters, and the
       points it was last handed, which a redraw for a color does not resend. */
    const drawnPoints = new Map<string, { cluster: boolean; points: MapLayerSpec['points'] }>()
    const takeOff = (id: string): void => {
      const source = pointsSource(id)
      for (const suffix of ['points', 'count', 'clusters', 'halo']) {
        if (map.getLayer(`${source}-${suffix}`)) {
          map.removeLayer(`${source}-${suffix}`)
        }
      }
      if (map.getSource(source)) {
        map.removeSource(source)
      }
    }
    /* **Points over everything the style draws**, their counts included:
       they are the page's own data, and a place name over them hid them. */
    const drawPoints = (specs: MapLayerSpec[]): void => {
      /* **An upright face from the style's own**, bold where it has one: the
         first a style names can be its water's italic, which set every count
         at a slant. */
      const faces = (map.getStyle()?.layers ?? [])
        .filter((layer) => layer.type === 'symbol')
        .map((layer) => (layer.layout as Record<string, unknown> | undefined)?.['text-font'])
        .filter(
          (face): face is string[] =>
            Array.isArray(face) && face.every((one) => typeof one === 'string'),
        )
        .filter((face) => !face.some((one) => /italic/i.test(one)))
      const font = faces.find((face) => face.some((one) => /bold/i.test(one))) ??
        faces[0] ?? ['Noto Sans Regular']
      const wanted = new Set(specs.map((spec) => spec.id))
      for (const id of [...drawnPoints.keys()]) {
        if (!wanted.has(id)) {
          takeOff(id)
          drawnPoints.delete(id)
        }
      }
      for (const spec of specs) {
        const id = pointsSource(spec.id)
        const cluster = spec.cluster === true
        const had = drawnPoints.get(spec.id)
        /* Clustering is the source's, and a source is made clustering or not. */
        if (had && had.cluster !== cluster) {
          takeOff(spec.id)
        }
        const source = map.getSource(id)
        if (source?.setData) {
          if (had?.points !== spec.points) {
            source.setData(pointsJson(spec.points) as never)
          }
          for (const layer of pointsLayers(spec.id, spec, font)) {
            for (const [name, value] of Object.entries(layer.paint)) {
              map.setPaintProperty(layer.id, name, value)
            }
          }
        } else {
          try {
            map.addSource(id, {
              cluster,
              /* Apart from street level on, where a block of six is six
                 places a reader can tell apart. */
              clusterMaxZoom: 14,
              clusterRadius: 44,
              data: pointsJson(spec.points),
              type: 'geojson',
            } as never)
          } catch {
            continue
          }
          for (const layer of pointsLayers(spec.id, spec, font)) {
            map.addLayer(layer as never)
          }
        }
        drawnPoints.set(spec.id, { cluster, points: spec.points })
      }
    }
    /* **Buildings, raster, and terrain layers**, by spec id, with what each
       was drawn from: the buildings' color, a raster layer's tile URLs, a
       terrain layer's tiles and how it raises the ground. */
    const drawnExtras = new Map<
      string,
      { kind: 'buildings' | 'contours' | 'landcover' | 'raster' | 'terrain'; key: string }
    >()
    /* **Contour lines, traced in the page.** The heights of each tile are
       read once, the lines of each tile at each interval traced once, and the
       tiles in view traced again after the map moves; a trace overtaken by
       another move is dropped. */
    const traced = new Map<string, MapLayerSpec>()
    const heights = new Map<string, Promise<HeightTile | undefined>>()
    const lines = new Map<string, ContourLine[]>()
    let tracing = 0
    const heightsOf = (
      url: string,
      tile: { x: number; y: number; z: number },
      encoding: HeightEncoding,
    ) => {
      /* By the encoding too, which turns the same pixels into other heights. */
      const key = `${url}|${encoding}`
      const had = heights.get(key)
      if (had) {
        return had
      }
      const read = fetch(url)
        .then((response) => (response.ok ? response.blob() : undefined))
        .then((blob) => (blob ? createImageBitmap(blob) : undefined))
        .then((bitmap) => {
          if (!bitmap) {
            return undefined
          }
          const canvas = document.createElement('canvas')
          canvas.width = bitmap.width
          canvas.height = bitmap.height
          const context = canvas.getContext('2d', { willReadFrequently: true })
          if (!context) {
            return undefined
          }
          context.drawImage(bitmap, 0, 0)
          const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data
          return { ...tile, heights: heightsFrom(pixels, encoding), size: bitmap.width }
        })
        .catch(() => undefined)
        .then((tile) => {
          /* **A tile that failed is asked again next time**, not kept as a
             hole: a moment's network error or a 429 left a square with no
             lines until a hundred other tiles pushed it out. */
          if (tile === undefined && heights.get(key) === read) {
            heights.delete(key)
          }
          return tile
        })
      /* The last hundred tiles, which a map panned about keeps coming back to. */
      if (heights.size >= 100) {
        heights.delete(heights.keys().next().value as string)
      }
      heights.set(key, read)
      return read
    }
    const trace = async (): Promise<void> => {
      const run = ++tracing
      const zoom = map.getZoom?.() ?? 0
      const view = map.getBounds?.()
      for (const [id, spec] of traced) {
        const source = map.getSource(contoursSource(id))
        if (!source?.setData || !spec.src) {
          continue
        }
        if (zoom < 9 || !view) {
          source.setData(NO_LINES as never)
          continue
        }
        /* A tile at a zoom under the map's, fewer where the view is wide,
           as a tilted one is out to its horizon. */
        const bounds = {
          east: view.getEast(),
          north: view.getNorth(),
          south: view.getSouth(),
          west: view.getWest(),
        }
        let z = Math.min(spec.maxZoom ?? 15, Math.max(0, Math.floor(zoom) - 1))
        let tiles = tilesCovering(bounds, z)
        while (tiles.length > 24 && z > 0) {
          z -= 1
          tiles = tilesCovering(bounds, z)
        }
        const unit = spec.unit ?? 'meters'
        const interval = contourInterval(zoom, unit)
        const src = spec.src
        const read = await Promise.all(
          tiles.map((tile) =>
            heightsOf(
              src
                .replace('{z}', `${tile.z}`)
                .replace('{x}', `${tile.x}`)
                .replace('{y}', `${tile.y}`),
              tile,
              spec.encoding ?? 'terrarium',
            ),
          ),
        )
        if (run !== tracing) {
          return
        }
        const known = new Map(
          read.filter((tile) => tile !== undefined).map((tile) => [`${tile.x}/${tile.y}`, tile]),
        )
        const traced: ContourLine[] = []
        for (const tile of known.values()) {
          /* **By which neighbors were known when it was traced**, since a
             tile's lines are joined across its edges with theirs: traced at
             the view's edge without them, a tile was kept and reused once a
             pan brought them in, and the seam never closed. */
          const across = 2 ** tile.z
          const beside = [-1, 0, 1]
            .flatMap((dy) =>
              [-1, 0, 1].map((dx) =>
                known.has(`${(tile.x + dx + across) % across}/${tile.y + dy}`) ? '1' : '0',
              ),
            )
            .join('')
          const key = `${spec.src}|${spec.encoding ?? ''}|${tile.z}/${tile.x}/${tile.y}|${interval}|${unit}|${beside}`
          let found = lines.get(key)
          if (!found) {
            found = contoursOf(tile, interval, unit, (dx, dy) =>
              known.get(`${(tile.x + dx + across) % across}/${tile.y + dy}`),
            )
            if (lines.size >= 200) {
              lines.delete(lines.keys().next().value as string)
            }
            lines.set(key, found)
            /* A frame to the page between tiles, so a trace does not hold it. */
            await new Promise((next) => setTimeout(next, 0))
            if (run !== tracing) {
              return
            }
          }
          traced.push(...found)
        }
        const features = joinedAcross(traced).map((line) => ({
          geometry: { coordinates: line.coordinates, type: 'LineString' },
          properties: { elevation: line.elevation, index: line.index },
          type: 'Feature',
        }))
        source.setData({ features, type: 'FeatureCollection' } as never)
      }
    }
    const takeOffExtra = (id: string): void => {
      const had = drawnExtras.get(id)
      if (had?.kind === 'contours') {
        for (const layer of [contoursSource(id), `${contoursSource(id)}-label`]) {
          if (map.getLayer(layer)) {
            map.removeLayer(layer)
          }
        }
        if (map.getSource(contoursSource(id))) {
          map.removeSource(contoursSource(id))
        }
        traced.delete(id)
      } else if (had?.kind === 'landcover') {
        if (map.getLayer(landcoverLayer(id))) {
          map.removeLayer(landcoverLayer(id))
        }
      } else if (had?.kind === 'terrain') {
        if (map.getLayer(terrainLayer(id))) {
          map.removeLayer(terrainLayer(id))
        }
        /* The ground laid flat before its source goes, which MapLibre
           refuses to take away from under it. */
        if (map.getTerrain?.()?.source === terrainSource(id, 'dem')) {
          map.setTerrain?.(null)
        }
        lifts.delete(id)
        for (const use of ['dem', 'shade'] as const) {
          if (map.getSource(terrainSource(id, use))) {
            map.removeSource(terrainSource(id, use))
          }
        }
      } else if (had?.kind === 'buildings') {
        if (map.getLayer(buildingsLayer(id))) {
          map.removeLayer(buildingsLayer(id))
        }
      } else if (had?.kind === 'raster') {
        for (let at = 0; at < had.key.split(' ').length; at += 1) {
          const name = rasterFrame(id, at)
          if (map.getLayer(name)) {
            map.removeLayer(name)
          }
          if (map.getSource(name)) {
            map.removeSource(name)
          }
        }
      }
      drawnExtras.delete(id)
    }
    /* **Under the frame's routes and areas, over the land**: the first of
       our layers where there is one, the place names where there is not. */
    const underRoutes = (): string | undefined =>
      map.getLayer(LAYERS[0]?.id ?? '')
        ? LAYERS[0]?.id
        : map.getStyle()?.layers?.find((layer) => layer.type === 'symbol')?.id
    /* **Imagery goes over the style's land and under its roads**: after the
       last area the style fills, its buildings' footprints among them, and
       under the first line, name, or raised building after that. So a
       photograph of the ground takes the place of the land and the flat
       buildings, whose rooftops it shows, and keeps the streets and names
       over it.

       **Only the base style's own fills are its land.** A page adds layers to
       the map as well, and a fill of its own over the roads put imagery on
       top of the roads, the names, and the page's other layers. Whatever a
       page adds over the land stays over the imagery, except a custom layer,
       which `getStyle()` leaves out: one placed between the land and the
       roads is drawn under the imagery. */
    const underRoads = (): string | undefined => {
      const base = baseLayers(map)
      const layers = (map.getStyle()?.layers ?? []).filter(
        (layer) =>
          !(layer.type === 'fill' && layer.id.startsWith('helix-')) &&
          !layer.id.startsWith('helix-contours-'),
      )
      const added = (layer: { id: string }): boolean =>
        base !== undefined && !base.has(layer.id) && !layer.id.startsWith('helix-')
      const lastFill = layers.findLastIndex((layer) => layer.type === 'fill' && !added(layer))
      return layers
        .slice(lastFill + 1)
        .find((layer) => ['fill-extrusion', 'line', 'symbol'].includes(layer.type) || added(layer))
        ?.id
    }
    /* **One order, whichever was turned on first**: the order the layers have
       in the frame, except that land cover is under the rest of the ground and
       contour lines are over it. Each is drawn under the first of those after
       it that is on the map already. Drawn over them all, imagery turned on
       after the shading covered it, until the page was loaded again. */
    const under = (spec: MapLayerSpec, specs: MapLayerSpec[]): string | undefined => {
      const onGround = (one: MapLayerSpec): boolean =>
        one.kind === 'raster' ? one.ground === true : one.kind !== 'buildings'
      const rank = (one: MapLayerSpec): number =>
        one.kind === 'landcover' ? 0 : one.kind === 'contours' ? 2 : 1
      const above = specs
        .filter((one) => onGround(one) === onGround(spec))
        .sort((a, b) => rank(a) - rank(b))
      const next = above
        .slice(above.indexOf(spec) + 1)
        .map((one) => firstLayerOf(one.kind, one.id))
        .find((id) => map.getLayer(id))
      return next ?? (onGround(spec) ? underRoads() : underRoutes())
    }
    /* **Raised only while the map is tilted.** Looking straight down, the
       buildings are the style's own flat footprints and the ground is flat,
       so the 3D button laying the map flat lays these flat too. */
    let standing = map.getPitch() > 0
    /* The raised ground each terrain layer asks for, by spec id. */
    const lifts = new Map<string, { exaggeration: number; source: string }>()
    const lift = (): void => {
      const [ground] = [...lifts.values()].slice(-1)
      if (standing && ground) {
        map.setTerrain?.(ground)
      } else if (map.getTerrain?.()?.source.startsWith('helix-terrain-')) {
        map.setTerrain?.(null)
      }
    }
    const stood = (): void => {
      const now = map.getPitch() > 0
      if (now === standing) {
        return
      }
      standing = now
      for (const [id, had] of drawnExtras) {
        if (had.kind === 'buildings' && map.getLayer(buildingsLayer(id))) {
          map.setLayoutProperty(buildingsLayer(id), 'visibility', standing ? 'visible' : 'none')
        }
      }
      lift()
    }
    const drawExtras = (specs: MapLayerSpec[]): void => {
      const wanted = new Set(specs.map((spec) => spec.id))
      for (const id of [...drawnExtras.keys()]) {
        if (!wanted.has(id)) {
          takeOffExtra(id)
        }
      }
      for (const spec of specs) {
        if (spec.kind === 'buildings') {
          /* The style's own building data, read from whichever source its
             building layer draws, so any OpenMapTiles style works. */
          const source = map
            .getStyle()
            ?.layers?.find((layer) => layer['source-layer'] === 'building')?.source
          if (!source) {
            continue
          }
          if (map.getLayer(buildingsLayer(spec.id))) {
            map.setPaintProperty(buildingsLayer(spec.id), 'fill-extrusion-color', spec.color)
          } else {
            try {
              map.addLayer(
                {
                  ...buildingsExtrusion(spec, source),
                  layout: { visibility: standing ? 'visible' : 'none' },
                } as never,
                under(spec, specs),
              )
            } catch {
              continue
            }
          }
          drawnExtras.set(spec.id, { key: spec.color, kind: 'buildings' })
          continue
        }
        if (spec.kind === 'landcover') {
          /* **Over the style's own land cover and its parks**, from the
             source its land cover layer draws, so any OpenMapTiles style
             works; under its water and roads. Over the parks, since a park
             is a boundary drawn round the ground, and a national park drawn
             over it hid a valley's every meadow and forest. */
          const style = map.getStyle()?.layers ?? []
          const own = style.findIndex((layer) => layer['source-layer'] === 'landcover')
          const source = style[own]?.source
          const water = style.findIndex((layer) => layer['source-layer'] === 'water')
          /* Two of them keep the frame's order too, whichever was turned on first. */
          const next = specs
            .slice(specs.indexOf(spec) + 1)
            .filter((one) => one.kind === 'landcover')
            .map((one) => landcoverLayer(one.id))
            .find((id) => map.getLayer(id))
          const land = parseColor(spec.color)
          if (!source || !land) {
            continue
          }
          const fill: unknown[] = ['match', ['get', 'class']]
          for (const [cover, color, amount] of COVERS) {
            fill.push(cover, cssColor(mix(land, color, amount)))
          }
          fill.push('rgba(0, 0, 0, 0)')
          const layer = landcoverLayer(spec.id)
          if (map.getLayer(layer)) {
            map.setPaintProperty(layer, 'fill-color', fill)
          } else {
            try {
              map.addLayer(
                {
                  filter: ['match', ['get', 'class'], COVERS.map(([cover]) => cover), true, false],
                  id: layer,
                  paint: { 'fill-color': fill },
                  source,
                  'source-layer': 'landcover',
                  type: 'fill',
                } as never,
                next ?? (water >= 0 ? style[water]?.id : under(spec, specs)),
              )
            } catch {
              continue
            }
          }
          drawnExtras.set(spec.id, { key: spec.color, kind: 'landcover' })
          continue
        }
        if (spec.kind === 'contours') {
          /* **Lines under the roads, every fifth heavier and labeled with its
             height**, in the style's own upright face, haloed in its land. */
          const key = `${spec.src ?? ''}|${spec.encoding ?? ''}|${spec.maxZoom ?? ''}|${spec.unit ?? ''}`
          if (drawnExtras.get(spec.id)?.key !== key) {
            takeOffExtra(spec.id)
          }
          const source = contoursSource(spec.id)
          const style = map.getStyle()?.layers ?? []
          const face = style
            .filter((layer) => layer.type === 'symbol')
            .map((layer) => (layer.layout as Record<string, unknown> | undefined)?.['text-font'])
            .find(
              (one): one is string[] =>
                Array.isArray(one) && !one.some((name) => /italic|bold/i.test(String(name))),
            ) ?? ['Noto Sans Regular']
          const land = style.find((layer) => layer.type === 'background') as
            | { paint?: Record<string, unknown> }
            | undefined
          const halo = String(land?.paint?.['background-color'] ?? 'rgba(0, 0, 0, 0)')
          if (map.getSource(source)) {
            map.setPaintProperty(source, 'line-color', spec.color)
            map.setPaintProperty(`${source}-label`, 'text-color', spec.color)
          } else {
            try {
              map.addSource(source, { data: NO_LINES, type: 'geojson' } as never)
              /* One place for both, found before either is added: found
                 again after the lines, it was under them, and the lines
                 were drawn across their own labels. */
              const beneath = under(spec, specs)
              map.addLayer(
                {
                  id: source,
                  layout: { 'line-join': 'round' },
                  paint: {
                    'line-color': spec.color,
                    'line-opacity': ['case', ['get', 'index'], 0.85, 0.55],
                    'line-width': ['case', ['get', 'index'], 1.1, 0.6],
                  },
                  source,
                  type: 'line',
                } as never,
                beneath,
              )
              map.addLayer(
                {
                  filter: ['get', 'index'],
                  id: `${source}-label`,
                  layout: {
                    'symbol-placement': 'line',
                    /* A label every 200 pixels along a line, where the line
                       turns by no more than 40 degrees under it: as close as
                       a printed map sets them, on lines traced from pixels. */
                    'symbol-spacing': 200,
                    'text-field': [
                      'concat',
                      ['to-string', ['get', 'elevation']],
                      spec.unit === 'feet' ? ' ft' : ' m',
                    ],
                    'text-font': face,
                    'text-max-angle': 40,
                    'text-size': 10,
                  },
                  paint: {
                    'text-color': spec.color,
                    'text-halo-color': halo,
                    'text-halo-width': 1.5,
                  },
                  source,
                  type: 'symbol',
                } as never,
                beneath,
              )
            } catch {
              continue
            }
          }
          traced.set(spec.id, spec)
          drawnExtras.set(spec.id, { key, kind: 'contours' })
          void trace()
          continue
        }
        if (spec.kind === 'terrain') {
          /* **Shaded at the ground**, under the roads as imagery is, and
             raised where it asks. A change of tiles or of how it is raised
             draws it again; a change of color is a paint. */
          const key = `${spec.src ?? ''}|${spec.encoding ?? ''}|${spec.maxZoom ?? ''}|${spec.raised ? (spec.exaggeration ?? 1) : ''}`
          if (drawnExtras.get(spec.id)?.key !== key) {
            takeOffExtra(spec.id)
          }
          const paint = {
            'hillshade-accent-color': spec.color,
            'hillshade-highlight-color': spec.highlight ?? spec.color,
            'hillshade-shadow-color': spec.color,
          }
          const shade = terrainLayer(spec.id)
          if (map.getLayer(shade)) {
            for (const [name, value] of Object.entries(paint)) {
              map.setPaintProperty(shade, name, value)
            }
          } else {
            try {
              const uses = spec.raised ? (['shade', 'dem'] as const) : (['shade'] as const)
              for (const use of uses) {
                if (!map.getSource(terrainSource(spec.id, use))) {
                  map.addSource(terrainSource(spec.id, use), {
                    ...(spec.attribution && use === 'shade'
                      ? { attribution: spec.attribution }
                      : {}),
                    encoding: spec.encoding ?? 'terrarium',
                    ...(spec.maxZoom === undefined ? {} : { maxzoom: spec.maxZoom }),
                    tileSize: 256,
                    tiles: [spec.src],
                    type: 'raster-dem',
                  } as never)
                }
              }
              map.addLayer(
                {
                  id: shade,
                  paint,
                  source: terrainSource(spec.id, 'shade'),
                  type: 'hillshade',
                } as never,
                under(spec, specs),
              )
              if (spec.raised) {
                lifts.set(spec.id, {
                  exaggeration: spec.exaggeration ?? 1,
                  source: terrainSource(spec.id, 'dem'),
                })
                lift()
              }
            } catch {
              /* A style still loading refuses the source, and its `load` draws again. */
              continue
            }
          }
          drawnExtras.set(spec.id, { key, kind: 'terrain' })
          continue
        }
        const frames = spec.frames ?? []
        /* Where it is drawn and how deep its tiles go are its source's and
           its place's, so a change to either draws it again. No spaces, which
           count the frames. */
        const key = `${frames.join(' ')}|${spec.ground ? 'ground' : ''}|${spec.minZoom ?? ''}|${spec.maxZoom ?? ''}`
        if (drawnExtras.get(spec.id)?.key !== key) {
          takeOffExtra(spec.id)
        }
        /* **Every frame loaded once and switched by opacity**, which is how
           a radar loop plays without a blank frame while tiles load. */
        for (const [at, url] of frames.entries()) {
          const name = rasterFrame(spec.id, at)
          const opacity = at === spec.frame ? (spec.opacity ?? 0.7) : 0
          if (map.getLayer(name)) {
            map.setPaintProperty(name, 'raster-opacity', opacity)
            continue
          }
          /* Only what a replaced style took away, which can be the layer
             and not its source. */
          try {
            if (!map.getSource(name)) {
              map.addSource(name, {
                ...(spec.attribution ? { attribution: spec.attribution } : {}),
                ...(spec.maxZoom === undefined ? {} : { maxzoom: spec.maxZoom }),
                ...(spec.minZoom === undefined ? {} : { minzoom: spec.minZoom }),
                tileSize: 256,
                tiles: [url],
                type: 'raster',
              } as never)
            }
            map.addLayer(
              {
                id: name,
                paint: { 'raster-fade-duration': 0, 'raster-opacity': opacity },
                source: name,
                type: 'raster',
              } as never,
              under(spec, specs),
            )
          } catch {
            /* A style still loading refuses both, and its `load` draws again. */
          }
        }
        drawnExtras.set(spec.id, { key, kind: 'raster' })
      }
    }
    /* The routes and areas as last drawn, so a redraw for a raster frame does
       not send the same GeoJSON again. */
    let drawnData = ''
    /* **Tried rather than asked about.** `isStyleLoaded()` waits for the
       tiles as well as the style, so on a fresh map it said no through every
       `styledata` and yes only after the last one, and no route was drawn
       until something restyled the map. A style that is not ready says so by
       refusing the source, and `load` comes after that. */
    const draw = (): void => {
      const specs = read()
      drawPoints(specs.filter((spec) => spec.kind === 'points'))
      const data = geoJson(specs)
      const source = map.getSource(SOURCE)
      if (source?.setData) {
        const json = JSON.stringify(data)
        if (json !== drawnData) {
          source.setData(data as never)
          drawnData = json
        }
        drawExtras(specs.filter((spec) => EXTRAS.has(spec.kind)))
        return
      }
      /* **Simplified by zoom, not smoothed.** A route is the router's path
         along the streets, and a curve fitted through it would cut the
         corners it turns and leave the street it is on, which is why no map
         app smooths one. What they do is draw fewer points zoomed out, and
         MapLibre does that per tile by `tolerance`: at its default a walk
         kept every stair-step at a kink, at 2 it began cutting corners
         through blocks, and at 1 it is the streets without the jitter, with
         every turn back as the map zooms in. */
      try {
        map.addSource(SOURCE, { data, tolerance: 1, type: 'geojson' } as never)
      } catch {
        return
      }
      drawnData = JSON.stringify(data)
      const labels = map.getStyle()?.layers?.find((layer) => layer.type === 'symbol')?.id
      for (const layer of LAYERS) {
        map.addLayer(layer as never, labels)
      }
      map.addLayer(captionLayer(faceOf(map)) as never)
      drawExtras(specs.filter((spec) => EXTRAS.has(spec.kind)))
    }
    /* A replaced style takes every layer of ours with it, the points' too. */
    const restore = (): void => {
      const lostExtras = [...drawnExtras.entries()].filter(
        ([id, had]) => !map.getLayer(firstLayerOf(had.kind, id)),
      )
      for (const [id] of lostExtras) {
        drawnExtras.delete(id)
      }
      if (
        !map.getSource(SOURCE) ||
        lostExtras.length > 0 ||
        [...drawnPoints.keys()].some((id) => !map.getSource(pointsSource(id)))
      ) {
        if (!map.getSource(SOURCE)) {
          drawnPoints.clear()
          drawnData = ''
        } else {
          for (const id of drawnPoints.keys()) {
            if (!map.getSource(pointsSource(id))) {
              drawnPoints.delete(id)
            }
          }
        }
        draw()
      }
    }
    /* **A press on a count zooms in to where it comes apart**, at the page's
       pace for a trip; **a press on a point is the page's**, told through the
       connector. What is under the pointer is asked in a box a finger wide,
       since a point is a few pixels across. */
    /* **A count comes apart where it is**, zoomed in to the zoom MapLibre
       says it does at, over the page's pace for a trip. */
    const expand = (id: string, cluster: number, center?: [number, number]): void => {
      const at =
        center ??
        (map
          .queryRenderedFeatures(
            [
              [0, 0],
              [map.getCanvas().clientWidth, map.getCanvas().clientHeight],
            ],
            { layers: [`${pointsSource(id)}-clusters`].filter((layer) => map.getLayer(layer)) },
          )
          .find((one) => one.properties?.cluster_id === cluster)?.geometry.coordinates as
          | [number, number]
          | undefined)
      if (!at) {
        return
      }
      void map
        .getSource(pointsSource(id))
        ?.getClusterExpansionZoom?.(cluster)
        .then((zoom) => {
          const motion = events?.motion() ?? null
          if (motion) {
            map.easeTo({ center: at, zoom, ...animation(motion) })
          } else {
            map.jumpTo({ center: at, zoom })
          }
        })
    }
    /* **What is drawn in view, each once**: a tile boundary can draw one
       point or count twice, and the walk takes it once. */
    const inView = (id: string): MapInView[] => {
      const layers = [`${pointsSource(id)}-clusters`, `${pointsSource(id)}-points`].filter(
        (layer) => map.getLayer(layer),
      )
      if (layers.length === 0) {
        return []
      }
      const canvas = map.getCanvas()
      const seen = new Set<string>()
      return map
        .queryRenderedFeatures(
          [
            [0, 0],
            [canvas.clientWidth, canvas.clientHeight],
          ],
          { layers },
        )
        .flatMap((one): MapInView[] => {
          const cluster = one.properties?.cluster_id
          const at = one.properties?.at
          const key =
            typeof cluster === 'number' ? `c:${cluster}` : typeof at === 'number' ? `p:${at}` : ''
          const coordinates = one.geometry.coordinates
          if (key === '' || seen.has(key) || !Array.isArray(coordinates)) {
            return []
          }
          seen.add(key)
          const [lng, lat] = coordinates as [number, number]
          return [
            typeof cluster === 'number'
              ? { cluster, count: Number(one.properties?.point_count ?? 0), place: { lat, lng } }
              : { at: at as number, place: { lat, lng } },
          ]
        })
    }
    const settled = (): void => {
      events?.settled?.()
    }
    const hit = (event?: MapLibreEvent) => {
      if (!event?.point || drawnPoints.size === 0) {
        return undefined
      }
      const layers = [...drawnPoints.keys()].flatMap((id) =>
        [`${pointsSource(id)}-clusters`, `${pointsSource(id)}-points`].filter((layer) =>
          map.getLayer(layer),
        ),
      )
      const { x, y } = event.point
      return map.queryRenderedFeatures(
        [
          [x - 6, y - 6],
          [x + 6, y + 6],
        ],
        { layers },
      )[0]
    }
    const pressed = (event?: MapLibreEvent): void => {
      const found = hit(event)
      if (!found) {
        return
      }
      const id = found.layer.id.replace(/^helix-points-/, '').replace(/-(clusters|points)$/, '')
      const cluster = found.properties?.cluster_id
      if (typeof cluster === 'number') {
        const [lng, lat] = found.geometry.coordinates as [number, number]
        expand(id, cluster, [lng, lat])
        return
      }
      const at = found.properties?.at
      if (typeof at === 'number') {
        events?.press(id, at)
      }
    }
    const pointing = (event?: MapLibreEvent): void => {
      map.getCanvas().style.cursor = hit(event) ? 'pointer' : ''
    }
    map.on('styledata', restore)
    map.on('load', restore)
    map.on('click', pressed)
    map.on('mousemove', pointing)
    map.on('idle', settled)
    map.on('move', stood)
    const stopImages = answerImages(map)
    const moved = (): void => {
      if (traced.size > 0) {
        void trace()
      }
    }
    map.on('moveend', moved)
    draw()
    return {
      expand: (id, cluster) => expand(id, cluster),
      inView,
      stop: () => {
        map.off('styledata', restore)
        map.off('load', restore)
        map.off('click', pressed)
        map.off('mousemove', pointing)
        map.off('idle', settled)
        map.off('move', stood)
        stopImages()
        map.off('moveend', moved)
        for (const id of drawnPoints.keys()) {
          takeOff(id)
        }
        drawnPoints.clear()
        for (const id of [...drawnExtras.keys()]) {
          takeOffExtra(id)
        }
        for (const id of [CAPTIONS, ...[...LAYERS].reverse().map((layer) => layer.id)]) {
          if (map.getLayer(id)) {
            map.removeLayer(id)
          }
        }
        if (map.getSource(SOURCE)) {
          map.removeSource(SOURCE)
        }
      },
      update: draw,
    }
  },
  moving: () => map.isMoving?.() === true,
  onMoveEnd: (done) => {
    let waiting = true
    const ended = (): void => {
      if (waiting) {
        waiting = false
        done()
      }
    }
    map.once?.('moveend', ended)
    return () => {
      waiting = false
      map.off('moveend', ended)
    }
  },
  onRemove: (removed) => {
    map.on('remove', removed)
    return () => {
      map.off('remove', removed)
    }
  },
  onView: (moved) => {
    map.on('move', moved)
    map.on('resize', moved)
    return () => {
      map.off('move', moved)
      map.off('resize', moved)
    }
  },
  /* **Padded without moving anything on screen**: the center is moved to the
     place that already sits at the middle of the new padded box, so the
     camera's padding changes and the place under each pixel does not. */
  padding: (next) => {
    const canvas = map.getCanvas()
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const at = map.unproject?.([
      next.left + (width - next.left - next.right) / 2,
      next.top + (height - next.top - next.bottom) / 2,
    ])
    map.jumpTo(at ? { center: [at.lng, at.lat], padding: next } : { padding: next })
  },
  panBy: (x, y, motion) => {
    map.panBy([x, y], animation(motion))
  },
  pitch: () => map.getPitch(),
  /* **A picture of the view in each map type**: one small map, off the page,
     made from this map's own style without the page's layers, drawn
     once per type with the imagery added or its roads and names hidden, and
     read back when it goes still. MapLibre's own class makes it, so this
     package still imports no renderer. */
  previews: async ({ imagery, types }) => {
    const center = map.getCenter?.()
    const zoom = map.getZoom?.()
    const style = map.getStyle() as
      | {
          layers?: {
            id: string
            layout?: Record<string, unknown>
            source?: string
            type: string
          }[]
          sources?: Record<string, unknown>
          terrain?: unknown
        }
      | undefined
    if (!center || zoom === undefined || !style) {
      return {}
    }
    const Picture = (
      map as unknown as { constructor: new (options: Record<string, unknown>) => PictureMap }
    ).constructor
    const box = document.createElement('div')
    box.style.cssText = `position:fixed;left:-10000px;top:0;width:${PICTURE.width}px;height:${PICTURE.height}px`
    document.body.append(box)
    const base = JSON.parse(JSON.stringify(style)) as NonNullable<typeof style>
    delete base.terrain
    /* **The base map alone**: the page's own routes, points, buildings,
       imagery, and terrain are taken out, and the layers it added to the map
       itself, so each picture shows the map type and not what is on it. */
    const own = baseLayers(map)
    base.layers = (base.layers ?? []).filter(
      (layer) => !layer.id.startsWith('helix-') && own?.has(layer.id) !== false,
    )
    const used = new Set(base.layers.map((layer) => layer.source))
    base.sources = Object.fromEntries(
      Object.entries(base.sources ?? {}).filter(([id]) => used.has(id)),
    )
    const pictures: Partial<Record<MapType, string>> = {}
    try {
      for (const type of types) {
        if (type !== 'standard' && !imagery) {
          continue
        }
        const layers = base.layers.map((layer) =>
          isLabel(layer)
            ? {
                ...layer,
                layout: { ...layer.layout, visibility: type === 'satellite' ? 'none' : 'visible' },
              }
            : layer,
        )
        if (type !== 'standard' && imagery) {
          const lastFill = layers.findLastIndex((layer) => layer.type === 'fill')
          layers.splice(lastFill + 1, 0, {
            id: 'helix-picture-imagery',
            source: 'helix-picture-imagery',
            type: 'raster',
          } as never)
        }
        const sources =
          type !== 'standard' && imagery
            ? {
                ...base.sources,
                'helix-picture-imagery': {
                  ...(imagery.maxZoom === undefined ? {} : { maxzoom: imagery.maxZoom }),
                  ...(imagery.minZoom === undefined ? {} : { minzoom: imagery.minZoom }),
                  tileSize: 256,
                  tiles: [imagery.src],
                  type: 'raster',
                },
              }
            : base.sources
        const picture = new Picture({
          attributionControl: false,
          bearing: map.getBearing(),
          center: [center.lng, center.lat],
          container: box,
          fadeDuration: 0,
          interactive: false,
          /* Flat, from above, as map types are compared. */
          pitch: 0,
          pixelRatio: 2,
          preserveDrawingBuffer: true,
          style: { ...base, layers, sources },
          /* A wider view than the map's, down to the farthest out the imagery
             has tiles for, which are asked for one and a half zooms before. */
          zoom: Math.min(zoom, Math.max(0, zoom - 1.5, (imagery?.minZoom ?? 0) - 1.5)),
        })
        answerImages(picture)
        await new Promise<void>((done) => {
          const late = setTimeout(done, 6000)
          picture.once('idle', () => {
            clearTimeout(late)
            done()
          })
        })
        pictures[type] = picture.getCanvas().toDataURL('image/jpeg', 0.85)
        picture.remove()
      }
    } finally {
      box.remove()
    }
    return pictures
  },
  project: ({ lat, lng }) => {
    const { x, y } = map.project([lng, lat])
    return { x, y }
  },
  /* **When the view has drawn whole**: the style, and every source drawn
     from tiles with every tile the view needs. The terrain's elevation is one
     of those, so the ground has risen by then, where it shifted under the
     markers half a second after a map that looked finished.

     **Never the shapes the frame draws**, which are GeoJSON. A route that
     animates rewrites its source every frame, and MapLibre's `load`,
     `isStyleLoaded()` and `areTilesLoaded()` all count it: measured with a
     walker moving from the first frame, none of them ever came true, and the
     server's snapshot covered the live map for good.

     **Heard on every `render`**, each a chance to find it whole, and not on
     `load`, which fires once in a map's life: a page connecting inside its
     own `load` handler, the way MapLibre's examples start, waited for one that
     had already been. Which sources to ask is read again when the style
     changes, and not on every frame, since reading the style serializes it. */
  ready: (done) => {
    if (!map.isSourceLoaded) {
      /* A stand-in map without the per-source answer, which every MapLibre
         this package supports has: its own `load`, or a frame drawn with
         the style and every tile in. */
      if (map.loaded?.() && map.areTilesLoaded?.()) {
        done()
        return () => undefined
      }
      let finished = false
      const finish = (): void => {
        if (!finished) {
          finished = true
          map.off('load', finish)
          map.off('render', drawn)
          done()
        }
      }
      const drawn = (): void => {
        if (map.isStyleLoaded?.() === true && map.areTilesLoaded?.() === true) {
          finish()
        }
      }
      map.on('load', finish)
      map.on('render', drawn)
      return () => {
        map.off('load', finish)
        map.off('render', drawn)
      }
    }
    let tiled: string[] | undefined
    const read = (): void => {
      const sources = map.getStyle()?.sources
      tiled = sources
        ? Object.entries(sources)
            .filter(([, source]) => (source as { type?: string }).type !== 'geojson')
            .map(([id]) => id)
        : undefined
    }
    const whole = (): boolean => {
      if (tiled === undefined) {
        read()
      }
      /* **A source that failed is not a source drawn.** MapLibre answers that
         it is loaded, since nothing of it is on its way, which said the map
         was finished 5ms after it said its tiles could not load, measured on
         MapLibre 6.18, and took the frame's notice down with it. */
      const { empty } = tilesOf(map)
      return tiled?.every((id) => map.isSourceLoaded?.(id) === true && !empty.has(id)) === true
    }
    if (whole()) {
      done()
      return () => undefined
    }
    const restyled = (): void => {
      tiled = undefined
    }
    const heard = (): void => {
      if (whole()) {
        stop()
        done()
      }
    }
    const stop = (): void => {
      map.off('styledata', restyled)
      map.off('render', heard)
      map.off('idle', heard)
    }
    map.on('styledata', restyled)
    map.on('render', heard)
    map.on('idle', heard)
    return stop
  },
  rotate: ({ by, to }, motion) => {
    const { bearing, pitch } = aimFrom(map)
    turn(map, to ?? bearing + (by ?? 0), pitch, motion)
  },
  show: ({ lat, lng, zoom }, motion) => {
    const options = {
      center: [lng, lat] as [number, number],
      ...(zoom === undefined ? {} : { zoom }),
    }
    if (motion) {
      map.easeTo({ ...options, ...animation(motion) })
    } else {
      map.jumpTo(options)
    }
  },
  silenceKeyboard: () => {
    const was = map.keyboard.isEnabled()
    map.keyboard.disable()
    return () => {
      if (was) {
        map.keyboard.enable()
      }
    }
  },
  /* MapLibre holds the pitch to its own `maxPitch`, so only flat is held here. */
  tilt: ({ by, to }, motion) => {
    const { bearing, pitch } = aimFrom(map)
    turn(map, bearing, Math.max(0, to ?? pitch + (by ?? 0)), motion)
  },
  /* Only where the map can say, so the frame never announces a level it made
     up. */
  ...(map.getZoom ? { zoom: () => map.getZoom?.() ?? 0 } : {}),
  zoomBy: (direction, motion) => {
    if (direction > 0) {
      map.zoomIn(animation(motion))
    } else {
      map.zoomOut(animation(motion))
    }
  },
})

/** The sources each map has moved to their fallback, by source id, and the TileJSON each moved to. */
const MOVED = new WeakMap<object, Map<string, string>>()

/** The sources `map` has moved, made the first time one moves. */
const movedTo = (map: object): Map<string, string> => {
  let moved = MOVED.get(map)
  if (!moved) {
    moved = new Map()
    MOVED.set(map, moved)
  }
  return moved
}

/** What each map's sources have drawn: those a tile has arrived for, and those that failed before one did. */
const TILES = new WeakMap<object, { arrived: Set<string>; empty: Set<string> }>()

/** What the sources of `map` have drawn, made the first time it is asked. */
const tilesOf = (map: object): { arrived: Set<string>; empty: Set<string> } => {
  let tiles = TILES.get(map)
  if (!tiles) {
    tiles = { arrived: new Set(), empty: new Set() }
    TILES.set(map, tiles)
  }
  return tiles
}

/** A status that sends the default tiles to their fallback: no answer, a refusal, or a server error. */
const turnedAway = (status: number): boolean =>
  status === 0 || status === 403 || status === 429 || status >= 500

/**
 * The TileJSON `style` names for `source` to move to, where it has not moved
 * already. The style is read only on a failure, since `getStyle()`
 * serializes the whole of it.
 */
const fallbackFor = (
  map: MapLibreMap,
  style: { metadata?: unknown; sources?: Record<string, unknown> | undefined },
  source: string,
): string | undefined => {
  if (MOVED.get(map)?.has(source) || !style.sources?.[source]) {
    return undefined
  }
  const metadata = style.metadata as { 'helix:fallbacks'?: Record<string, unknown> } | undefined
  const fallback = metadata?.['helix:fallbacks']?.[source]
  return typeof fallback === 'string' ? fallback : undefined
}

/**
 * **A style built again keeps the sources that moved**, so a theme change
 * does not send a map back to a server that failed it. Only a source the new
 * style still names the same fallback for is kept moved, so a page that
 * restyles onto tiles of its own gets them. Any other style is returned as
 * it was.
 */
export const keptMoved = (map: object, style: unknown): unknown => {
  const moved = MOVED.get(map)
  const built = style as {
    metadata?: { 'helix:fallbacks'?: Record<string, unknown> }
    sources?: Record<string, Record<string, unknown>>
  } | null
  const sources = built?.sources
  if (!moved || !sources) {
    return style
  }
  const kept = { ...sources }
  for (const [id, url] of moved) {
    if (kept[id] && built?.metadata?.['helix:fallbacks']?.[id] === url) {
      kept[id] = { ...kept[id], url }
    }
  }
  return { ...(style as object), sources: kept }
}

/** A theme followed: asked again at once where the page knows it moved, and stopped. */
export interface FollowedTheme {
  stop(): void
  update(): void
}

/**
 * Restyles `map` whenever the theme where `element` is moves, from `style`,
 * which is the page's own call to `mapLibreStyle` with the colors read there.
 *
 * **Heard where it happens**: a mode, a class, a theme or an inline token
 * on `element` or anything above it, or the reader's light or dark
 * preference, by `watchTheme`. A page that restyles some other way, a
 * stylesheet replaced, says so with `update()`.
 *
 * **Once a frame, and only where something changed.** A theme can move on
 * every keystroke, and a restyle is a diff and a redraw: the style is built
 * and compared with the last one set, so a move that draws the same map, or
 * a second in the same frame, sets nothing.
 *
 * **Waits out a stylesheet on its way back.** A swap takes the tokens away
 * for a frame or two, which is asked again the next frame, for a few seconds,
 * and then reported with what is missing rather than thrown out of a frame
 * with nobody to catch it.
 */
export const followTheme = (
  map: MapLibreMap,
  element: Element,
  style: (colors: MapColors) => unknown,
): FollowedTheme => {
  const first = colorsNow(element)
  let last = first ? JSON.stringify(keptMoved(map, style(first))) : ''
  let pending = 0
  let waited = 0
  const read = (): void => {
    pending = requestAnimationFrame(() => {
      const colors = colorsNow(element)
      if (!colors) {
        if (waited++ < PATIENCE) {
          read()
        } else {
          try {
            mapColorsFrom(element)
          } catch (error) {
            console.error(error)
          }
        }
        return
      }
      waited = 0
      const next = keptMoved(map, style(colors))
      const said = JSON.stringify(next)
      if (said !== last) {
        last = said
        map.setStyle(next as never, { diff: true })
      }
    })
  }
  const update = (): void => {
    cancelAnimationFrame(pending)
    waited = 0
    read()
  }
  const stopWatching = watchTheme(element, update)
  return {
    stop: () => {
      cancelAnimationFrame(pending)
      stopWatching()
    },
    update,
  }
}
