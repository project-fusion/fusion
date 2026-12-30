import {
  HelixActivateEvent,
  isRtl,
  reportRuntime,
  type ViewportPanDetail,
  type ViewportZoomDetail,
  watchTheme,
} from '@fusion.dev/helix-core'
import type {
  HelixMapClusterEvent,
  HelixMapPartChangeEvent,
} from '@fusion.dev/helix-headless/map/events'
import { CREDIT, creditParts } from '../credit/credit.js'
import { type MapMotion, motionOf } from '../motion/motion.js'
import { type MapPoints, pointsFrom } from '../points/points.js'
import { colorsNow, settledColor } from '../style/map-colors.js'
import { legible, parseColor, type Rgb } from '../style/oklab.js'
import { captionAt } from './caption.js'

/** How the map draws the ground: the themed map, imagery under its roads and names, or imagery alone. */
export type MapType = 'hybrid' | 'satellite' | 'standard'

/**
 * What a renderer has to answer for the frame to drive it, and nothing that is
 * the same for every renderer: that is the connector's.
 *
 * **Physical pixels and a direction in, whatever the renderer calls them out.**
 * The frame asks in reading order and in fractions of the viewport, and the
 * connector turns that into pixels on screen before a driver sees it, so the
 * one thing every driver would otherwise get wrong on its own, which way
 * `start` is on a right-to-left page, is answered once.
 */
export interface MapDriver {
  /**
   * Which way the view is turned, in degrees clockwise from north, where the
   * renderer can turn it. A position's heading is drawn against it, so an
   * arrow pointing north still points north on a map turned east.
   */
  bearing?(): number
  /**
   * Whether a place is on the far side of a globe, out of sight. A marker
   * there is hidden, and stays in the frame's walk.
   */
  behind?(place: MapPlace): boolean
  /**
   * Calls `unreached` when the renderer cannot reach its tile source, as when
   * a content blocker cancels the request, or when the last source it can
   * read turns it away, and returns what stops the listening. A tile that
   * does not exist is not unreached.
   */
  failed?(unreached: () => void): () => void
  /**
   * The renderer's credits as it writes them, which is markup, and a way to
   * hear them change. `stop` ends the listening and puts back anything the
   * driver hid to take the credit over, such as the renderer's own control.
   */
  credits?(changed: () => void): { read(): string[]; stop(): void }
  /**
   * Calls `done` once the renderer has drawn its view whole, with every tile
   * it needs and the ground where there is terrain, and returns what stops the
   * waiting. Leave the frame's own shapes out, since a route that animates is
   * redrawn every frame and would never count as drawn. What takes a snapshot
   * drawn on the server away and sends the frame's `helix-map-ready`; without
   * it, the snapshot stays under the renderer's drawing and the frame is never
   * `:state(ready)`.
   */
  ready?(done: () => void): () => void
  /**
   * Which gestures the renderer takes from the page, as the frame's
   * `gestures` decides. `free` is what the renderer did before it was told
   * otherwise. `cooperative` leaves the wheel and one finger to the page and
   * takes the wheel with Ctrl or ⌘, and two fingers. `off` takes none, while a
   * map waiting to be pressed has not been. The frame tells the reader what
   * passed to the page, so hide the renderer's own message where it has one.
   */
  gestures?(mode: 'cooperative' | 'free' | 'off'): void
  /**
   * The element the renderer made focusable, which the connector takes out of
   * the tab order while connected so the frame's region is the one stop.
   */
  focusTarget?(): HTMLElement | null
  /**
   * Frames a stretch of the world, its two corners in degrees, inset by
   * `padding` pixels from the view's edges, over the page's motion or at once.
   * What `connection.fit()` asks, to show every place the frame holds.
   */
  fit?(bounds: MapBounds, padding: MapPadding, motion: MapMotion | null): void
  /**
   * The camera's padding now, in CSS pixels. Read before each change, so the
   * connector knows when the page has set its own and leaves it alone.
   */
  getPadding?(): MapPaddingBox
  /**
   * Shows or hides the renderer's own roads and names, which the Satellite
   * map type hides so the imagery stands alone.
   */
  labels?(shown: boolean): void
  /**
   * Draws the frame's routes and areas as the renderer's own layers, under its
   * place names where it has them. `read` is the whole set as it stands, its
   * colors settled, and a driver asks it every time it draws, including after
   * the renderer's style was replaced and took them with it. The connector
   * calls `update` when one is added, taken away or changed; `stop` takes
   * them off.
   */
  layers?(
    read: () => MapLayerSpec[],
    events?: MapLayerEvents,
  ): {
    /** Zooms in to where a points layer's count comes apart, at the page's pace. */
    expand?(id: string, cluster: number): void
    /** A points layer's points and counts drawn in view, which the keyboard walks. */
    inView?(id: string): MapInView[]
    stop(): void
    update(): void
  }
  /**
   * Hears the view move, every frame it moves, and returns what stops it. What
   * lets markers keep up with the map; without it they are placed once.
   */
  onView?(moved: () => void): () => void
  /**
   * Calls `removed` when the page takes the renderer off, and returns what
   * stops the listening. The connector then asks the driver for nothing more
   * of its own accord, since a renderer taken off can no longer answer.
   */
  onRemove?(removed: () => void): () => void
  /**
   * Moves the view by this many CSS pixels, right and down positive, over the
   * page's own motion, or at once where it is `null`.
   */
  panBy(x: number, y: number, motion: MapMotion | null): void
  /**
   * Pictures of the view in each map type, as image URLs, for the cards in
   * the frame's layers menu. `imagery` is the tile URL the Hybrid and
   * Satellite types draw; without it, only Standard can be drawn.
   */
  previews?(ask: {
    imagery?:
      | { maxZoom?: number | undefined; minZoom?: number | undefined; src: string }
      | undefined
    types: readonly MapType[]
  }): Promise<Partial<Record<MapType, string>>>
  /**
   * How far the view is tilted, in degrees from looking straight down, where
   * the renderer can tilt it. The frame's 3D button is pressed while it is
   * above `0`.
   */
  pitch?(): number
  /**
   * Where a place falls in the map's box, in CSS pixels from its top left.
   * Without it markers cannot be placed, and the connector leaves them hidden.
   */
  project?(place: MapPlace): { x: number; y: number }
  /**
   * Takes off the renderer's own zoom buttons, which the frame's replace, and
   * returns what puts them back. Asked only where the frame draws its own.
   */
  replaceZoom?(): () => void
  /**
   * Turns the view by `by` degrees clockwise, or to the bearing `to`, over the
   * page's motion or at once. What the frame's rotate buttons and keys ask.
   */
  rotate?(
    turn: { by?: number | undefined; to?: number | undefined },
    motion: MapMotion | null,
  ): void
  /** Whether the camera is moving now, by a gesture or an animation. */
  moving?(): boolean
  /**
   * Calls `done` once, the next time the camera stops moving, and returns
   * what stops the waiting.
   */
  onMoveEnd?(done: () => void): () => void
  /**
   * Pads the camera by these CSS pixels, so it centers and frames in the box
   * they leave, **without moving anything on screen**: the place under each
   * pixel stays under it. A renderer with a camera padding of its own uses
   * it, and `fit` then passes its padding as added to the camera's. Without
   * this, the connector adds the padding to each `fit` and hands it to `show`.
   */
  padding?(next: MapPaddingBox): void
  /**
   * Turns the renderer's own keyboard handling off, and returns what turns it
   * back to how it was.
   */
  silenceKeyboard?(): () => void
  /**
   * Brings a place to the middle of the view, at its zoom where it has one.
   * `padding` is given to a driver without `padding` of its own, and is the
   * box to center in.
   */
  show?(
    place: MapPlace & { zoom?: number | undefined },
    motion: MapMotion | null,
    padding?: MapPaddingBox,
  ): void
  /**
   * Tilts the view `by` degrees toward the horizon, or back toward flat where
   * negative, or `to` a tilt, `0` being flat, within what the renderer allows.
   * What the frame's 3D button and tilt keys ask.
   */
  tilt?(tilt: { by?: number | undefined; to?: number | undefined }, motion: MapMotion | null): void
  /**
   * How far the view is zoomed, in the renderer's own levels. The frame says
   * it after a zoom, so a reader hears where a step took them.
   */
  zoom?(): number
  /** Zooms one step in, `1`, or out, `-1`, by whatever a step is to this renderer. */
  zoomBy(direction: 1 | -1, motion: MapMotion | null): void
}

/** What a driver drawing layers tells the connector, and asks of it. */
export interface MapLayerEvents {
  /** The page's motion for a journey, for a cluster of points a press zooms in to. */
  motion(): MapMotion | null
  /** A reader pressed a point: which points layer, by its spec's `id`, and which of its points. */
  press(id: string, index: number): void
  /** The renderer has drawn what the view shows and gone still, which is when to ask what is in view. */
  settled?(): void
}

/** A point or a count a renderer drew in view. */
export interface MapInView {
  /** Which of the layer's points, where it is one. */
  at?: number | undefined
  /** The renderer's id for a count, where it is one. */
  cluster?: number | undefined
  /** How many places a count holds. */
  count?: number | undefined
  place: MapPlace
}

/** A place, in degrees. */
export interface MapPlace {
  lat: number
  lng: number
}

/** A stretch of the world by its south-west and north-east corners. */
export interface MapBounds {
  northEast: MapPlace
  southWest: MapPlace
}

/** How far in from each edge of the view, in CSS pixels. */
export interface MapPaddingBox {
  bottom: number
  left: number
  right: number
  top: number
}

/** How far in from each edge of the view, in CSS pixels, or one inset for all four. */
export type MapPadding = number | MapPaddingBox

/**
 * A layer as a driver draws it, whatever renderer it drives: its kind, the
 * places it passes through or around, and its color settled to sRGB.
 */
export interface MapLayerSpec {
  /** A raster layer's credit for its tiles, which the frame shows with the map's own. */
  attribution?: string | undefined
  /**
   * An area's caption: its words, the place they stand on and which part of
   * them stands there, `center` or `bottom` for words above the place, and
   * the colors to draw them in, an `ink` that reads on the map and a `halo`
   * of the land round it. Drawn above the place names, and never pressed.
   */
  caption?:
    | { anchor: 'bottom' | 'center'; at: MapPlace; halo: string; ink: string; text: string }
    | undefined
  /**
   * A route's edge, drawn wider under it so it reads as laid over the roads
   * rather than as one of them, where the roads are drawn in the same brand;
   * the ring round each point of a points layer. Absent where there is none
   * to draw.
   */
  casing?: string | undefined
  /** How a terrain layer's elevation tiles store heights in their colors. */
  encoding?: 'mapbox' | 'terrarium' | undefined
  /** How many times its real height a raised terrain layer's ground is raised. */
  exaggeration?: number | undefined
  /** Whether a points layer's points are gathered into their counts where they would meet. */
  cluster?: boolean | undefined
  /** `#hex`, `rgb()` or `rgba()`, which every renderer takes. */
  color: string
  /**
   * Drawn quieter: the part of a route already traveled, which the connector
   * cuts from the rest at the route's `progress`.
   */
  faded?: boolean | undefined
  /** Which of a raster layer's `frames` shows, counting from `0`. */
  frame?: number | undefined
  /** A raster layer's tile URLs, one per frame, each with `{z}`, `{x}`, and `{y}` in it. */
  frames?: readonly string[] | undefined
  /**
   * A raster layer drawn as the ground, such as imagery: under the roads and
   * place names, where other raster layers are over the roads.
   */
  ground?: boolean | undefined
  /** The color of a terrain layer's slopes that face the light. Its `color` is the shadow's. */
  highlight?: string | undefined
  /** Stable for as long as the element is in the frame, for a renderer that keys its layers. */
  id: string
  /** What a points layer writes its counts in. */
  ink?: string | undefined
  kind: 'area' | 'buildings' | 'contours' | 'landcover' | 'points' | 'raster' | 'route' | 'terrain'
  /** What the frame's list calls it. */
  label: string
  /** A raster layer's deepest zoom with tiles, past which a renderer enlarges them. */
  maxZoom?: number | undefined
  /** A raster layer's shallowest zoom with tiles of its own; farther out, none is drawn. */
  minZoom?: number | undefined
  /** How opaque a raster layer's tiles are, from `0` to `1`. */
  opacity?: number | undefined
  /**
   * How a route's line is drawn where it is not solid: `dotted` for a leg
   * off the network the rest is routed on, a place set back from its road.
   */
  pattern?: 'dotted' | undefined
  /** Whether a terrain layer raises the ground to its height in 3D. */
  raised?: boolean | undefined
  /** A terrain or contours layer's elevation tile URL, with `{z}`, `{x}`, and `{y}` in it. */
  src?: string | undefined
  /** The unit a contours layer's heights are labeled in. */
  unit?: 'feet' | 'meters' | undefined
  /**
   * In order: along a route, and around an area without repeating the first;
   * a points layer's every point, the same array for as long as its data is
   * the same, so a driver can tell a redraw that moved none of them.
   */
  points: MapPlace[]
}

/** What the connector reads off a marker, which is all it needs of one. */
interface Marker extends HTMLElement {
  /** Whether its place is on the far side of a globe, where it is hidden. */
  behind?: boolean
  /**
   * How far the marker reaches from its point along the line, name included,
   * in CSS pixels. Where it says, the connector turns the name to whichever
   * side of the point has the room.
   */
  extent?(): number
  /** The names of the places it stands for while it leads a cluster, its own first. */
  gathered?: string[]
  /** The marker standing for it while it is gathered into a cluster. */
  gatheredBy?: Marker | undefined
  /** Whether it stands fanned out from a place it shares with others, a leg back to it. */
  fanned?: boolean
  isMapMarker: true
  label?: string | undefined
  lat?: number | undefined
  lng?: number | undefined
  name?: string | undefined
  /** Keeps custom properties in its own shadow root. See `placeOn`. */
  place?(properties: Readonly<Record<string, string | undefined>>): void
  /** Which side of its point the name sits on, in reading order. */
  side?: 'end' | 'start'
}

/** The frame, as far as the connector reads it: whether it gathers its markers. */
interface Frame extends HTMLElement {
  cluster?: boolean | undefined
  /** Says the tile source could not be reached, or with `false`, that it can be. */
  fail?(unreached?: boolean): void
  /** Says the map has been drawn whole, or with `false`, that it no longer is. */
  drawn?(whole?: boolean): void
  /** Which gestures the renderer takes, from the frame's `gestures`. */
  gestureMode?: 'cooperative' | 'free' | 'off'
  /** Pictures of the map in each map type, for the layers menu's cards. */
  mapPreviews?: Partial<Record<MapType, string>>
  /** How the map draws the ground, where it has imagery; absent is standard. */
  mapType?: 'hybrid' | 'satellite' | undefined
}

/**
 * How close a cluster's places may all be, in meters, before pressing it
 * fans them out where they are rather than zooming in: closer than a
 * renderer's deepest zoom draws apart, which is the same door or the same
 * building's addresses.
 */
const SAME_SPOT = 2

/**
 * Where each of `count` places fanned out from one point stands, in pixels
 * from it, `spacing` apart: a ring from the top, clockwise, for as many as
 * sit round one comfortably, and a spiral out from the middle for more, each
 * turn `spacing` further out, so a hundred take no more room than they need.
 */
const fanOut = (count: number, spacing: number): { x: number; y: number }[] => {
  if (count <= 8) {
    const radius = Math.max(spacing, (count * spacing) / (2 * Math.PI))
    return Array.from({ length: count }, (_, at) => {
      const angle = -Math.PI / 2 + (at * 2 * Math.PI) / count
      return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
    })
  }
  let angle = 0
  let length = spacing
  return Array.from({ length: count }, () => {
    angle += spacing / length
    length = spacing + (spacing / (2 * Math.PI)) * angle
    return {
      x: length * Math.cos(angle - Math.PI / 2),
      y: length * Math.sin(angle - Math.PI / 2),
    }
  })
}

/** Whether a cluster's names are the ones it already has, so it is not written again every frame. */
const sameNames = (had: readonly string[] | undefined, names: readonly string[]): boolean =>
  (had?.length ?? 0) === names.length && names.every((name, at) => had?.[at] === name)

const isMarker = (node: unknown): node is Marker =>
  (node as Partial<Marker> | null)?.isMapMarker === true

/** What the connector reads off a position. */
interface Position extends HTMLElement {
  /** In meters, which the ring is drawn as. */
  accuracy?: number | undefined
  /** In degrees clockwise from north. */
  heading?: number | undefined
  isMapPosition: true
  lat?: number | undefined
  lng?: number | undefined
  /** Keeps custom properties in its own shadow root. See `placeOn`. */
  place?(properties: Readonly<Record<string, string | undefined>>): void
}

const isPosition = (node: unknown): node is Position =>
  (node as Partial<Position> | null)?.isMapPosition === true

/**
 * Stands a marker or a position where the map draws it: each custom property
 * given, and each one given as `undefined` taken away.
 *
 * **Through the element's own `place`**, which keeps them in its shadow root.
 * The element is the page's markup, and so is its `style`: written there, a
 * place was markup the server never sent, and a page that set `style` itself
 * wiped it. Onto `style` only for an element of the page's own making with no
 * `place` of its own.
 */
const placeOn = (
  element: Marker | Position,
  properties: Readonly<Record<string, string | undefined>>,
): void => {
  if (element.place) {
    element.place(properties)
    return
  }
  for (const [name, value] of Object.entries(properties)) {
    if (value === undefined) {
      element.style.removeProperty(name)
    } else {
      element.style.setProperty(name, value)
    }
  }
}

/** No place at all, which hides a position until it has one again. */
const UNPLACED_POSITION = {
  '--_map-position-heading': undefined,
  '--_map-position-pitch': undefined,
  '--_map-position-radius': undefined,
  '--_map-position-x': undefined,
  '--_map-position-y': undefined,
}

/**
 * The contrast an area's caption clears against the land: WCAG's AA for text,
 * which is what the style's own labels clear by default.
 */
const CAPTION_CONTRAST = 4.5

/** Meters in a degree of latitude, which is near enough constant for a ring. */
const METERS_PER_DEGREE = 111_320

/**
 * The least room `fit()` frames a place with, in degrees either side: about
 * half a kilometer. Framing one place, or several at one spot, is a box of no
 * size, which a renderer answers with its deepest zoom.
 */
const LEAST_REACH = 0.005

/**
 * The stretch of the world some places cover, and their middle, with at least
 * `least` degrees either side where they cover less than that.
 *
 * **No least reach for a cluster that was pressed**, which is framed to come
 * apart: widened to half a kilometer, a cluster of places a street apart was
 * framed as far out as it already was, and pressing it never opened it.
 *
 * **One pass rather than `Math.max(...lats)`**, which spreads every place into
 * an argument list and throws past about 65,000 of them in Safari: a points
 * layer of that size made `fit()` throw.
 *
 * **Measured the short way round.** Longitudes are taken within 180 degrees of
 * the first place, so two places either side of the antimeridian are a degree
 * apart and not the whole world: framed naively, 179.5 and -179.5 zoomed out
 * to the globe, and their middle landed at 0. The bounds may run past 180 as
 * a result, which both renderers draw.
 */
export const reachOf = (
  places: readonly MapPlace[],
  least = 0,
): { bounds: MapBounds; middle: MapPlace } => {
  const first = places[0]?.lng ?? 0
  let north = -90
  let south = 90
  let east = -Infinity
  let west = Infinity
  let lats = 0
  let lngs = 0
  for (const place of places) {
    const lng = place.lng + 360 * Math.round((first - place.lng) / 360)
    north = Math.max(north, place.lat)
    south = Math.min(south, place.lat)
    east = Math.max(east, lng)
    west = Math.min(west, lng)
    lats += place.lat
    lngs += lng
  }
  const count = Math.max(places.length, 1)
  const across = ((lngs / count + 540) % 360) - 180
  if (north - south < least && east - west < least) {
    north += least
    south -= least
    east += least
    west -= least
  }
  return {
    bounds: { northEast: { lat: north, lng: east }, southWest: { lat: south, lng: west } },
    middle: { lat: lats / count, lng: across },
  }
}

/** How far ahead of a position its heading is measured on the screen, in meters. */
const AHEAD = 10

/** What the connector reads off a route or an area. */
interface Layer extends HTMLElement {
  /** A raster layer's credit for its tiles. */
  attribution?: string | undefined
  /** An area's words, drawn on the map with it. */
  caption?: string | undefined
  /** Where an area's caption stands: in it, or above its northernmost point. */
  captionPlacement?: 'inside' | 'outside' | undefined
  /** A points layer's: whether its points gather into counts. */
  cluster?: boolean | undefined
  /** A points layer's data as a script set it. */
  data?: unknown
  /** A raster layer's frame shown, counting from `0`. */
  frame?: number | undefined
  /** A raster layer's tile URLs, one per frame. */
  frames?: string[] | undefined
  /** A terrain layer's: how its tiles store heights. */
  encoding?: 'mapbox' | 'terrarium' | undefined
  /** A terrain layer's: how many times its real height the ground is raised. */
  exaggeration?: number | undefined
  /** The layer's built-in name, which stands where `label` is empty. */
  fallbackLabel?: string | undefined
  /** A raster layer's: drawn as the ground, under the roads. */
  ground?: boolean | undefined
  isMapLayer: true
  label?: string | undefined
  layerKind:
    | 'area'
    | 'buildings'
    | 'contours'
    | 'landcover'
    | 'points'
    | 'raster'
    | 'route'
    | 'terrain'
  /** A raster layer's deepest zoom with tiles of its own. */
  maxZoom?: number | undefined
  /** A raster layer's shallowest zoom with tiles of its own. */
  minZoom?: number | undefined
  /** A points layer's: the property each point is named by. */
  nameKey?: string | undefined
  /** A terrain layer's: whether the ground is raised to its height in 3D. */
  raised?: boolean | undefined
  /** A contours layer's: the unit its heights are labeled in. */
  unit?: 'feet' | 'meters' | undefined
  /** A raster layer's opacity, from `0` to `1`. */
  opacity?: number | undefined
  points?: MapPlace[] | undefined
  /** A points layer's GeoJSON file, fetched where `data` is not set; a raster layer's one tile URL. */
  src?: string | undefined
  /** A points layer's points and counts in view, which the connector writes and the layer walks. */
  walk?: Walked[] | undefined
  progress?: number | undefined
  /** The styled route's line, which is dotted or solid. */
  stroke?: string | undefined
}

/**
 * How far along a line each of its points is, in meters from the first:
 * degrees with longitude narrowed by the latitude, which is a flat map's idea
 * of length and near enough over a city.
 *
 * **The one measure of a route's progress.** A route is cut at its `progress`
 * by this, so a page moving something along the route measures with it too:
 * measured in plain degrees, a walker's share of the walk and the connector's
 * cut disagreed by up to a hundred meters, and the line under the walker was
 * still bright behind it.
 */
export const distancesAlong = (points: readonly MapPlace[]): number[] => {
  let total = 0
  return points.map((point, at) => {
    const from = points[at - 1]
    if (from) {
      total +=
        Math.hypot(
          point.lat - from.lat,
          (point.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180),
        ) * METERS_PER_DEGREE
    }
    return total
  })
}

/** A line cut at a fraction of its length, by `distancesAlong`, into the part behind and the part ahead, the cut point on both. */
const cut = (points: MapPlace[], fraction: number): [MapPlace[], MapPlace[]] => {
  const along = distancesAlong(points)
  const legs = along.slice(1).map((distance, at) => distance - (along[at] as number))
  let left = (along.at(-1) ?? 0) * fraction
  for (let at = 0; at < legs.length; at++) {
    const leg = legs[at] as number
    if (left <= leg) {
      const [from, to] = [points[at] as MapPlace, points[at + 1] as MapPlace]
      const part = leg > 0 ? left / leg : 0
      const middle = {
        lat: from.lat + (to.lat - from.lat) * part,
        lng: from.lng + (to.lng - from.lng) * part,
      }
      return [
        [...points.slice(0, at + 1), middle],
        [middle, ...points.slice(at + 1)],
      ]
    }
    left -= leg
  }
  return [points, []]
}

/** A point or a count in view as a points layer walks it. */
interface Walked {
  count?: number | undefined
  key: string
  label?: string | undefined
  value?: string | undefined
  x: number
  y: number
}

/** The most points and counts a layer walks: past it, a reader zooms in or the layer clusters. */
const WALKED = 100

/**
 * How tall a line of the walk is, in CSS pixels: points whose tops fall in one
 * band are walked along it, the way text runs. Sorted by exact height, points
 * a pixel apart were walked right, then far left, then right again.
 */
const WALK_LINE = 24

/** How long after the view stops moving the walk is asked again, in milliseconds. */
const WALK_SETTLES = 250

/** How far a press may travel, in CSS pixels, and still be a press and not a drag. */
const DRAGGED = 4

/** Whether a walk is the one a layer already has, to the pixel, so it is not written again. */
const sameWalk = (had: readonly Walked[] | undefined, walk: readonly Walked[]): boolean =>
  (had?.length ?? 0) === walk.length &&
  walk.every((one, at) => {
    const was = had?.[at]
    return (
      was?.key === one.key &&
      Math.round(was.x) === Math.round(one.x) &&
      Math.round(was.y) === Math.round(one.y) &&
      was.label === one.label &&
      was.value === one.value &&
      was.count === one.count
    )
  })

const isLayer = (node: unknown): node is Layer =>
  (node as Partial<Layer> | null)?.isMapLayer === true

/** Each layer's id, kept as long as the element is. */
const ids = new WeakMap<Element, string>()
let minted = 0
const idOf = (element: Element): string => {
  let id = ids.get(element)
  if (!id) {
    minted += 1
    id = `helix-layer-${minted}`
    ids.set(element, id)
  }
  return id
}

/** How a connection is made, where the defaults are not wanted. */
export interface ConnectOptions {
  /**
   * Whether the renderer's credit fills the frame's `attribution` slot. On by
   * default, and left alone either way where the page slotted its own. A
   * snapshot's credit stays until the renderer's is written, and stays for
   * good with `false`.
   */
  credit?: boolean | undefined
  /**
   * How close two markers' points may come on screen, in CSS pixels, before
   * a frame that gathers its markers draws them as one. 40 by default, about
   * where two points and their names begin to draw over each other.
   */
  clusterDistance?: number | undefined
  /**
   * Whether pressing a cluster zooms in to its places. On by default; off for
   * a page that answers `helix-map-cluster` itself, listing them in a panel.
   */
  clusterZoom?: boolean | undefined
  /**
   * Who answers the arrow keys: the frame, whose region is the tab stop, or
   * the renderer's own handler, which is the way back for a view that wants
   * the renderer's rotate and pitch. `frame` by default.
   */
  keyboard?: 'frame' | 'renderer' | undefined
  /**
   * Whether the camera is padded by the safe area a Stage hands the frame, so
   * the map centers and frames its places in the space the panels leave. On
   * by default. `false` leaves the camera alone; a function is given the safe
   * area and returns the padding to use, such as more at the top.
   *
   * **Do not add the stage's insets to the padding yourself** as well, or the
   * panels are counted twice. A page that sets the camera's padding with the
   * renderer's own call takes it over: the connector stops changing it and
   * says so once.
   */
  safeArea?: boolean | ((area: MapPaddingBox) => MapPadding) | undefined
}

/** A connection, which is ended rather than left to leak. */
export interface MapConnection {
  /** Stops answering the frame and puts back everything connecting changed. */
  disconnect(): void
  /**
   * Frames every place the frame holds, its markers and every point of its
   * routes and areas, inset by `padding`, 48 pixels by default, at the page's
   * pace for a journey, or at once with `animate: false`, which is what framing
   * a map that is still settling its size wants. Nothing where the frame
   * holds no place or the driver cannot frame.
   */
  fit(options?: { animate?: boolean | undefined; padding?: MapPadding | undefined }): void
}

/** No padding at any edge. */
const NO_PADDING: MapPaddingBox = { bottom: 0, left: 0, right: 0, top: 0 }

/** A padding as four edges. */
const boxOf = (padding: MapPadding): MapPaddingBox =>
  typeof padding === 'number'
    ? { bottom: padding, left: padding, right: padding, top: padding }
    : padding

const addPadding = (one: MapPadding, other: MapPaddingBox): MapPaddingBox => {
  const box = boxOf(one)
  return {
    bottom: box.bottom + other.bottom,
    left: box.left + other.left,
    right: box.right + other.right,
    top: box.top + other.top,
  }
}

/** Whether two paddings are the same, to half a pixel, which a renderer may round to. */
const samePadding = (one: MapPaddingBox, other: MapPaddingBox): boolean =>
  Math.abs(one.bottom - other.bottom) < 0.5 &&
  Math.abs(one.left - other.left) < 0.5 &&
  Math.abs(one.right - other.right) < 0.5 &&
  Math.abs(one.top - other.top) < 0.5

const isNoPadding = (padding: MapPaddingBox): boolean => samePadding(padding, NO_PADDING)

/** The box the map is drawn in, which a pan is a fraction of. */
const viewportOf = (frame: HTMLElement): { width: number; height: number } => {
  const box = (
    frame.shadowRoot?.querySelector('[part="viewport"]') ?? frame
  ).getBoundingClientRect()
  return { height: box.height, width: box.width }
}

/**
 * Connects a Map frame to a renderer through its driver.
 *
 * **Everything that is the same for every renderer happens here**, once:
 * `helix-map-pan` and `helix-map-zoom` answered in pixels and a direction, with
 * no motion where the reader asked for none; the renderer's keyboard handler
 * silenced and its canvas taken out of the tab order, so a reader meets one
 * named stop and one set of keys rather than the frame and an unnamed canvas
 * that answers differently; the renderer's own zoom buttons taken off where
 * the frame draws its own; the frame's markers stood on their places as the
 * view moves, and brought into view as the keyboard reaches them; and the
 * renderer's credit written into the frame's
 * `attribution` slot as text and links, kept current as its sources change,
 * in place of a snapshot's.
 *
 * The frame is `helix-map` or `helix-headless-map`, and the driver is
 * `mapLibreDriver`, `leafletDriver` or one of the page's own.
 */
export const connectMap = (
  frame: HTMLElement,
  driver: MapDriver,
  options: ConnectOptions = {},
): MapConnection => {
  /* Whether the connection still stands, and whether it is still being set
     up. First, since a renderer can call back into the connector while it is
     still setting up. */
  let live = true
  let starting = true

  /* **The safe area a Stage hands the frame**, the space its panels cover, by
     which the camera is padded. `safe` is what the connector pads by now,
     after `options.safeArea`; `padded` is what it last wrote to a camera
     with a padding of its own, and `original` what that camera had before. */
  const keepsSafe = options.safeArea !== false
  let safe: MapPaddingBox = NO_PADDING
  let padded: MapPaddingBox | undefined
  let original: MapPaddingBox | undefined
  /* Set once the page writes the camera's padding itself, after which the
     connector leaves it alone. */
  let taken = false
  /* The page's last `fit`, rerun once the first safe area arrives unless the
     reader has moved the map since; and whether one is in flight. */
  let lastFit: { animate?: boolean | undefined; padding?: MapPadding | undefined } | undefined
  let fitMoving = false
  let readerMoved = false
  let stopWaitingMove: (() => void) | undefined
  /** The padding a `fit` asks a driver for: added to the safe area where the camera has none. */
  const fitPadding = (padding: MapPadding): MapPadding =>
    driver.padding || isNoPadding(safe) ? padding : addPadding(padding, safe)
  /** Centers a place in the space the panels leave. */
  const showAt = (place: MapPlace, motion: MapMotion | null): void => {
    if (driver.padding || isNoPadding(safe)) {
      driver.show?.(place, motion)
    } else {
      driver.show?.(place, motion, safe)
    }
  }
  const handlePan = (event: Event): void => {
    const { by, to } = (event as CustomEvent<ViewportPanDetail>).detail
    const { height, width } = viewportOf(frame)
    /* `start` and `end` are the way text runs, which a right-to-left page
       reverses, and a renderer only knows left and right. */
    const inline = (to === 'end' ? 1 : to === 'start' ? -1 : 0) * (isRtl(frame) ? -1 : 1)
    const block = to === 'down' ? 1 : to === 'up' ? -1 : 0
    driver.panBy(inline * width * by, block * height * by, motionOf(frame, 'step'))
  }
  const handleZoom = (event: Event): void => {
    const { by } = (event as CustomEvent<ViewportZoomDetail>).detail
    if (by !== 0) {
      driver.zoomBy(by > 0 ? 1 : -1, motionOf(frame, 'step'))
    }
  }
  frame.addEventListener('helix-map-pan' satisfies keyof HTMLElementEventMap, handlePan)
  frame.addEventListener('helix-map-zoom' satisfies keyof HTMLElementEventMap, handleZoom)
  /* **Rotate and tilt, where the renderer can.** A driver without them, such
     as Leaflet's, which draws flat, leaves the buttons doing nothing. */
  const handleRotate = (event: Event): void => {
    const { by, to } = (event as CustomEvent<{ by?: number; to?: number }>).detail
    driver.rotate?.({ by, to }, motionOf(frame, 'step'))
  }
  /* A tilt to an angle is the 3D button, 50 degrees each way, and takes the
     pace of a journey. A tilt by an angle is one press of Shift with an arrow. */
  const handleTilt = (event: Event): void => {
    const { by, to } = (event as CustomEvent<{ by?: number; to?: number }>).detail
    driver.tilt?.({ by, to }, motionOf(frame, to === undefined ? 'step' : 'journey'))
  }
  frame.addEventListener('helix-map-rotate' satisfies keyof HTMLElementEventMap, handleRotate)
  frame.addEventListener('helix-map-tilt' satisfies keyof HTMLElementEventMap, handleTilt)
  /* The frame's `bearing` and `pitch` follow the view, so its Face north
     needle points north as the map turns, and its 3D button is pressed while
     the map is tilted. Rounded, so a still map writes nothing. */
  const holder = frame as HTMLElement & { bearing?: number; pitch?: number }
  const syncBearing = (): void => {
    const bearing = Math.round((driver.bearing?.() ?? 0) * 10) / 10
    if ('bearing' in holder && holder.bearing !== bearing) {
      holder.bearing = bearing
    }
    const pitch = Math.round((driver.pitch?.() ?? 0) * 10) / 10
    if ('pitch' in holder && holder.pitch !== pitch) {
      holder.pitch = pitch
    }
  }
  syncBearing()
  const stopBearing = driver.bearing || driver.pitch ? driver.onView?.(syncBearing) : undefined
  /* **The frame is told the view moved, so it can say so.** Its keys and
     buttons only ask; this is what answers, and only an answer is worth
     announcing. The zoom goes with it, rounded as the bearing is. */
  const viewed = frame as HTMLElement & { moved?: () => void; zoomLevel?: number | undefined }
  const syncView = (): void => {
    const zoom = driver.zoom ? Math.round(driver.zoom() * 10) / 10 : undefined
    if ('zoomLevel' in viewed && viewed.zoomLevel !== zoom) {
      viewed.zoomLevel = zoom
    }
    viewed.moved?.()
  }
  syncView()
  const stopView = driver.onView?.(syncView)

  /* **The Satellite map type hides the renderer's roads and names**, and the
     others show them: asked only when that changes, since the renderer shows
     them to begin with. */
  let bare = false
  const syncType = (): void => {
    const next = (frame as Frame).mapType === 'satellite'
    if (next !== bare) {
      bare = next
      driver.labels?.(!next)
    }
  }
  syncType()
  /* **The menu's pictures, drawn when it opens**, and drawn again only once
     the view has moved: a picture of each map type is a small map rendered
     and read back, which is too much to do on every open of a still map. */
  let stale = true
  const stopWatchingPreviews = driver.previews
    ? driver.onView?.(() => {
        stale = true
      })
    : undefined
  let picturing: Promise<unknown> | undefined
  const drawPreviews = (): void => {
    const imagery = [...frame.children]
      .filter(isLayer)
      .find((layer) => layer.layerKind === 'raster' && layer.ground === true)
    const src = imagery?.src ?? imagery?.frames?.at(-1)
    if (!driver.previews || !src || !stale || picturing) {
      return
    }
    stale = false
    picturing = driver
      .previews({
        imagery: { maxZoom: imagery?.maxZoom, minZoom: imagery?.minZoom, src },
        types: ['standard', 'hybrid', 'satellite'],
      })
      .then((previews) => {
        /* Not onto a frame this connection has already let go. */
        if (live) {
          ;(frame as Frame).mapPreviews = previews
        }
      })
      .catch(() => {
        stale = true
      })
      .finally(() => {
        picturing = undefined
      })
  }

  const restoreKeyboard = options.keyboard === 'renderer' ? undefined : driver.silenceKeyboard?.()

  /* One set of zoom buttons: the renderer's go while the frame draws its
     own, and stay where a page turned the frame's off. */
  let restoreZoom: (() => void) | undefined
  const replaceZoom = (): void => {
    if (!restoreZoom && frame.shadowRoot?.querySelector('[part~="zoom-in"]')) {
      restoreZoom = driver.replaceZoom?.()
    }
  }
  replaceZoom()
  /* **And again once the frame has drawn**, since connecting in the same
     turn the element was defined finds its first render still to come: the
     zoom buttons were not there to be found, and the renderer's own stayed
     beside them. */
  void (frame as HTMLElement & { updateComplete?: Promise<unknown> }).updateComplete?.then(() => {
    if (live) {
      replaceZoom()
    }
  })

  /* Out of the tab order, and back to exactly what it was: a renderer that
     wrote `tabindex="0"` gets `0` back, one that wrote nothing gets nothing. */
  const focusable = options.keyboard === 'renderer' ? null : (driver.focusTarget?.() ?? null)
  const tabindex = focusable?.getAttribute('tabindex') ?? null
  focusable?.setAttribute('tabindex', '-1')

  /* The page's own credit wins: a frame that arrived with one slotted is
     one whose credit somebody is already keeping. */
  const owned = [...frame.children].some(
    (child) => child.getAttribute('slot') === 'attribution' && !child.hasAttribute(CREDIT),
  )
  /* **A snapshot's credit stands until the renderer's is written**, so the
     frame credits the map from the first paint, and steps aside at once for
     the page's own. Hidden rather than removed, as the snapshot is, since
     the page's framework may own it. */
  const served = [...frame.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement &&
      child.getAttribute('slot') === 'attribution' &&
      child.hasAttribute(CREDIT),
  )
  const stepAside = (): void => {
    for (const one of served) {
      one.hidden = true
      one.style.display = 'none'
    }
  }
  if (owned) {
    stepAside()
  }
  let credit: HTMLElement | undefined
  let listening: { read(): string[]; stop(): void } | undefined
  /* **What the credit last said, so saying it again writes nothing.** A
     renderer reports a source changed for every tile it loads and every time
     a route is redrawn, and rebuilding the links each time took a reader's
     focus off the one they had tabbed to. */
  let written: string | undefined
  /* **Once per turn, however many changes arrive in it.** A renderer says its
     credit may have changed on every layer added or removed and every style
     change, and each read walks every layer and parses every credit: Leaflet
     redrawing five hundred points asked a thousand times in one update. */
  let crediting = false
  const creditSoon = (): void => {
    if (crediting) {
      return
    }
    crediting = true
    queueMicrotask(() => {
      crediting = false
      if (live) {
        writeCredit()
      }
    })
  }
  const writeCredit = (): void => {
    if (!listening || !credit) {
      return
    }
    const parts = creditParts(listening.read())
    const said = JSON.stringify(parts)
    if (said === written) {
      return
    }
    written = said
    const nodes = parts.map((part) => {
      if (part.href === undefined) {
        return document.createTextNode(part.text)
      }
      const link = document.createElement('a')
      link.href = part.href
      link.rel = 'noopener noreferrer'
      link.target = '_blank'
      /* Helix's own helper for a link in the text's own color, so a credit
         says who made the map without being the brightest thing under it. */
      link.dataset.link = 'quiet'
      link.textContent = part.text
      return link
    })
    credit.replaceChildren(...nodes)
    /* Slotted only while it says something: the strip draws its hairline on
       what is slotted, so an empty credit was an empty strip with a line
       over it, and `hidden` loses to the strip's own `display`. */
    if (nodes.length === 0) {
      credit.remove()
    } else {
      stepAside()
      if (credit.parentNode !== frame) {
        frame.append(credit)
      }
    }
  }
  if (options.credit !== false && !owned && driver.credits) {
    credit = document.createElement('span')
    credit.setAttribute('slot', 'attribution')
    credit.setAttribute(CREDIT, '')
    listening = driver.credits(creditSoon)
    writeCredit()
  }

  /* **Markers, stood on their places every time the view moves.** Written as
     custom properties on each marker, which its stylesheet reads, the way a
     canvas places its cards. A marker off the edge is still placed and the
     viewport clips it, so one scrolled back into view is already there. */
  const markers = (): Marker[] => [...frame.children].filter(isMarker)
  /* Each cluster by the marker drawn for it, as the last placing gathered them. */
  let clusters = new Map<Marker, Marker[]>()
  /* **The places fanned out from one spot**, by the spot and how many pixels
     ten meters were when they fanned: a zoom changes that, and closes them,
     since the cluster may have come apart or grown; a pan does not, and the
     fan moves with the map. */
  let fanned:
    | { members: Marker[]; place: MapPlace; scale: number; zoom?: number | undefined }
    | undefined
  const scaleOf = (place: MapPlace): number => {
    if (!driver.project) {
      return 0
    }
    const at = driver.project(place)
    const north = driver.project({ lat: place.lat + 10 / METERS_PER_DEGREE, lng: place.lng })
    return Math.hypot(north.x - at.x, north.y - at.y)
  }
  const positions = (): Position[] => [...frame.children].filter(isPosition)
  /* **A route needs two points and an area three**, and one with fewer is a
     layer still being written rather than a shape to draw: MapLibre refuses a
     one-point line outright. */
  /* **A points layer's data, fetched once per file and read once per set.**
     Its file is asked for the first time it is drawn and drawn again when it
     arrives; its places are read from the data once, and the same array
     handed on until the data or the name key changes, so a redraw for a
     color is not thousands of points parsed again and sent to a worker. */
  const fetched = new WeakMap<Layer, { data?: unknown; src: string }>()
  const read = new WeakMap<Layer, { data: unknown; nameKey: string; points: MapPoints }>()
  const dataOf = (layer: Layer): unknown => {
    if (layer.data !== undefined || !layer.src) {
      return layer.data
    }
    const had = fetched.get(layer)
    if (had?.src === layer.src) {
      return had.data
    }
    const asked: { data?: unknown; src: string } = { src: layer.src }
    fetched.set(layer, asked)
    fetch(layer.src)
      .then((response) =>
        response.ok
          ? response.json()
          : Promise.reject(new Error(`${asked.src}: ${response.status}`)),
      )
      .then((data: unknown) => {
        if (fetched.get(layer) === asked && live) {
          asked.data = data
          soon({ draw: true })
        }
      })
      .catch((error: unknown) => console.error(error))
    return undefined
  }
  const pointsOf = (layer: Layer): MapPoints => {
    const data = dataOf(layer)
    const nameKey = layer.nameKey ?? 'name'
    const had = read.get(layer)
    if (had && had.data === data && had.nameKey === nameKey) {
      return had.points
    }
    const points = pointsFrom(data, nameKey)
    read.set(layer, { data, nameKey, points })
    return points
  }
  /* Each points layer by its spec's id, for a press to find its element. */
  const pointLayers = new Map<string, Layer>()
  /* **What each points layer walks**, asked of the renderer when it goes
     still: in reading order, top to bottom and along each line the way text
     runs, at most `WALKED` of them, each by a key that stays its own while it
     stays in view. */
  let seen = new Map<Layer, (Omit<Walked, 'x' | 'y'> & { place: MapPlace })[]>()
  const look = (): void => {
    if (!live || !drawn?.inView || !driver.project) {
      return
    }
    const project = driver.project
    const rtl = isRtl(frame)
    const next = new Map<Layer, (Omit<Walked, 'x' | 'y'> & { place: MapPlace })[]>()
    for (const [id, layer] of pointLayers) {
      if (layer.parentElement !== frame) {
        continue
      }
      const { names, values } = pointsOf(layer)
      const found = drawn.inView(id).map((one) => ({ at: project(one.place), one }))
      found.sort(
        (a, b) =>
          Math.floor(a.at.y / WALK_LINE) - Math.floor(b.at.y / WALK_LINE) ||
          (rtl ? b.at.x - a.at.x : a.at.x - b.at.x),
      )
      next.set(
        layer,
        found.slice(0, WALKED).map(({ one }) =>
          one.cluster !== undefined
            ? { count: one.count ?? 0, key: `c:${one.cluster}`, place: one.place }
            : {
                key: `p:${one.at}`,
                label: names[one.at ?? -1] || undefined,
                place: one.place,
                value: values[one.at ?? -1],
              },
        ),
      )
    }
    for (const layer of seen.keys()) {
      if (!next.has(layer) && (layer.walk?.length ?? 0) > 0) {
        layer.walk = []
      }
    }
    seen = next
    place()
  }
  /* **The theme's land and ink, read once** for the captions' colors, and
     again when the theme moves: reading them paints a pixel to settle each
     token, and a route walking along its progress redraws every layer every
     frame. `null` where the page has no tokens to read. */
  let captionTheme: { halo: string; ink: Rgb; land: Rgb } | null | undefined
  /**
   * An area's caption: where it stands, and colors that read on the map, the
   * area's own color brought toward the ink until it clears AA against the
   * land, haloed in the land. In the area's color where there is no theme.
   */
  const captionOf = (
    layer: Layer,
    text: string,
    color: string,
  ): NonNullable<MapLayerSpec['caption']> => {
    if (captionTheme === undefined) {
      const colors = colorsNow(frame)
      const land = colors ? parseColor(colors.surface) : undefined
      const ink = colors ? parseColor(colors.foreground) : undefined
      captionTheme = colors && land && ink ? { halo: colors.surface, ink, land } : null
    }
    const own = parseColor(color)
    return {
      ...captionAt(layer.points ?? [], layer.captionPlacement ?? 'inside'),
      halo: captionTheme?.halo ?? 'rgba(0, 0, 0, 0)',
      ink:
        captionTheme && own
          ? legible(own, captionTheme.ink, captionTheme.land, CAPTION_CONTRAST)
          : color,
      text,
    }
  }
  /* **A hidden layer is not drawn**, which is how the frame's layers menu
     turns one off, and how a page can. **Nor is imagery of the ground while
     no map type shows it**, which the frame decides by its `mapType` and no
     longer writes onto the layer. */
  const readLayers = (): MapLayerSpec[] => {
    /* Filled as the layers are read, so a points layer taken off the page is
       not kept for the life of the connection. */
    pointLayers.clear()
    return readShown()
  }
  const readShown = (): MapLayerSpec[] =>
    [...frame.children]
      .filter(isLayer)
      .filter((layer) => !(layer as HTMLElement).hidden)
      .filter(
        (layer) =>
          !(layer.layerKind === 'raster' && layer.ground === true && !(frame as Frame).mapType),
      )
      .flatMap((layer): MapLayerSpec[] => {
        const color = settledColor(layer)
        /* **Buildings are the tiles' own**, raised by the renderer, so the
           spec carries only their color. */
        /* **Terrain is its elevation tiles and two colors**, the shadow's
           and the highlight's, which the styled tier sets as the element's
           color and border. */
        /* **Contours are their elevation tiles, their color, and the unit
           their heights are in**; land cover is the color of the land its
           covers are mixed into, and the map's own tiles. */
        if (layer.layerKind === 'contours') {
          if (!layer.src) {
            return []
          }
          return [
            {
              ...(layer.attribution ? { attribution: layer.attribution } : {}),
              color,
              encoding: layer.encoding === 'mapbox' ? 'mapbox' : 'terrarium',
              id: idOf(layer),
              kind: 'contours',
              label: layer.label || layer.fallbackLabel || '',
              ...(typeof layer.maxZoom === 'number' ? { maxZoom: layer.maxZoom } : {}),
              points: [],
              src: layer.src,
              unit: layer.unit === 'feet' ? 'feet' : 'meters',
            },
          ]
        }
        if (layer.layerKind === 'landcover') {
          return [
            {
              color,
              id: idOf(layer),
              kind: 'landcover',
              label: layer.label || layer.fallbackLabel || '',
              points: [],
            },
          ]
        }
        if (layer.layerKind === 'terrain') {
          if (!layer.src) {
            return []
          }
          return [
            {
              ...(layer.attribution ? { attribution: layer.attribution } : {}),
              color,
              encoding: layer.encoding === 'mapbox' ? 'mapbox' : 'terrarium',
              exaggeration: Math.max(0, layer.exaggeration ?? 1),
              highlight: settledColor(layer, 'border-top-color'),
              id: idOf(layer),
              kind: 'terrain',
              label: layer.label || layer.fallbackLabel || '',
              ...(typeof layer.maxZoom === 'number' ? { maxZoom: layer.maxZoom } : {}),
              points: [],
              raised: layer.raised === true,
              src: layer.src,
            },
          ]
        }
        if (layer.layerKind === 'buildings') {
          return [
            {
              color,
              id: idOf(layer),
              kind: 'buildings',
              label: layer.label || layer.fallbackLabel || '',
              points: [],
            },
          ]
        }
        /* **A raster layer is its tile URLs and the one shown**, `src` being a
           layer of one frame. The last frame shows until one is chosen. */
        if (layer.layerKind === 'raster') {
          const frames = layer.frames?.length ? [...layer.frames] : layer.src ? [layer.src] : []
          if (frames.length === 0) {
            return []
          }
          const last = frames.length - 1
          return [
            {
              ...(layer.attribution ? { attribution: layer.attribution } : {}),
              color,
              frame: Math.min(Math.max(0, layer.frame ?? last), last),
              frames,
              ...(layer.ground ? { ground: true } : {}),
              id: idOf(layer),
              kind: 'raster',
              label: layer.label || layer.fallbackLabel || '',
              ...(typeof layer.maxZoom === 'number' ? { maxZoom: layer.maxZoom } : {}),
              ...(typeof layer.minZoom === 'number' ? { minZoom: layer.minZoom } : {}),
              opacity: Math.min(Math.max(0, layer.opacity ?? 0.7), 1),
              points: [],
            },
          ]
        }
        /* **Points are drawn from their data**, ringed in the border's color
           and counted in the outline's. */
        if (layer.layerKind === 'points') {
          const { points } = pointsOf(layer)
          if (points.length === 0) {
            return []
          }
          const id = idOf(layer)
          pointLayers.set(id, layer)
          return [
            {
              casing: settledColor(layer, 'border-top-color'),
              cluster: layer.cluster === true,
              color,
              id,
              ink: settledColor(layer, 'outline-color'),
              kind: 'points',
              label: layer.label || layer.fallbackLabel || '',
              points,
            },
          ]
        }
        if ((layer.points?.length ?? 0) < (layer.layerKind === 'area' ? 3 : 2)) {
          return []
        }
        /* **The edge is the element's border color**, which the styled tier
           sets to the surface and a page can set to anything; where it is the
           route's own color, which is what an unstyled element's border is,
           there is no casing to draw. */
        const edge = layer.layerKind === 'route' ? settledColor(layer, 'border-top-color') : color
        /* A dotted leg takes no casing: an edge under a line of dots is a
           dashed band, not a line of dots. */
        const dotted = layer.layerKind === 'route' && layer.stroke === 'dotted'
        const words = layer.layerKind === 'area' ? layer.caption?.trim() : undefined
        const spec: MapLayerSpec = {
          ...(words ? { caption: captionOf(layer, words, color) } : {}),
          ...(edge && edge !== color && !dotted ? { casing: edge } : {}),
          color,
          id: idOf(layer),
          kind: layer.layerKind,
          label: layer.label || layer.fallbackLabel || '',
          ...(dotted ? { pattern: 'dotted' as const } : {}),
          points: (layer.points ?? []).map(({ lat, lng }) => ({ lat, lng })),
        }
        /* **A route under way is two lines**, the part behind drawn quieter,
           cut at its progress: none of it behind draws it whole, and all of
           it behind draws it all quieter. */
        const progress = layer.layerKind === 'route' ? layer.progress : undefined
        if (typeof progress !== 'number' || progress <= 0) {
          return [spec]
        }
        if (progress >= 1) {
          return [{ ...spec, faded: true }]
        }
        const [behind, ahead] = cut(spec.points, progress)
        return [
          { ...spec, faded: true, id: `${spec.id}-behind`, points: behind },
          { ...spec, points: ahead },
        ]
      })
  /* **A point pressed is a place pressed**, reported as a marker's press is,
     from the points layer it belongs to, with its id or its name. */
  const drawn = driver.layers?.(readLayers, {
    motion: () => motionOf(frame, 'journey'),
    press: (id, index) => {
      const layer = pointLayers.get(id)
      const value = layer ? pointsOf(layer).values[index] : undefined
      if (layer && value !== undefined) {
        layer.dispatchEvent(new HelixActivateEvent({ value }))
      }
    },
    /* A task later while connecting: Leaflet says it is still from inside
       its first draw, while this call is still returning what `look` reads. */
    settled: () => (starting ? queueMicrotask(look) : look()),
  })
  const place = (): void => {
    if (!live || !driver.project) {
      return
    }
    const project = driver.project
    const { width } = viewportOf(frame)
    const rtl = isRtl(frame)
    const bearing = driver.bearing?.() ?? 0
    const pitch = driver.pitch?.() ?? 0
    /* **Every measure first, then every write.** A marker's reach is its
       button's width, which asking for flushes layout, and asked between one
       marker's move and the next it laid the page out once per marker on
       every frame of a pan. Read together, it is laid out once, and what is
       read does not depend on where anything stands. */
    const everywhere = markers()
      .filter((marker) => typeof marker.lat === 'number' && typeof marker.lng === 'number')
      .map((marker) => {
        const where = { lat: marker.lat as number, lng: marker.lng as number }
        return {
          at: project(where),
          behind: driver.behind?.(where) === true,
          marker,
          reach: typeof marker.extent === 'function' ? marker.extent() : undefined,
        }
      })
    /* **A place on the far side of the globe is out of sight**: in no
       cluster and hidden where it stands, and still placed and walked, so a
       reader reaching it turns the globe to show it. */
    for (const one of everywhere) {
      if (one.marker.behind !== one.behind) {
        one.marker.behind = one.behind
      }
    }
    const hidden = everywhere.filter((one) => one.behind)
    for (const { marker } of hidden) {
      if (marker.gatheredBy !== undefined) {
        marker.gatheredBy = undefined
      }
      if ((marker.gathered?.length ?? 0) > 0) {
        marker.gathered = []
      }
    }
    const standing = everywhere.filter((one) => !one.behind)
    /* By marker, so asking after one is a lookup and not a walk of them all:
       asked once per marker per frame, it was quadratic in the markers. */
    const stood = new Map(standing.map((one) => [one.marker, one]))
    /* **Gathered where they would draw over each other**, on a frame that
       asks for it: each marker, in the order they are written, takes every
       later one standing near enough to its point, and is drawn at their
       middle as their count, named by their names. Asked again every time the
       view moves, so a cluster comes apart as the map zooms in to where its
       places have room, and the first of each keeps the walk's order. */
    const gathering = (frame as Frame).cluster === true
    /* A marker with no place is in no cluster. */
    for (const marker of markers()) {
      if (!stood.has(marker) && marker.gatheredBy !== undefined) {
        marker.gatheredBy = undefined
      }
    }
    const reach = options.clusterDistance ?? 40
    if (fanned) {
      const scale = scaleOf(fanned.place)
      const members = fanned.members
      /* **A zoom by its level where the renderer says it.** Ten meters on a
         tilted map shorten as the spot moves toward the horizon, so a pan
         read as a zoom and closed the fan. */
      const zoomed =
        fanned.zoom !== undefined && driver.zoom
          ? Math.abs(driver.zoom() - fanned.zoom) > 0.01
          : Math.abs(scale - fanned.scale) > fanned.scale * 0.02
      if (zoomed || !members.every((member) => stood.has(member))) {
        fanned = undefined
      }
    }
    const fan = new Set(fanned?.members)
    const taken = new Set<Marker>(fan)
    clusters = new Map()
    const placing: { at: { x: number; y: number }; marker: Marker; reach: number | undefined }[] =
      []
    /* **Fanned places stand round their spot**, each a leg's length out and
       the leg drawn back to it, visible and walked like any other marker. */
    if (fanned) {
      const center = project(fanned.place)
      const offsets = fanOut(fanned.members.length, reach)
      fanned.members.forEach((member, at) => {
        const offset = offsets[at] as { x: number; y: number }
        if (member.gatheredBy !== undefined) {
          member.gatheredBy = undefined
        }
        if ((member.gathered?.length ?? 0) > 0) {
          member.gathered = []
        }
        if (member.fanned !== true) {
          member.fanned = true
        }
        placeOn(member, {
          '--_map-marker-leg': `${Math.hypot(offset.x, offset.y)}px`,
          '--_map-marker-leg-angle': `${Math.atan2(-offset.y, -offset.x)}rad`,
        })
        placing.push({
          at: { x: center.x + offset.x, y: center.y + offset.y },
          marker: member,
          reach: stood.get(member)?.reach,
        })
      })
    }
    for (const marker of markers()) {
      if (!fan.has(marker) && marker.fanned === true) {
        marker.fanned = false
        placeOn(marker, { '--_map-marker-leg': undefined, '--_map-marker-leg-angle': undefined })
      }
    }
    for (const one of standing) {
      if (taken.has(one.marker)) {
        continue
      }
      const group = gathering
        ? standing.filter(
            (other) =>
              !taken.has(other.marker) &&
              Math.hypot(other.at.x - one.at.x, other.at.y - one.at.y) <= reach,
          )
        : [one]
      for (const member of group) {
        taken.add(member.marker)
      }
      const [lead, ...rest] = group.map((member) => member.marker) as [Marker, ...Marker[]]
      const names = rest.length > 0 ? [lead, ...rest].map((one) => one.label || one.name || '') : []
      if (!sameNames(lead.gathered, names)) {
        lead.gathered = names
      }
      if (lead.gatheredBy !== undefined) {
        lead.gatheredBy = undefined
      }
      for (const member of rest) {
        if (member.gatheredBy !== lead) {
          member.gatheredBy = lead
        }
        if ((member.gathered?.length ?? 0) > 0) {
          member.gathered = []
        }
      }
      if (rest.length > 0) {
        clusters.set(lead, [lead, ...rest])
      }
      placing.push({
        at: {
          x: group.reduce((sum, member) => sum + member.at.x, 0) / group.length,
          y: group.reduce((sum, member) => sum + member.at.y, 0) / group.length,
        },
        marker: lead,
        reach: one.reach,
      })
    }
    placing.push(...hidden.map(({ at, marker, reach }) => ({ at, marker, reach })))
    for (const { at, marker, reach } of placing) {
      placeOn(marker, { '--_map-marker-x': `${at.x}px`, '--_map-marker-y': `${at.y}px` })
      /* **The name goes where there is room for it.** It sits after the
         point in reading order, and a place near that edge of the view had
         its name cut off by it: shown on focus, which is exactly when a reader
         walking the markers needs to read it. Turned to the other side only
         where the name does not fit and the other side has more room, so a
         marker in the open keeps its place in the reading order. */
      if (reach !== undefined) {
        const ahead = rtl ? at.x : width - at.x
        const behind = rtl ? width - at.x : at.x
        marker.side = reach <= ahead || ahead >= behind ? 'end' : 'start'
      }
    }
    /* **A position is placed as a marker is, and its ring is measured on the
       map.** The accuracy is meters on the ground, and how many pixels that is
       depends on the zoom and, in Web Mercator, the latitude: so the ring is
       the distance between the position and a point that many meters from
       it, projected by the renderer, which is right at every zoom and on every
       renderer without knowing which projection it uses. That point is
       **across the view, not north**: a tilted map shortens what runs away
       from the eye and not what runs across it, and the ring is laid on the
       ground by the tilt below, so measured north it was shortened twice.
       **Its heading is measured on the screen**: the renderer projects a
       point a few meters ahead of it, and the arrow is turned along the line
       to that point. A heading less the bearing is right on a flat map, and
       wrong on a tilted one, which is drawn in perspective: the roads lean
       toward the horizon, a north-south street at the side of the view
       leaning in, and an arrow turned by the bearing alone stood upright
       beside it with its point off the road. **And it lies on the ground**
       where the map is tilted, the tilt written beside it: a mark standing
       flat on the screen over a map lying back read as a sticker on the
       glass. The tilt shortens the arrow's run toward the horizon, so it is
       turned in the ground's plane by the angle that lands on the measured
       line once it is tilted. */
    const across = ((bearing + 90) * Math.PI) / 180
    const tilted = Math.max(Math.cos((pitch * Math.PI) / 180), 0.05)
    const headingOf = (
      position: { heading?: number | undefined; lat: number; lng: number },
      at: { x: number; y: number },
    ): number => {
      const heading = position.heading ?? 0
      const toward = (heading * Math.PI) / 180
      const ahead = project({
        lat: position.lat + (AHEAD * Math.cos(toward)) / METERS_PER_DEGREE,
        lng:
          position.lng +
          (AHEAD * Math.sin(toward)) /
            (METERS_PER_DEGREE * Math.cos((position.lat * Math.PI) / 180)),
      })
      const [dx, dy] = [ahead.x - at.x, ahead.y - at.y]
      if (Math.hypot(dx, dy) < 1e-6) {
        return heading - bearing
      }
      return Math.round(((Math.atan2(dx, -dy / tilted) * 180) / Math.PI) * 100) / 100
    }
    for (const position of positions()) {
      if (typeof position.lat !== 'number' || typeof position.lng !== 'number') {
        continue
      }
      /* Unplaced behind a globe, which hides it: a position is watched
         rather than walked, so nothing needs to reach it there. */
      if (driver.behind?.({ lat: position.lat, lng: position.lng })) {
        placeOn(position, UNPLACED_POSITION)
        continue
      }
      const at = project({ lat: position.lat, lng: position.lng })
      const meters = position.accuracy ?? 0
      const edge =
        meters > 0
          ? project({
              lat: position.lat + (meters * Math.cos(across)) / METERS_PER_DEGREE,
              lng:
                position.lng +
                (meters * Math.sin(across)) /
                  (METERS_PER_DEGREE * Math.cos((position.lat * Math.PI) / 180)),
            })
          : at
      placeOn(position, {
        '--_map-position-heading': `${headingOf({ heading: position.heading, lat: position.lat, lng: position.lng }, at)}deg`,
        '--_map-position-pitch': `${pitch}deg`,
        '--_map-position-radius': `${Math.hypot(edge.x - at.x, edge.y - at.y)}px`,
        '--_map-position-x': `${at.x}px`,
        '--_map-position-y': `${at.y}px`,
      })
    }
    /* **The points in view, stood where they are now**: which they are was
       asked of the renderer when it last went still, and a pan in between
       carries them rather than asking again every frame. */
    for (const [layer, found] of seen) {
      const walk = found.map(({ place, ...one }) => ({ ...one, ...project(place) }))
      if (!sameWalk(layer.walk, walk)) {
        layer.walk = walk
      }
    }
  }
  /* **And the walk asked again once a move stops**, not only when the
     renderer goes still: a route whose progress moves every frame keeps
     MapLibre from ever going idle, and the walk kept the points of the view
     before the pan, or none at all on a map that had never been still. */
  let looking: ReturnType<typeof setTimeout> | undefined
  const stopViewing = driver.onView?.(() => {
    place()
    clearTimeout(looking)
    looking = setTimeout(look, WALK_SETTLES)
  })
  /* **A page that takes its map off and never disconnects** leaves the walk's
     timer and the frame's own changes to reach a renderer that is gone, and
     MapLibre and Leaflet both throw when asked about a place then. */
  const stopRemoving = driver.onRemove?.(() => {
    live = false
    clearTimeout(looking)
  })
  /* **A snapshot drawn on the server is taken away once the renderer has
     drawn over it**, faded at the page's pace for a step, or at once for a
     reader who asked for less motion. Until then it is the map, which is the
     point of it: the page has one from its first paint. **Hidden rather than
     removed**, since the page's framework may own the element and remove it
     itself later, and an element already gone is an error there. */
  const away = (snapshot: HTMLElement): void => {
    snapshot.hidden = true
    snapshot.style.display = 'none'
  }
  const snapshots = [...frame.querySelectorAll<HTMLElement>(':scope > [data-helix-map-snapshot]')]
  /* **Waited on whether or not there is a snapshot**, since the frame is told
     too: `helix-map-ready` and `:state(ready)` are what a page shows a
     finished map on. */
  const stopFailing = driver.failed?.(() => {
    /* A picture of the map does not move with it, so a map with no tiles of
       its own is not left standing behind one. */
    snapshots.forEach(away)
    ;(frame as Frame).fail?.()
  })
  const stopWaiting = driver.ready?.(() => {
    /* **Placed again first**, so what stands on the map stands where the
       finished map puts it. A marker was last placed when the view last
       moved, which on a map with terrain was before the elevation came in:
       measured on a tilted valley, a marker jumped 70 pixels just after the
       map said it was finished, the first time anything placed it again. */
    place()
    ;(frame as Frame).drawn?.()
    const motion = motionOf(frame, 'step')
    for (const snapshot of snapshots) {
      if (!motion || typeof snapshot.animate !== 'function') {
        away(snapshot)
        continue
      }
      snapshot
        .animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: motion.duration,
          /* The theme's curve, sampled as CSS takes a curve. */
          easing: `linear(${Array.from({ length: 13 }, (_, step) => motion.easing(step / 12).toFixed(3)).join(', ')})`,
        })
        .finished.then(
          () => away(snapshot),
          () => away(snapshot),
        )
    }
  })
  /* **What is drawn follows what is written, once a task.** A part that
     moves, is renamed or is retoned says so with `helix-map-part-change`,
     and a marker or a position is placed again while a route or an area is
     redrawn: a walker's step is not a reason to settle every route's colors
     and hand the renderer every line again. Several in one task, a walker
     moving and its route's progress with it, are one of each. */
  let placing = false
  let drawing = false
  let queued = false
  const flush = (): void => {
    queued = false
    if (!live) {
      return
    }
    if (placing) {
      placing = false
      place()
    }
    if (drawing) {
      drawing = false
      drawn?.update()
    }
  }
  const soon = (what: { draw?: boolean; place?: boolean }): void => {
    placing ||= what.place === true
    drawing ||= what.draw === true
    if (!queued) {
      queued = true
      queueMicrotask(flush)
    }
  }
  /* **The renderer told only when the frame's answer changes**, and `free`,
     what it did before, at the start: a map left at `always` is a renderer
     the connector never touches, so a page that switched a gesture off on
     its own map keeps it off. */
  let gestured: 'cooperative' | 'free' | 'off' = 'free'
  const tellGestures = (): void => {
    const mode = (frame as Frame).gestureMode ?? 'free'
    if (mode !== gestured) {
      gestured = mode
      driver.gestures?.(mode)
    }
  }
  tellGestures()
  const handlePartChange = (event: Event): void => {
    const { kind } = (event as HelixMapPartChangeEvent).detail
    if (kind === 'gestures') {
      tellGestures()
      return
    }
    if (kind === 'menu') {
      drawPreviews()
      return
    }
    if (kind === 'layer') {
      syncType()
    }
    /* A cluster gathered or let go is the connector's own doing. */
    if (kind !== 'cluster') {
      soon(kind === 'layer' ? { draw: true } : { place: true })
    }
  }
  frame.addEventListener(
    'helix-map-part-change' satisfies keyof HTMLElementEventMap,
    handlePartChange,
  )
  /* **A route's color is its stylesheet's**, so what restyles one is watched
     on each route and area themselves, and not over the whole frame, where
     the renderer rebuilds its own controls: a class, an inline token, and the
     tone and stroke axes for a part whose tier does not hear them. `hidden`
     turns a layer off. */
  const styled = new MutationObserver(() => soon({ draw: true }))
  const watchLayers = (): void => {
    styled.disconnect()
    for (const layer of [...frame.children].filter(isLayer)) {
      styled.observe(layer, {
        attributeFilter: ['class', 'hidden', 'style', 'tone', 'stroke'],
        attributes: true,
      })
    }
  }
  watchLayers()
  /* A part added or taken away: the frame's own children, and not the
     renderer's inside the map. */
  const children = new MutationObserver(() => {
    watchLayers()
    soon({ draw: true, place: true })
  })
  children.observe(frame, { childList: true })
  /* **A theme that moves moves the routes**, whose colors are settled once
     and handed to a renderer that cannot read a token: a mode switched or a
     brand painted on anything above the frame draws them again. */
  const stopTheming = drawn
    ? watchTheme(frame, () => {
        if (live) {
          captionTheme = undefined
          drawn.update()
        }
      })
    : undefined
  place()

  /* **A marker the keyboard reaches is a marker in view.** The walk goes in
     the order the page wrote, which is not the order of the screen, so the
     next place is often off the edge; a reader arriving at a place they
     cannot see is a reader told where they are and shown somewhere else. */
  const reveal = (event: FocusEvent): void => {
    const marker = event.composedPath().find(isMarker)
    if (!marker || !driver.project || !driver.show) {
      return
    }
    if (typeof marker.lat !== 'number' || typeof marker.lng !== 'number') {
      return
    }
    const where = { lat: marker.lat, lng: marker.lng }
    const at = driver.project(where)
    const { height, width } = viewportOf(frame)
    /* Behind a globe is out of view wherever it projects to, and **under a
       panel is out of view too**: in view is the space the safe area leaves. */
    if (
      driver.behind?.(where) ||
      at.x < safe.left ||
      at.y < safe.top ||
      at.x > width - safe.right ||
      at.y > height - safe.bottom
    ) {
      showAt({ lat: marker.lat, lng: marker.lng }, motionOf(frame, 'travel'))
    }
  }
  frame.addEventListener('focusin', reveal)

  /* **A cluster pressed is opened by zooming in** to its places, unless the
     page connected to answer it itself. */
  const handleCluster = (event: Event): void => {
    /* A points layer's count, pressed from the keyboard: the renderer's own
       zoom to where it comes apart. */
    const layer = event.target as Layer
    const key = (event as HelixMapClusterEvent).detail.key
    if (isLayer(layer) && layer.layerKind === 'points' && key?.startsWith('c:')) {
      drawn?.expand?.(idOf(layer), Number(key.slice(2)))
      return
    }
    const members = clusters.get(event.target as Marker)
    if (!members || options.clusterZoom === false) {
      return
    }
    /* **Places no zoom draws apart fan out where they are**, as does every
       cluster on a renderer that cannot frame a stretch of the world. */
    const { bounds, middle } = reachOf(
      members.map((one) => ({ lat: one.lat as number, lng: one.lng as number })),
    )
    let spread = 0
    for (const one of members) {
      const across =
        ((((one.lng as number) - middle.lng + 540) % 360) - 180) *
        Math.cos((middle.lat * Math.PI) / 180)
      spread = Math.max(
        spread,
        Math.hypot((one.lat as number) - middle.lat, across) * METERS_PER_DEGREE,
      )
    }
    if (spread <= SAME_SPOT || !driver.fit) {
      fanned = { members, place: middle, scale: scaleOf(middle), zoom: driver.zoom?.() }
      place()
      return
    }
    driver.fit(bounds, fitPadding(96), motionOf(frame, 'journey'))
  }
  frame.addEventListener('helix-map-cluster' satisfies keyof HTMLElementEventMap, handleCluster)

  /* **A fan closes on Escape**, back to the cluster with the focus on it, and
     on a press anywhere on the map that is not one of its places. */
  const closeFan = (): Marker | undefined => {
    const lead = fanned?.members[0]
    fanned = undefined
    place()
    return lead
  }
  const handleFanKey = (event: KeyboardEvent): void => {
    if (fanned && event.key === 'Escape') {
      event.preventDefault()
      closeFan()?.focus()
    }
  }
  /* Where the press began, so the click a drag ends with is told apart from
     a press: a browser fires `click` after a drag that starts and ends on the
     map, and panning closed the fan the comment above says a pan does not. */
  let pressedAt: { x: number; y: number } | undefined
  const handleFanDown = (event: PointerEvent): void => {
    pressedAt = { x: event.clientX, y: event.clientY }
  }
  const handleFanPress = (event: MouseEvent): void => {
    const dragged =
      pressedAt !== undefined &&
      Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) > DRAGGED
    if (fanned && !dragged && !event.composedPath().some(isMarker)) {
      closeFan()
    }
  }
  frame.addEventListener('keydown', handleFanKey)
  frame.addEventListener('pointerdown', handleFanDown)
  frame.addEventListener('click', handleFanPress)
  function fitPlaces(
    options: { animate?: boolean | undefined; padding?: MapPadding | undefined } = {},
  ): void {
    lastFit = options
    if (!driver.fit) {
      return
    }
    /* The points as written: framing needs where a route goes, not its color. */
    const places: MapPlace[] = [
      ...[...markers(), ...positions()]
        .filter((one) => typeof one.lat === 'number' && typeof one.lng === 'number')
        .map((one) => ({ lat: one.lat as number, lng: one.lng as number })),
      ...[...frame.children]
        .filter(isLayer)
        .flatMap((layer) =>
          layer.layerKind === 'points' ? pointsOf(layer).points : (layer.points ?? []),
        ),
    ]
    if (places.length === 0) {
      return
    }
    const motion = options.animate === false ? null : motionOf(frame, 'journey')
    driver.fit(reachOf(places, LEAST_REACH).bounds, fitPadding(options.padding ?? 48), motion)
    /* An animated fit in flight, so a safe area that changes meanwhile waits
       for it to land and frames again. */
    if (motion && driver.moving?.()) {
      fitMoving = true
      const stop = driver.onMoveEnd?.(() => {
        fitMoving = false
      })
      if (!stop) {
        fitMoving = false
      }
    }
  }

  /* **The safe area, written to the camera without moving the map.** A
     camera with a padding of its own takes it as that padding; one without
     has it added to each fit and handed to each show. While the camera is
     moving, the change waits for it to stop, and a fit of the connector's own
     that was moving frames again once the padding is in. */
  const applySafe = (area: MapPaddingBox, refit = false): void => {
    if (!keepsSafe || !live) {
      return
    }
    const next = typeof options.safeArea === 'function' ? boxOf(options.safeArea(area)) : area
    const first = isNoPadding(safe) && !isNoPadding(next)
    if (driver.padding && !taken) {
      if (driver.moving?.()) {
        const wasFitting = fitMoving || refit
        stopWaitingMove?.()
        stopWaitingMove = driver.onMoveEnd?.(() => {
          stopWaitingMove = undefined
          applySafe(area, wasFitting)
        })
        if (stopWaitingMove) {
          return
        }
      }
      const now = driver.getPadding?.()
      if (padded && now && !samePadding(now, padded)) {
        taken = true
        reportRuntime({
          kind: 'padding-taken',
          message:
            "The page set this map's camera padding itself, so the connector has stopped padding it by its stage's safe area. Connect with `safeArea: false` to say so, or a function to adjust the area.",
          tag: frame.localName,
        })
      } else if (!samePadding(now ?? NO_PADDING, next) || padded === undefined) {
        original ??= now ?? NO_PADDING
        driver.padding(next)
        padded = next
      }
    }
    safe = next
    if ((first || refit) && lastFit && !readerMoved && !fitMoving) {
      fitPlaces(lastFit)
    }
  }
  const handleSafeArea = (event: Event): void => {
    applySafe((event as CustomEvent<MapPaddingBox>).detail)
  }
  frame.addEventListener('helix-stage-safe-area', handleSafeArea)
  /* A reader who moved the map keeps the view they chose: the first safe area
     arriving then pads the camera and frames nothing again. */
  const handleReaderMove = (): void => {
    readerMoved = true
  }
  const READER_MOVES = [
    'pointerdown',
    'wheel',
    'helix-map-pan',
    'helix-map-zoom',
    'helix-map-rotate',
    'helix-map-tilt',
  ] as const
  for (const type of READER_MOVES) {
    frame.addEventListener(type, handleReaderMove, { capture: true, passive: true })
  }
  const given = (frame as HTMLElement & { safeArea?: MapPaddingBox | null }).safeArea
  if (given) {
    applySafe(given)
  }

  starting = false

  return {
    disconnect(): void {
      live = false
      drawn?.stop()
      stopViewing?.()
      stopRemoving?.()
      clearTimeout(looking)
      stopWaiting?.()
      /* No longer drawn by anything, so no longer ready: a page that shows
         the map on `:state(ready)` hides it until the next connection draws
         it whole again. */
      ;(frame as Frame).drawn?.(false)
      ;(frame as Frame).fail?.(false)
      if (gestured !== 'free') {
        driver.gestures?.('free')
      }
      stopTheming?.()
      styled.disconnect()
      children.disconnect()
      frame.removeEventListener(
        'helix-map-part-change' satisfies keyof HTMLElementEventMap,
        handlePartChange,
      )
      frame.removeEventListener('focusin', reveal)
      frame.removeEventListener('helix-stage-safe-area', handleSafeArea)
      for (const type of READER_MOVES) {
        frame.removeEventListener(type, handleReaderMove, { capture: true })
      }
      stopWaitingMove?.()
      /* The camera as it was, unless the page has taken its padding over. */
      if (driver.padding && padded && !taken) {
        driver.padding(original ?? NO_PADDING)
      }
      frame.removeEventListener(
        'helix-map-cluster' satisfies keyof HTMLElementEventMap,
        handleCluster,
      )
      frame.removeEventListener('keydown', handleFanKey)
      frame.removeEventListener('pointerdown', handleFanDown)
      frame.removeEventListener('click', handleFanPress)
      for (const marker of markers()) {
        placeOn(marker, {
          '--_map-marker-leg': undefined,
          '--_map-marker-leg-angle': undefined,
          '--_map-marker-x': undefined,
          '--_map-marker-y': undefined,
        })
        if (marker.gatheredBy !== undefined) {
          marker.gatheredBy = undefined
        }
        if ((marker.gathered?.length ?? 0) > 0) {
          marker.gathered = []
        }
        if (marker.fanned === true) {
          marker.fanned = false
        }
        /* What the connector alone decided, put back with the rest: a marker
           left `behind` stayed faded and out of the pointer's way on a map
           that had stopped turning the globe. */
        if (marker.behind === true) {
          marker.behind = false
        }
        if (marker.side === 'start') {
          marker.side = 'end'
        }
      }
      for (const layer of seen.keys()) {
        layer.walk = []
      }
      for (const position of positions()) {
        placeOn(position, UNPLACED_POSITION)
      }
      frame.removeEventListener('helix-map-pan' satisfies keyof HTMLElementEventMap, handlePan)
      frame.removeEventListener('helix-map-zoom' satisfies keyof HTMLElementEventMap, handleZoom)
      frame.removeEventListener(
        'helix-map-rotate' satisfies keyof HTMLElementEventMap,
        handleRotate,
      )
      frame.removeEventListener('helix-map-tilt' satisfies keyof HTMLElementEventMap, handleTilt)
      stopBearing?.()
      stopView?.()
      stopWatchingPreviews?.()
      if (bare) {
        driver.labels?.(true)
      }
      restoreKeyboard?.()
      restoreZoom?.()
      if (focusable) {
        if (tabindex === null) {
          focusable.removeAttribute('tabindex')
        } else {
          focusable.setAttribute('tabindex', tabindex)
        }
      }
      stopFailing?.()
      listening?.stop()
      credit?.remove()
    },
    fit: fitPlaces,
  }
}
