import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { type CreditPart, creditMarkup, creditParts } from '../credit/credit.js'
import { FUSION_TILES } from '../style/tiles.js'
import { cameraOf, type MapView, type ScreenPoint } from './camera.js'

/** The token a snapshot layer's color is the land moved toward. */
export type SnapshotToward = 'foreground' | 'info' | 'primary' | 'success'

/**
 * One layer of a snapshot: which of the tiles' layers it draws, which of its
 * features, and in what. **The same as `mapLibreStyle`'s layer of the same
 * `id`**, its color the land moved toward a token by the same amount and its
 * width the same at every zoom, which the snapshot's spec holds it to, so the
 * picture a page paints first is the map the renderer then draws.
 */
export interface SnapshotLayer {
  /** Only features of these classes. */
  classes?: readonly string[]
  /** How far the land is moved toward `toward`, from 0 to 1. */
  amount: number
  /** The feature classes left out. */
  except?: readonly string[]
  id: string
  kind: 'fill' | 'line'
  /** The zoom it starts at, as the style's layer does. */
  minzoom?: number
  /** Whether a feature in a tunnel is left out, as the style leaves it. */
  overground?: boolean
  /**
   * The smallest a shape is drawn, as the area of the box around it on the
   * screen, in square pixels. A city's buildings are most of the weight of a
   * street map and the least of what a first paint needs, and the renderer
   * draws the small ones over it a moment later.
   */
  smallest?: number
  /** The tiles' layer it reads, in the OpenMapTiles schema. */
  source: string
  toward: SnapshotToward
  /** A line's width at two zooms, in pixels, widened between them as the style widens it. */
  width?: readonly [readonly [number, number], readonly [number, number]]
}

/**
 * What a snapshot draws, bottom to top: the ground, the water, the buildings
 * and the roads. The labels, the landmarks and the signs are left to the
 * renderer, which places them where they do not collide; a picture that drew
 * them would draw them where the renderer then would not.
 */
export const SNAPSHOT_LAYERS: readonly SnapshotLayer[] = [
  {
    amount: 0.096,
    classes: ['wood', 'grass', 'wetland'],
    id: 'landcover',
    kind: 'fill',
    source: 'landcover',
    toward: 'success',
  },
  {
    amount: 0.16,
    except: ['historic'],
    id: 'park',
    kind: 'fill',
    source: 'park',
    toward: 'success',
  },
  { amount: 0.3, id: 'water', kind: 'fill', overground: true, source: 'water', toward: 'info' },
  {
    amount: 0.3,
    id: 'waterway',
    kind: 'line',
    overground: true,
    source: 'waterway',
    toward: 'info',
    width: [
      [8, 0.5],
      [18, 6],
    ],
  },
  {
    amount: 0.07,
    id: 'building',
    kind: 'fill',
    minzoom: 13,
    smallest: 400,
    source: 'building',
    toward: 'foreground',
  },
  {
    amount: 0.1,
    classes: ['minor', 'service'],
    id: 'road-minor',
    kind: 'line',
    minzoom: 12,
    overground: true,
    source: 'transportation',
    toward: 'foreground',
    width: [
      [12, 0.5],
      [18, 10],
    ],
  },
  {
    amount: 0.16,
    classes: ['secondary', 'tertiary'],
    id: 'road-secondary',
    kind: 'line',
    minzoom: 10,
    overground: true,
    source: 'transportation',
    toward: 'foreground',
    width: [
      [10, 0.5],
      [18, 14],
    ],
  },
  {
    amount: 0.4,
    classes: ['primary', 'trunk'],
    id: 'road-major',
    kind: 'line',
    minzoom: 8,
    overground: true,
    source: 'transportation',
    toward: 'primary',
    width: [
      [8, 0.5],
      [18, 16],
    ],
  },
  {
    amount: 0.6,
    classes: ['motorway'],
    id: 'road-motorway',
    kind: 'line',
    minzoom: 5,
    overground: true,
    source: 'transportation',
    toward: 'primary',
    width: [
      [5, 0.5],
      [18, 18],
    ],
  },
]

/** The Helix token each color is read from, as `mapColorsFrom` reads them. */
const TOKENS: Record<SnapshotToward | 'surface', string> = {
  foreground: '--helix-color-foreground',
  info: '--helix-color-info',
  primary: '--helix-color-primary',
  success: '--helix-color-success',
  surface: '--helix-color-surface',
}

/**
 * A layer's color as CSS, from the page's own tokens, so a snapshot is drawn
 * in whichever theme the page is in and follows it when it changes, with no
 * second picture for dark. OKLab, as the style mixes.
 */
const colorOf = (layer: SnapshotLayer): string =>
  `color-mix(in oklab, var(${TOKENS.surface}), var(${TOKENS[layer.toward]}) ${+(layer.amount * 100).toFixed(2)}%)`

/** A width between two zooms as MapLibre interpolates it: exponentially, by 1.5 a zoom. */
export const widthAt = (
  [[z0, w0], [z1, w1]]: readonly [readonly [number, number], readonly [number, number]],
  zoom: number,
): number => {
  if (zoom <= z0) {
    return w0
  }
  if (zoom >= z1) {
    return w1
  }
  const t = (1.5 ** (zoom - z0) - 1) / (1.5 ** (z1 - z0) - 1)
  return w0 + t * (w1 - w0)
}

/** The width a line layer is drawn at, in pixels, as the markup writes it. */
const strokeOf = (layer: SnapshotLayer, zoom: number): number =>
  layer.width ? +widthAt(layer.width, zoom).toFixed(2) : 1

/** How near a point is kept to the line it was simplified onto, in pixels. */
const TOLERANCE = 0.8

/**
 * The shortest line drawn, in pixels from end to end: the service roads and
 * driveways a street map is thick with, which weigh as much as its streets
 * and read as texture a moment before the renderer draws them anyway.
 */
const SHORTEST = 12

/**
 * Douglas-Peucker on screen points: the fewest that stay within `TOLERANCE`
 * of the line. **A ring that closes on its start** measures from that one
 * point, since a line from a point to itself has no length to measure from,
 * and a closed shape measured that way lost every corner it had.
 */
const simplified = (points: ScreenPoint[]): ScreenPoint[] => {
  if (points.length < 3) {
    return points
  }
  const kept = new Uint8Array(points.length)
  kept[0] = 1
  kept[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length > 0) {
    const [from, to] = stack.pop() as [number, number]
    const [ax, ay] = points[from] as ScreenPoint
    const [bx, by] = points[to] as ScreenPoint
    const length = Math.hypot(bx - ax, by - ay)
    let farthest = -1
    let at = -1
    for (let index = from + 1; index < to; index++) {
      const [px, py] = points[index] as ScreenPoint
      const away =
        length === 0
          ? Math.hypot(px - ax, py - ay)
          : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length
      if (away > farthest) {
        farthest = away
        at = index
      }
    }
    if (farthest > TOLERANCE) {
      kept[at] = 1
      stack.push([from, at], [at, to])
    }
  }
  return points.filter((_, index) => kept[index] === 1)
}

/** What a snapshot is drawn from. */
export interface SnapshotOptions {
  /** The fetch the tiles are asked for with, where a server has its own, such as one that caches. */
  fetch?: typeof fetch | undefined
  /**
   * The smallest thing drawn, in pixels from corner to corner: a smaller patch
   * of ground, and a shorter line where its road is under a pixel wide, are
   * left out. Those are most of a picture's weight and the least of what is
   * seen. A wider road is drawn however short, since tiles cut a highway into
   * pieces and a missing one is a gap in it. 0 by default, which leaves out
   * nothing more.
   */
  least?: number | undefined
  /**
   * How far the page sees to each side of the view's center, in pixels, where
   * that is not half its `width`. What is past it is neither asked for nor
   * drawn. The picture keeps its size, so its camera stays where it was.
   */
  reach?: { left: number; right: number } | undefined
  /** How long each request may take, in milliseconds, before the snapshot is given up. 3000 by default. */
  timeout?: number | undefined
  /** A TileJSON URL for vector tiles in the OpenMapTiles schema: the one given to `mapLibreStyle`. `FUSION_TILES` by default. */
  tiles?: string | undefined
}

/** A map drawn on the server, and the credit its tiles ask for. */
export interface MapSnapshot {
  /**
   * The tiles' credit, read from their TileJSON's `attribution`, as runs of
   * words and links: for a framework that writes `picture` in an element of
   * its own, and the credit in a `<span slot="attribution">` with
   * `data-helix-map-credit`. Empty where the tiles name none. For the
   * default tiles it is their credit even where their TileJSON does not
   * answer in time.
   */
  credit: CreditPart[]
  /**
   * The picture, then the credit in the frame's `attribution` slot, as markup
   * to write in the frame after the element the renderer draws in. The credit
   * alone where the picture could not be drawn and the credit is known, and
   * an empty string where neither is known.
   */
  markup: string
  /** The picture alone, as markup. An empty string where it could not be drawn. */
  picture: string
}

/** What a snapshot that could not be drawn holds, made afresh so no caller shares it. */
const nothing = (): MapSnapshot => ({ credit: [], markup: '', picture: '' })

/**
 * The credit the default tiles' TileJSON names, as it writes it: OpenFreeMap's
 * words, read on October 11, 2026, which `tiles.fusion.dev` serves unchanged.
 * **Written here for a TileJSON that does not answer in time**, so a snapshot
 * of the default tiles carries the same credit whether or not its TileJSON
 * answered. A server that could not reach it within `timeout` rendered the map
 * with no credit, which the renderer in the browser wrote only once it read
 * the TileJSON itself.
 */
const DEFAULT_CREDIT =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'

/** The most tiles one snapshot asks for, past which it asks at the zoom above. */
const MOST_TILES = 40

/** How far a feature's box may lie outside the view and still be drawn, in pixels. */
const MARGIN = 16

/**
 * **A map drawn on the server, for the page's first paint**: an SVG of the
 * view a renderer is about to draw, from the same vector tiles and in the
 * same colors, so the map is there before the renderer has loaded. Put it in
 * the frame after the element the renderer draws in, since the renderer
 * paints its land before its tiles arrive; `connectMap` fades it out once
 * the renderer has drawn them. The frame's markers stand on it meanwhile.
 *
 * **Seen through the renderer's camera**, tilted and turned as the view
 * says, so the streets it draws lie under the streets the renderer draws.
 * It is drawn as a flat map, which is what a globe is at the zooms a page
 * opens a street map at: a view zoomed out past about 6 is a globe in the
 * renderer, and the picture would not match it.
 *
 * **Colored by the page's tokens**, each color written as the land moved
 * toward a token in OKLab, so it is drawn in whichever theme the page is in,
 * light or dark, and changes with it.
 *
 * **Credited from the first paint.** Most tile licenses require the credit
 * wherever the map is shown, and a frame showing the snapshot while the
 * renderer loads, or a page that never loads one, has no renderer's credit.
 * So the snapshot carries the credit the tiles' TileJSON names, and `markup`
 * writes it in the frame's `attribution` slot, marked as Helix's:
 * `connectMap` hides it once the renderer's credit is written, or at once
 * where the page slotted its own.
 *
 * **Drawn once for boxes of many sizes.** The page scales the picture to its
 * box's height, and `snapshotCamera` gives the renderer the camera that lines
 * up with it there. `reach` and `least` leave out what the page does not show.
 *
 * **The picture is whole or nothing.** `picture` is an empty string where
 * any tile the view needs cannot be read in time, or the view is not
 * numbers, which a page renders as nothing and the renderer then draws. A
 * snapshot with a tile missing looks finished and is not, and one that waited
 * on a slow server held the page: each request is given `timeout`
 * milliseconds. A tile the server says it does not have, a 404, is drawn
 * empty, as the sea is.
 *
 * **The credit outlives a missing tile.** It is read from the TileJSON before
 * any tile is asked for, so a tile that fails costs the picture and keeps
 * the credit, and `markup` is then the credit alone. A page that wrote
 * nothing for a failed picture showed the map with no credit until the
 * renderer read its own, and a page that never loads one, never. Cache only a
 * snapshot whose `picture` is not empty.
 *
 * **The default tiles' credit outlives their TileJSON.** Where the TileJSON
 * of `FUSION_TILES` does not answer in time, the snapshot carries the credit
 * it names: OpenFreeMap, OpenMapTiles, and OpenStreetMap. A snapshot of your
 * own tiles whose TileJSON does not answer carries no credit.
 */
export const mapSnapshot = async (
  asked: MapView,
  options: SnapshotOptions = {},
): Promise<MapSnapshot> => {
  /* **Numbers, and only numbers, reach the markup.** A page building the view
     from a request's query would otherwise write whatever it was sent into
     the SVG's attributes. */
  const view: MapView = {
    bearing: Number(asked.bearing ?? 0),
    center: { lat: Number(asked.center?.lat), lng: Number(asked.center?.lng) },
    height: Math.round(Number(asked.height)),
    pitch: Number(asked.pitch ?? 0),
    width: Math.round(Number(asked.width)),
    zoom: Number(asked.zoom),
  }
  if (
    ![view.bearing, view.center.lat, view.center.lng, view.pitch, view.zoom].every(
      Number.isFinite,
    ) ||
    !(view.width > 0 && view.height > 0)
  ) {
    return nothing()
  }
  const wait = options.timeout ?? 3000
  /* Raced against the clock as well as told to stop, so a fetch of the
     page's own that does not listen for the signal still gives up on time. */
  const get = (url: string): Promise<Response> => {
    const control = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    return Promise.race([
      (options.fetch ?? fetch)(url, { signal: control.signal }),
      new Promise<never>((_, refuse) => {
        timer = setTimeout(() => {
          control.abort()
          refuse(new Error(`${url} took longer than ${wait} ms`))
        }, wait)
      }),
    ]).finally(() => clearTimeout(timer))
  }
  const tileJson = options.tiles ?? FUSION_TILES
  const tiles = await get(tileJson)
    .then((response) => (response.ok ? response.json() : undefined))
    .catch(() => undefined)
  const template = (tiles as { tiles?: string[] } | undefined)?.tiles?.[0]
  if (!template) {
    if (tileJson !== FUSION_TILES) {
      return nothing()
    }
    const credit = creditParts([DEFAULT_CREDIT])
    return { credit, markup: creditMarkup(credit), picture: '' }
  }
  const attribution = (tiles as { attribution?: unknown }).attribution
  const credit = typeof attribution === 'string' ? creditParts([attribution]) : []
  const deepest = (tiles as { maxzoom?: number }).maxzoom ?? 14
  const camera = cameraOf(view)
  const middle = view.width / 2
  const from = Math.max(0, middle - (options.reach?.left ?? middle))
  const to = Math.min(view.width, middle + (options.reach?.right ?? middle))
  const corners: ScreenPoint[] = [
    [from, 0],
    [to, 0],
    [from, view.height],
    [to, view.height],
  ]
  const ground = corners.map((corner) => camera.toWorld(corner))
  /* **The zoom the tiles are asked at**: the view's, as deep as the tiles go,
     and shallower where a steep tilt reaches so far toward the horizon that
     the view would ask for more than `MOST_TILES`. */
  let depth = Math.max(0, Math.min(deepest, Math.floor(view.zoom)))
  const covering = (at: number): [number, number][] => {
    const span = camera.size / 2 ** at
    const xs = ground.map(([x]) => Math.floor(x / span))
    const ys = ground.map(([, y]) => Math.floor(y / span))
    const count = 2 ** at
    const wanted: [number, number][] = []
    /* **Where it is drawn, not where it is fetched.** A view across the
       antimeridian wants the tiles past the world's edge drawn there; the
       address is wrapped only when it is asked for. */
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
      for (let y = Math.max(0, Math.min(...ys)); y <= Math.min(count - 1, Math.max(...ys)); y++) {
        wanted.push([x, y])
      }
    }
    return wanted
  }
  let wanted = covering(depth)
  while (wanted.length > MOST_TILES && depth > 0) {
    depth -= 1
    wanted = covering(depth)
  }
  const span = camera.size / 2 ** depth
  const drawn = new Map<string, string[]>(SNAPSHOT_LAYERS.map((layer) => [layer.id, []]))
  const shown = SNAPSHOT_LAYERS.filter((layer) => view.zoom >= (layer.minzoom ?? 0))

  /** One feature as relative path commands, or nothing where it is off the view. */
  const pathOf = (
    rings: { x: number; y: number }[][],
    [tx, ty]: [number, number],
    extent: number,
    closed: boolean,
    smallest: number,
    least: number,
  ): string => {
    let path = ''
    for (const ring of rings) {
      const points: ScreenPoint[] = []
      for (const point of ring) {
        const on = camera.toScreen([(tx + point.x / extent) * span, (ty + point.y / extent) * span])
        if (on) {
          points.push(on)
        }
      }
      if (points.length < 2) {
        continue
      }
      const xs = points.map(([x]) => x)
      const ys = points.map(([, y]) => y)
      const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
      if (
        size < least ||
        Math.max(...xs) < from - MARGIN ||
        Math.min(...xs) > to + MARGIN ||
        Math.max(...ys) < -MARGIN ||
        Math.min(...ys) > view.height + MARGIN ||
        (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) < smallest ||
        (!closed && size < SHORTEST)
      ) {
        continue
      }
      /* Whole pixels, each from the last, which is most of what makes a
         street map small enough to send with the page. */
      let [lastX, lastY] = [0, 0]
      simplified(points).forEach(([x, y], index) => {
        const [px, py] = [Math.round(x), Math.round(y)]
        if (index === 0) {
          path += `M${px} ${py}`
        } else if (px !== lastX || py !== lastY) {
          path += `l${px - lastX} ${py - lastY}`
        }
        ;[lastX, lastY] = [px, py]
      })
      if (closed) {
        path += 'z'
      }
    }
    return path
  }

  let whole = true
  const count = 2 ** depth
  await Promise.all(
    wanted.map(async (at) => {
      const url = template
        .replace('{z}', String(depth))
        .replace('{x}', String(((at[0] % count) + count) % count))
        .replace('{y}', String(at[1]))
      const bytes = await get(url)
        .then((response) =>
          response.ok
            ? response.arrayBuffer()
            : response.status === 404
              ? new ArrayBuffer(0)
              : undefined,
        )
        .catch(() => undefined)
      if (!bytes) {
        whole = false
        return
      }
      /* A 200 that is not a tile, such as a rate limit's page, throws as it
         is read, and gives the snapshot up rather than the page. */
      try {
        drawTile(new VectorTile(new PbfReader(new Uint8Array(bytes))), at)
      } catch {
        whole = false
      }
    }),
  )

  function drawTile(tile: VectorTile, at: [number, number]): void {
    for (const layer of shown) {
      const source = tile.layers[layer.source]
      if (!source) {
        continue
      }
      const road = layer.kind === 'line' && strokeOf(layer, view.zoom) >= 1
      for (let index = 0; index < source.length; index++) {
        const feature = source.feature(index)
        const kind = String(feature.properties.class ?? '')
        if (
          feature.type !== (layer.kind === 'fill' ? 3 : 2) ||
          (layer.classes && !layer.classes.includes(kind)) ||
          layer.except?.includes(kind) ||
          (layer.overground && feature.properties.brunnel === 'tunnel')
        ) {
          continue
        }
        const path = pathOf(
          feature.loadGeometry(),
          at,
          source.extent,
          layer.kind === 'fill',
          layer.smallest ?? 0,
          road ? 0 : (options.least ?? 0),
        )
        if (path) {
          drawn.get(layer.id)?.push(path)
        }
      }
    }
  }

  if (!whole) {
    return { credit, markup: creditMarkup(credit), picture: '' }
  }
  const body = shown
    .map((layer) => {
      const paths = drawn.get(layer.id) ?? []
      if (paths.length === 0) {
        return ''
      }
      const color = colorOf(layer)
      return layer.kind === 'fill'
        ? /* **Nonzero, since tiles overlap.** A tile's polygons run past its
             edges and features overlap within one, and even-odd emptied every
             place two covered: a quarter of Austin's land cover drew as
             holes. A tile's holes wind the other way, and still cut out. */
          `<path style="fill:${color}" d="${paths.join('')}"/>`
        : `<path style="fill:none;stroke:${color};stroke-width:${strokeOf(layer, view.zoom)}px;stroke-linecap:round;stroke-linejoin:round" d="${paths.join('')}"/>`
    })
    .join('')
  /* **At its own size in any box**, which a smaller one crops. Helix's base
     styles, like most resets, hold an `svg` to its box's width, which drew a
     phone the whole view at half its scale, under a map that opened at one. */
  const picture =
    `<div aria-hidden="true" data-helix-map-snapshot style="inset:0;overflow:hidden;pointer-events:none;position:absolute">` +
    `<svg height="${view.height}" viewBox="0 0 ${view.width} ${view.height}" width="${view.width}" xmlns="http://www.w3.org/2000/svg" style="background:var(${TOKENS.surface});left:50%;max-width:none;position:absolute;top:50%;translate:-50% -50%">` +
    `${body}</svg></div>`
  return { credit, markup: picture + creditMarkup(credit), picture }
}
