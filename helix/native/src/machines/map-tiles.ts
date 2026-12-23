/**
 * The vector tiles a phone's still map draws its streets, water and land
 * from, where MapLibre Native is not in the app: the style's own TileJSON,
 * the tiles the view needs at its zoom, and each feature as a path through
 * MapLibre's camera, in the layers and colors the web's snapshot draws a
 * page's first paint in, with the names of its cities, towns, villages and
 * neighborhoods placed over them.
 *
 * **Each tile is drawn as it arrives**, as MapLibre draws one, and kept
 * for the moves after it. A tile that does not answer in time, or bytes
 * that are not a tile, leave that stretch the land's color.
 *
 * **A server that turns the default tiles away is left for the fallback the
 * style names**, as the MapLibre drivers leave it: one that gives no answer,
 * refuses, or fails. The move holds for every map until the app starts again.
 */
import {
  cssColor,
  legible,
  type MapView,
  mix,
  type PlaceName,
  type PlaceNameBox,
  type PlaceNameMeasure,
  type PlaceNameText,
  parseColor,
  placeNames,
  placeNameTexts,
  SNAPSHOT_LAYERS,
  type SnapshotLayer,
  type SnapshotTiles,
  snapshotDraws,
  snapshotPath,
  snapshotTiles,
  type TileLayer,
  tileAddress,
  type VectorTileLayers,
  vectorTile,
} from '@fusion.dev/helix-core/map'
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { mapTileFetch } from '../capabilities/map-tiles'

/** How long a TileJSON or a tile may take, in milliseconds, before it is given up. */
const PATIENCE = 8000

/** The most tiles one view asks for, past which it asks at the zoom above. */
const MOST_TILES = 24

/** The most tiles kept read, the oldest let go first. */
const KEPT = 96

/** The tiles' layer the place names are read from. */
const PLACES = 'place'

/** The tiles' layers the still picture reads. */
const READ = [...new Set([...SNAPSHOT_LAYERS.map((layer) => layer.source), PLACES])]

/** A TileJSON as far as the still picture reads one: the tiles' address and their deepest zoom. */
interface Source {
  readonly deepest: number
  readonly template: string
}

/** Asks for `url` within the patience, or `undefined` where nothing answers in time. */
const asked = async (url: string): Promise<Response | undefined> => {
  const fetch = mapTileFetch()
  if (fetch === undefined) {
    return undefined
  }
  const control = new AbortController()
  const timer = setTimeout(() => control.abort(), PATIENCE)
  try {
    return await fetch(url, { signal: control.signal })
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/** A status that sends the default tiles to their fallback: a refusal, or a server error. */
const turnedAway = (response: Response | undefined): boolean =>
  response === undefined ||
  response.status === 403 ||
  response.status === 429 ||
  response.status >= 500

/** Each TileJSON whose server turned a map away. */
const MOVED = new Set<string>()

const SOURCES = new Map<string, Promise<Source | undefined>>()

/** A TileJSON, asked once for every map that names it. */
const sourceOf = (url: string): Promise<Source | undefined> => {
  const had = SOURCES.get(url)
  if (had) {
    return had
  }
  const next = asked(url)
    .then((response) => (response?.ok ? response.json() : undefined))
    .then((json: { maxzoom?: unknown; tiles?: unknown } | undefined) => {
      const template = Array.isArray(json?.tiles) ? json.tiles[0] : undefined
      return typeof template === 'string'
        ? { deepest: typeof json?.maxzoom === 'number' ? json.maxzoom : 14, template }
        : undefined
    })
    .catch(() => undefined)
  /* A TileJSON that did not answer is asked again by the next map. */
  void next.then((source) => {
    if (source === undefined) {
      SOURCES.delete(url)
    }
  })
  SOURCES.set(url, next)
  return next
}

/** Each tile read, or `null` where it could not be, by its address, oldest first. */
const TILES = new Map<string, VectorTileLayers | null>()
const ASKING = new Set<string>()

/** Each still picture drawn, told when a tile arrives, whichever view asked for it. */
const WAITING = new Set<() => void>()

/** A tile, read once; a 404 is a tile with nothing in it, as the sea is. Tells `away` where its server turned it away. */
const tileOf = async (url: string, away: () => void): Promise<void> => {
  if (TILES.has(url) || ASKING.has(url)) {
    return
  }
  ASKING.add(url)
  const response = await asked(url)
  if (turnedAway(response)) {
    away()
  }
  const bytes = response?.ok
    ? await response.arrayBuffer().catch(() => undefined)
    : response?.status === 404
      ? new ArrayBuffer(0)
      : undefined
  ASKING.delete(url)
  if (bytes === undefined) {
    return
  }
  let read: VectorTileLayers | null = null
  try {
    read = vectorTile(new Uint8Array(bytes), READ)
  } catch {
    read = null
  }
  TILES.set(url, read)
  for (const told of WAITING) {
    told()
  }
  while (TILES.size > KEPT) {
    const oldest = TILES.keys().next().value
    if (oldest === undefined) {
      break
    }
    TILES.delete(oldest)
  }
}

/** What the still picture draws of the tiles: each snapshot layer's path, bottom to top. */
export interface StillBase {
  readonly layer: SnapshotLayer
  readonly path: string
}

/** The tiles read so far, by address. */
type Read = ReadonlyMap<string, VectorTileLayers | null>

/** One tile's features of a layer, as paths. */
const layerPaths = (
  read: TileLayer | undefined,
  layer: SnapshotLayer,
  at: [number, number],
  view: MapView,
  covered: SnapshotTiles,
): string[] =>
  (read?.features ?? []).flatMap((feature) => {
    if (!snapshotDraws(layer, feature)) {
      return []
    }
    const path = snapshotPath(
      covered,
      view,
      feature.lines,
      at,
      read?.extent ?? 4096,
      layer.kind === 'fill',
      layer.smallest ?? 0,
    )
    return path === '' ? [] : [path]
  })

/** One tile's features of the layers shown, each as a path added to its layer's. */
const tileDrawn = (
  tile: VectorTileLayers,
  at: [number, number],
  view: MapView,
  covered: SnapshotTiles,
  shown: readonly SnapshotLayer[],
  drawn: Map<string, string[]>,
): void => {
  for (const layer of shown) {
    drawn.get(layer.id)?.push(...layerPaths(tile[layer.source], layer, at, view, covered))
  }
}

/** Each snapshot layer the view's zoom shows, as one path through the view's camera. */
const baseOf = (
  view: MapView,
  covered: SnapshotTiles,
  source: Source,
  roads: boolean,
  tiles: Read,
): StillBase[] => {
  const shown = SNAPSHOT_LAYERS.filter(
    (layer) => view.zoom >= (layer.minzoom ?? 0) && (roads || !layer.id.startsWith('road-')),
  )
  const drawn = new Map<string, string[]>(shown.map((layer) => [layer.id, []]))
  for (const at of covered.wanted) {
    const tile = tiles.get(tileAddress(source.template, covered.depth, at))
    if (tile) {
      tileDrawn(tile, at, view, covered, shown, drawn)
    }
  }
  return shown.flatMap((layer) => {
    const path = drawn.get(layer.id)?.join('') ?? ''
    return path === '' ? [] : [{ layer, path }]
  })
}

/**
 * The TileJSON a style's tiles come from, asked once it is known, or the
 * fallback's where the first gives none, and `move`, which goes to the
 * fallback once a tile is turned away.
 */
const useSource = (
  url: string | undefined,
  fallback: string | undefined,
): { readonly move: () => void; readonly source: Source | undefined } => {
  const [source, setSource] = useState<Source | undefined>(undefined)
  const [moves, count] = useReducer((now: number) => now + 1, 0)
  const from = url !== undefined && fallback !== undefined && MOVED.has(url) ? fallback : url
  const move = useCallback(() => {
    if (url !== undefined && fallback !== undefined && !MOVED.has(url)) {
      MOVED.add(url)
      count()
    }
  }, [fallback, url])
  // biome-ignore lint/correctness/useExhaustiveDependencies: a move is read from `MOVED`, which `moves` says changed
  useEffect(() => {
    let live = true
    if (from !== undefined && mapTileFetch() !== undefined) {
      void sourceOf(from).then((found) => {
        if (!live) {
          return
        }
        if (found === undefined) {
          move()
        }
        setSource(found)
      })
    }
    return () => {
      live = false
    }
  }, [from, move, moves])
  return { move, source }
}

/** The token each layer of the tiles moves the land toward. */
const TOWARD: Readonly<Record<SnapshotLayer['toward'], string>> = {
  foreground: 'color-foreground',
  info: 'color-info',
  primary: 'color-primary',
  success: 'color-success',
}

/** The place names of the tiles read so far that fit the view, clear of `taken`, as wide as `measure` says. */
export type NamesOf = (
  taken: readonly PlaceNameBox[],
  measure?: PlaceNameMeasure,
) => readonly PlaceName[]

/** What the still picture is given of the tiles: their paths, each layer's color, and the place names. */
export interface StillGround {
  readonly base: readonly StillBase[]
  readonly colorOf: (layer: SnapshotLayer) => string
  /** A name's color: the land moved toward the ink by its amount, and further where it falls short of 4.5:1. */
  readonly inkOf: (amount: number) => string
  readonly namesOf: NamesOf
  /** The words those names could take, which a phone measures before they are placed. */
  readonly texts: readonly PlaceNameText[]
}

/** No names, before the tiles answer and under the satellite map type. */
const NO_NAMES = { namesOf: (): readonly PlaceName[] => [], texts: [] }

/**
 * The still picture's streets, water and land for a view, from the style's
 * own TileJSON, in the theme's colors: **nothing until the tiles answer**,
 * then each tile as it arrives. Roads and place names are left out under
 * the satellite map type, as it leaves them out of MapLibre's style. Names
 * are in `language` where the tiles carry it. **Only where `drawn`**: a
 * frame MapLibre Native draws asks for none.
 */
export const useStillGround = (
  asked: MapView | undefined,
  style: { readonly metadata?: unknown; readonly sources: Readonly<Record<string, unknown>> },
  mapType: string,
  ink: (token: string) => string,
  drawn: boolean,
  language = 'en',
): StillGround => {
  const view = drawn ? asked : undefined
  const url =
    view === undefined
      ? undefined
      : (style.sources.openmaptiles as { url?: string } | undefined)?.url
  const named = style.metadata as { 'helix:fallbacks'?: Record<string, string> } | undefined
  const { move, source } = useSource(url, named?.['helix:fallbacks']?.openmaptiles)
  const [tiles, arrive] = useReducer(
    (): Read => new Map(TILES),
    TILES,
    (now): Read => new Map(now),
  )
  const covered = useMemo(
    () =>
      view === undefined || source === undefined
        ? undefined
        : snapshotTiles(view, source.deepest, MOST_TILES),
    [view, source],
  )
  useEffect(() => {
    WAITING.add(arrive)
    return () => {
      WAITING.delete(arrive)
    }
  }, [])
  useEffect(() => {
    if (covered !== undefined && source !== undefined) {
      for (const at of covered.wanted) {
        void tileOf(tileAddress(source.template, covered.depth, at), move)
      }
    }
  }, [covered, move, source])
  const roads = mapType !== 'satellite'
  const base = useMemo(
    () =>
      view === undefined || covered === undefined || source === undefined
        ? []
        : baseOf(view, covered, source, roads, tiles),
    [view, covered, source, roads, tiles],
  )
  const names = useMemo(() => {
    if (view === undefined || covered === undefined || source === undefined || !roads) {
      return NO_NAMES
    }
    const found = covered.wanted.map(
      (at) => [at, tiles.get(tileAddress(source.template, covered.depth, at))?.[PLACES]] as const,
    )
    return {
      namesOf: ((taken, measure) =>
        placeNames(covered, view, found, language, taken, measure)) as NamesOf,
      texts: placeNameTexts(covered, view, found, language),
    }
  }, [view, covered, source, roads, tiles, language])
  const colorOf = useMemo(() => {
    const land = parseColor(ink('color-surface'))
    const fallback = ink('color-surface')
    return (layer: SnapshotLayer): string => {
      const toward = parseColor(ink(TOWARD[layer.toward]))
      return land === undefined || toward === undefined
        ? fallback
        : cssColor(mix(land, toward, layer.amount))
    }
  }, [ink])
  const inkOf = useMemo(() => {
    const land = parseColor(ink('color-surface'))
    const words = parseColor(ink('color-foreground'))
    const found = new Map<number, string>()
    return (amount: number): string => {
      const had = found.get(amount)
      if (had !== undefined) {
        return had
      }
      const color =
        land === undefined || words === undefined
          ? ink('color-foreground')
          : legible(land, words, land, 4.5, amount)
      found.set(amount, color)
      return color
    }
  }, [ink])
  return { base, colorOf, inkOf, ...names }
}
