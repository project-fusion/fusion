'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import type { HelixActivateEvent, HelixMap, HelixMapRoute } from '@fusion.dev/helix'
import {
  colorsReady,
  connectMap,
  distancesAlong,
  fontReady,
  mapFontFrom,
  motionOf,
} from '@fusion.dev/helix-map'
import { followTheme, mapLibreDriver, mapLibreStyle } from '@fusion.dev/helix-map/maplibre'
import {
  type CreditPart,
  type SnapshotCamera,
  snapshotCamera,
} from '@fusion.dev/helix-map/snapshot'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { MapCredit } from '@/components/map-credit/map-credit'
import { ProductEyebrow } from '@/components/product-eyebrow/product-eyebrow'
import { ThemeTry } from '@/components/theme-try/theme-try'
import { HERO_VIEWS, type HeroLayout, PLACES, STANDS } from '@/content/maps/hero'
import { MAP_FAILED, MAPS, MAPS_HERO } from '@/content/maps/maps'
import { WALK } from '@/content/maps/routes'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer/use-coarse-pointer'
import { clearOf } from '@/utils/map-view/map-view'
import { loadMapLibre } from '@/utils/maplibre/maplibre'
import type { SentTheme } from '@/utils/scope-theme/scope-theme'
import { type Mode, useScopeTheme, YOURS } from '@/utils/scope-theme/use-scope-theme'
import styles from './maps.module.css'

/**
 * **Two places at one address**, off the walk: the hotel and the café inside
 * it, both 604 Brazos Street. OpenStreetMap draws the café a few meters into
 * the building, and an address search stands everything at an address on one
 * point, so they stand on the hotel's, which is the case no zoom draws apart:
 * their cluster fans them out when pressed.
 */
const SHARED = [
  { label: 'The Driskill', lat: 30.26811, lng: -97.74172 },
  { label: '1886 Café & Bakery', lat: 30.26811, lng: -97.74172 },
] as const

/** How long the whole walk takes, in milliseconds. */
const WALK_TIME = 60_000

/** How long the walker rests at the springs before walking again, in milliseconds. */
const REST = 4000

/** A stop's letter, in the order the arrow keys walk them: A for the first. */
const letter = (at: number): string => String.fromCharCode(65 + at)

/** The way from one place to the next, in degrees clockwise from north. */
const bearing = (from: { lat: number; lng: number }, to: { lat: number; lng: number }): number => {
  const [a, b] = [from.lat, to.lat].map((one) => (one * Math.PI) / 180) as [number, number]
  const across = ((to.lng - from.lng) * Math.PI) / 180
  const east = Math.sin(across) * Math.cos(b)
  const north = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(across)
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
}

/** The hero's layouts, in the order the page grows through them. */
const LAYOUTS = ['narrow', 'middle', 'wide'] as const satisfies readonly HeroLayout[]

/** Where a layout's picture begins and ends, for its streets to fade out before. */
const edgesOf = (layout: HeroLayout): React.CSSProperties => {
  const { reach, view } = HERO_VIEWS[layout]
  const part = (from: number): string => `${(from / view.width + 0.5) * 100}%`
  return {
    '--_maps-from': part(-reach.left),
    '--_maps-to': part(reach.right),
  } as React.CSSProperties
}

/**
 * The camera the map opens at: the picture's of the layout that is on, stood
 * where the page stands the picture. **Both read from the page's styles**
 * through `anchor`, so the layout and the place are written once, in
 * `maps.module.css`, for the picture and the map alike.
 */
const opening = (box: Element, anchor: Element): SnapshotCamera => {
  const room = box.getBoundingClientRect()
  const named = getComputedStyle(anchor).getPropertyValue('--_maps-layout').trim()
  return snapshotCamera(HERO_VIEWS[LAYOUTS.find((layout) => layout === named) ?? 'wide'].view, {
    anchor: anchor.getBoundingClientRect().left - room.left,
    height: room.height,
    width: room.width,
  })
}

/**
 * The top of the Maps page: the map as the whole width of the page, with what
 * it is over it and two controls that re-theme it and nothing else.
 *
 * **The controls theme a scope, not the map.** A brand is derived by the same
 * engine the theme builder runs and painted onto the element around the
 * frame, and a mode sets that element's `color-scheme`, so the frame's own
 * buttons and credit strip change with the map rather than staying in the
 * site's colors around a map in someone else's. The map hears it the way it
 * hears the site's own theme change: its ancestors' styles moved.
 */
export function MapsHero({
  credit = [],
  painted,
  pictures = {},
  sent,
}: {
  /**
   * The tiles' credit, read on the server, which the frame shows from the
   * first paint. Kept apart from `pictures`, since a tile that ran out of
   * time costs the pictures and not the credit.
   */
  credit?: readonly CreditPart[]
  /** The sent theme as the server derived it, so it is in the first paint. */
  painted?: Record<string, string>
  /**
   * The map drawn on the server for each layout, as markup, shown until
   * MapLibre has drawn. Each stands alone: a tile that ran out of time costs
   * its own layout's picture.
   */
  pictures?: Partial<Record<HeroLayout, string | undefined>>
  /** A theme the builder sent, which the page opens in. */
  sent?: SentTheme
}) {
  const [intro] = MAPS.blocks
  const scope = useRef<HTMLDivElement>(null)
  const frame = useRef<HelixMap>(null)
  const container = useRef<HTMLDivElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLFieldSetElement>(null)
  /* **The contrast the labels are held to**: a sent theme's own target while
     it is the one chosen, and the compiler's default otherwise. A ref rather
     than state, because the map reads it when it restyles and a render would
     only rebuild a map that restyles itself. */
  const labels = useRef<number | undefined>(sent?.settings.contrastTarget)
  const [brand, setBrand] = useState<string | null>(sent ? YOURS : null)
  const [mode, setMode] = useState<Mode>(sent?.settings.scheme ?? 'site')
  labels.current = brand === YOURS && sent ? sent.settings.contrastTarget : undefined
  useScopeTheme(scope, { brand, mode, sent })
  /* Whether the walker is walking, which the pause control decides; read by
     the map's own loop through a ref, so pausing does not remake the map. */
  const [walking, setWalking] = useState(true)
  const walkingRef = useRef(walking)
  walkingRef.current = walking
  /* Whether it moves at all, which a reader who asked for less motion
     decides, and which says whether there is a walk to pause. */
  const [still, setStill] = useState(false)
  /* Said in the map's footer where MapLibre or its style could not load. */
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setStill(matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])
  /* **On a touch screen one finger scrolls the page.** The map is 483px of a
     844px phone, and resting at `always` it took every swipe that started on
     it: measured at 390, a swipe over it panned the map and the page stayed at
     0. Two fingers move the map, and the frame says so when one finger passes
     to the page. A mouse keeps the map's own resting gestures. */
  const touch = useCoarsePointer()

  /* The map, loaded after the page, and restyled when its colors move. */
  useEffect(() => {
    const host = frame.current
    const box = container.current
    const stand = anchor.current
    if (!host || !box || !stand) {
      return
    }
    let live = true
    let teardown = (): void => undefined
    let stopSeeing = (): void => undefined
    ;(async () => {
      const maplibregl = await loadMapLibre()
      await customElements.whenDefined('helix-map')
      if (!live) {
        return
      }
      const language = document.documentElement.lang || 'en'
      /* The tokens can be a frame or two behind the page, so the map waits for
         them, and a page that never has them is told so by name. */
      const colors = await colorsReady(host)
      /* The theme's typeface, loaded before the map draws a label in it. */
      await fontReady(mapFontFrom(host))
      if (!live) {
        return
      }
      /* The labels held to the contrast chosen at the moment the map is
         styled, which a sent theme sets and a brand of the page's own clears. */
      const styled = (from: typeof colors) =>
        mapLibreStyle(from, {
          contrast: labels.current,
          font: mapFontFrom(host),
          language,
        }) as never
      /* **Tilted, so the city stands up**: the buildings are raised to their
         heights, and a reader turns and tilts the map from its controls. */
      const map = new maplibregl.Map({
        attributionControl: false,
        container: box,
        style: styled(colors),
      })
      /* **At the picture's camera, and kept at it while the picture shows.**
         A resize scales the picture and not the map, so the map is put back
         under it, until it has drawn or a reader has moved it. */
      const open = (): void => {
        map.jumpTo(opening(box, stand))
      }
      open()
      map.on('resize', open)
      const settled = (): void => {
        map.off('resize', open)
      }
      host.addEventListener('helix-map-ready', settled, { once: true })
      map.on('movestart', (event) => {
        if ('originalEvent' in event && event.originalEvent) {
          settled()
        }
      })
      const connection = connectMap(host, mapLibreDriver(map))
      /* **A walker along the route, on a loop, that a reader can stop.**
         Anything that moves by itself for more than five seconds beside the
         rest of a page needs a way to pause it, and this has one in the
         panel; it also rests while the map is off the screen or the tab is
         hidden, and stands at the start for a reader who asked for less
         motion. **It speaks on its first lap only**: which place it is
         walking to as it sets off for each, and that it has arrived, then
         once that it is going round again, and nothing after, since a loop
         that announced every leg forever would be a page that never stopped
         talking. The route behind it is drawn quieter than the route ahead. */
      const walker = host.querySelector('helix-map-position')
      const route = host.querySelector<HelixMapRoute>('helix-map-route:not([stroke])')
      /* The walk's stops, in the order they are walked, the places off it after them. */
      const walked = [...host.querySelectorAll('helix-map-marker')].slice(0, PLACES.length)
      const [setOff, arrive] = [
        ...host.querySelectorAll<HelixMapRoute>('helix-map-route[stroke="dotted"]'),
      ]
      let ticking = 0
      let onScreen = true
      const seen = new IntersectionObserver(([entry]) => {
        onScreen = entry?.isIntersecting ?? true
      })
      if (scope.current) {
        seen.observe(scope.current)
      }
      stopSeeing = () => seen.disconnect()
      if (walker) {
        /* Along the streets rather than across them: the path is the foot
           router's, and the walker keeps a steady pace by distance along it,
           turning with each street, so a long leg takes longer than a short
           one the way a walk does. */
        /* **The whole walk, from the first place's door to the last's**: the
           router's path in the middle, and the two dotted legs at its ends,
           from a place to where its path begins and from where it ends. */
        const first = PLACES[0] as (typeof PLACES)[number]
        const final = PLACES.at(-1) as (typeof PLACES)[number]
        const path: (readonly [number, number])[] = [
          [first.lat, first.lng],
          ...WALK.path,
          [final.lat, final.lng],
        ]
        /* The places along it: the first and the last where the markers are,
           the rest one on, the first place now leading the path. */
        const stops = [0, ...WALK.stops.slice(1, -1).map((stop) => stop + 1), path.length - 1]
        /* Measured as the connector cuts a route, so the part behind is
           quieter from exactly where the walker stands. */
        const along = distancesAlong(path.map(([lat, lng]) => ({ lat, lng })))
        const total = along.at(-1) ?? 0
        /** Stands the walker so far along the path, facing its way, the route behind it quieter. */
        const standAt = (covered: number): number => {
          /* The leg it is on: the last one once it has arrived, where no point
             lies further along, rather than the first, from which it was
             carried on past the springs and off the map for the whole rest. */
          const ahead = along.findIndex((distance) => distance > covered)
          const at = ahead === -1 ? path.length - 2 : Math.max(ahead - 1, 0)
          const [from, to] = [path[at], path[at + 1] ?? path[at]] as [
            readonly [number, number],
            readonly [number, number],
          ]
          const span = (along[at + 1] ?? covered) - (along[at] ?? 0)
          const part = span > 0 ? (covered - (along[at] ?? 0)) / span : 1
          walker.lat = from[0] + (to[0] - from[0]) * part
          walker.lng = from[1] + (to[1] - from[1]) * part
          if (span > 0) {
            walker.heading = bearing({ lat: from[0], lng: from[1] }, { lat: to[0], lng: to[1] })
          }
          /* **Everything behind the walker is quieter**, each line by how
             much of it is behind: the dotted first steps, the routed walk, and
             the dotted last steps, which are three lines and one journey. */
          const [routeStart, routeEnd] = [along[1] ?? 0, along[path.length - 2] ?? total]
          const behind = (from: number, to: number): number =>
            Math.min(Math.max((covered - from) / Math.max(to - from, 1e-9), 0), 1)
          if (setOff) {
            setOff.progress = behind(0, routeStart)
          }
          if (route) {
            route.progress = behind(routeStart, routeEnd)
          }
          if (arrive) {
            arrive.progress = behind(routeEnd, total)
          }
          /* **The stops behind the walker are passed**, muted as the route
             behind it is, and said so to a reader walking them; not the end,
             whose pin only changes when it is reached, and which the walker
             says it has. A new lap passes none. */
          walked.forEach((marker, index) => {
            const stop = stops[index]
            marker.passed =
              index < walked.length - 1 && stop !== undefined && covered > (along[stop] ?? 0)
          })
          return at
        }
        const walkingTo = (at: number): string =>
          `Walking to ${PLACES[stops.findIndex((stop) => stop > at)]?.label ?? ''}`
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
          /* **Still, and partway**, for a reader who asked for less motion:
             everything a live position shows, its heading and the route behind
             it, without it moving, and not standing on the first place, whose
             letter it would hide for good. */
          walker.description = walkingTo(standAt(total * STANDS))
        } else {
          let elapsed = 0
          let last = performance.now()
          let lap = 0
          const step = (): void => {
            const now = performance.now()
            if (walkingRef.current && onScreen && document.visibilityState === 'visible') {
              elapsed += now - last
            }
            last = now
            if (elapsed >= WALK_TIME + REST) {
              elapsed = 0
              lap += 1
              if (lap === 1) {
                walker.description = 'Starting the walk again'
              }
              walker.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: 480,
                easing: 'ease-out',
              })
            }
            const covered = Math.min(elapsed / WALK_TIME, 1) * total
            const at = standAt(covered)
            if (lap === 0) {
              walker.description =
                covered >= total ? `Arrived at ${PLACES.at(-1)?.label ?? ''}` : walkingTo(at)
            }
            ticking = window.setTimeout(step, 150)
          }
          step()
        }
      }
      /* Pressing a place is the page's to answer, and this one goes there, at
         the theme's own pace for a travel: its slow duration and emphasized
         curve, and a jump where the reader asked for less motion or the
         theme's durations are zero. */
      const visit = (event: HelixActivateEvent): void => {
        const place = [...PLACES, ...SHARED].find((one) => one.label === event.detail.value)
        if (place) {
          const motion = motionOf(host, 'travel')
          /* A place fanned from its address is centered at the zoom it is
             at, which keeps the fan open: a new zoom would fold it. */
          const shared = SHARED.some((one) => one.label === place.label)
          map.easeTo({
            center: [place.lng, place.lat],
            padding: clearOf(box, panel.current, bar.current),
            ...(shared ? {} : { zoom: 15 }),
            ...(motion ? { duration: motion.duration, easing: motion.easing } : { duration: 0 }),
          })
        }
      }
      host.addEventListener('helix-activate', visit)
      /* **Restyled where its theme moves**: a brand or a mode painted on the
         scope, the site's own mode, or the reader's preference, and held to
         whichever contrast the labels are held to at that moment. */
      const theme = followTheme(map, host, styled)
      teardown = () => {
        clearTimeout(ticking)
        stopSeeing()
        theme.stop()
        host.removeEventListener('helix-activate', visit)
        host.removeEventListener('helix-map-ready', settled)
        connection.disconnect()
        map.remove()
      }
    })().catch(() => {
      if (live) {
        setFailed(true)
      }
    })
    return () => {
      live = false
      teardown()
    }
  }, [])

  return (
    <div
      className={styles.mapsHero}
      data-color-mode={
        painted && sent && sent.settings.scheme !== 'site' ? sent.settings.scheme : undefined
      }
      data-helix-theme={painted && sent ? '' : undefined}
      ref={scope}
      style={
        painted && sent
          ? ({
              ...painted,
              ...(sent.settings.scheme === 'site' ? {} : { colorScheme: sent.settings.scheme }),
            } as React.CSSProperties)
          : undefined
      }
    >
      {/* **The pitch, set on the map rather than in a box over it**: the
          site's hero type on a wash of the page's own ground that runs in
          from the start edge, which keeps it legible over the streets where
          glass did not. First in the reading order, before the map it is
          about; the camera frames the places beside it. */}
      <div className={styles.mapsIntro} ref={panel}>
        {/* Maps is a product of its own, in beta (the owner, December 13,
            2026): its tiles at tiles.fusion.dev work today and are free. */}
        <ProductEyebrow mark="maps" name="Maps" state="Beta" />
        <h1 className={`${hero.tDisplay} ${styles.mapsTitle}`}>
          {MAPS_HERO.title} <span className={hero.tDisplayAccent}>{MAPS_HERO.accent}</span>
        </h1>
        <Lede>{intro?.body?.[0]}</Lede>
        <helix-flex class={`siteActions ${styles.mapsActions}`} data-density="lg" gap="sm" wrap>
          <Link data-button="solid" data-button-tone="primary" href="#get-started">
            Get Started
          </Link>
          <Link data-button="outlined" href="/design/theme?layout=map">
            Build Your Theme
          </Link>
        </helix-flex>
        <p className={hero.heroWorks}>Free during the beta.</p>
        {/* What the first swatch is, in words: a color alone does not say it is
            a whole theme, or where it came from, or that there is a way back. */}
        {sent ? (
          <helix-text scale="caption">
            Showing your theme from the theme builder.{' '}
            <a data-link="true" href={`/design/theme?${sent.query}`}>
              Back to the theme builder
            </a>
          </helix-text>
        ) : null}
      </div>
      {/* **Gathered as the map zooms out**, so the seven places are one
          count over the city rather than seven names drawn over each other,
          and come apart again as it zooms in. */}
      <helix-map
        class={styles.mapsHeroFrame}
        cluster
        controls="zoom compass tilt layers fullscreen"
        gestures={touch ? 'cooperative' : undefined}
        label="Map of Austin"
        ref={frame}
      >
        <div className={styles.mapsCanvas} ref={container} />
        {failed ? (
          <helix-text scale="caption" slot="footer">
            {MAP_FAILED}
          </helix-text>
        ) : null}
        {/* **The map from the first paint**, drawn on the server at the
            camera the map opens at in each layout, over the canvas until
            MapLibre has drawn its tiles, since it paints its land before
            them. Before the markers, which stand on it. Its credit is the
            tiles', the same for every view, in the frame's credit strip
            until MapLibre writes its own, and written whether or not the
            pictures were drawn. */}
        {LAYOUTS.map((layout) => {
          const picture = pictures[layout]
          return picture ? (
            <div
              className={`${styles.mapsSnapshot} ${styles.mapsPicture}`}
              // biome-ignore lint/security/noDangerouslySetInnerHtml: an SVG this site drew on its server from map tiles
              dangerouslySetInnerHTML={{ __html: picture }}
              data-helix-map-snapshot=""
              data-layout={layout}
              key={layout}
              style={edgesOf(layout)}
            />
          ) : null
        })}
        {/* Where the camera's center stands, which the map reads. */}
        <div aria-hidden="true" className={styles.mapsAnchor} ref={anchor} />
        <MapCredit credit={credit} />
        {/* **The page's ground run in over the map, inside its own box**, so
            it washes the map and not the credit under it, and the places
            drawn after it stand over it. */}
        <div aria-hidden="true" className={styles.mapsWash} />
        {/* The walk the arrow keys take, drawn: the renderer's own line under
            the street names, and named in the frame's list for a reader who
            cannot see it. */}
        <helix-map-position
          accuracy={25}
          description={`Walking to ${PLACES[1]?.label ?? ''}`}
          label="Walker"
          lat={PLACES[0]?.lat}
          lng={PLACES[0]?.lng}
        />
        <helix-map-route
          description="From UT Tower to Barton Springs Pool, past all seven places in order"
          group="walk"
          label="Walking route"
          points={WALK.path.map(([lat, lng]) => ({ lat, lng }))}
        />
        {/* **Dotted where it leaves the path**: a place set back from its
            road is where directions draw the last steps as dots, from where
            the route ends to the place itself, and the first steps the same.
            In the route's group, so the layers menu turns the walk on and off
            as one. */}
        <helix-map-route
          group="walk"
          label={`Walk from ${PLACES[0]?.label ?? ''} to the route`}
          points={[
            { lat: PLACES[0]?.lat ?? 0, lng: PLACES[0]?.lng ?? 0 },
            { lat: WALK.path[0]?.[0] ?? 0, lng: WALK.path[0]?.[1] ?? 0 },
          ]}
          stroke="dotted"
        />
        <helix-map-route
          group="walk"
          label={`Walk from the route to ${PLACES.at(-1)?.label ?? ''}`}
          points={[
            { lat: WALK.path.at(-1)?.[0] ?? 0, lng: WALK.path.at(-1)?.[1] ?? 0 },
            { lat: PLACES.at(-1)?.lat ?? 0, lng: PLACES.at(-1)?.lng ?? 0 },
          ]}
          stroke="dotted"
        />
        {/* **The city in 3D, and the ground from above**: the buildings are
            shown, and the aerial photographs are the Hybrid and Satellite
            map types in the layers menu. */}
        <helix-map-buildings />
        <helix-map-raster
          attribution="Imagery from USGS The National Map"
          ground
          label="Satellite imagery"
          max-zoom="16"
          opacity={1}
          src="https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"
        />
        {/* **Lettered in the order they are walked**, the letter seen and the
            place's name read: the stops rings in the walker's ink, and the
            end a red pin, the way directions draw where a journey ends. Red
            is the danger tone, chosen here for a destination as map apps
            choose it, and not a meaning the marker gives it. */}
        {PLACES.map((place, at) => {
          const last = at === PLACES.length - 1
          return (
            <helix-map-marker
              class={last ? undefined : styles.mapsStop}
              key={place.label}
              label={place.label}
              lat={place.lat}
              lng={place.lng}
              shape={last ? 'pin' : 'ring'}
              tone={last ? 'danger' : undefined}
            >
              <span slot="icon">{letter(at)}</span>
            </helix-map-marker>
          )
        })}
        {/* **Off the walk, and at one address**: after the walk in the
            keyboard's order, and bare points in the brand, since they are
            not stops on it. Gathered into one at every zoom, and fanned out
            round their door when that is pressed. */}
        {SHARED.map((place) => (
          <helix-map-marker key={place.label} label={place.label} lat={place.lat} lng={place.lng} />
        ))}
      </helix-map>
      {/* The controls that customize the map: brand, mode, and the walker, in
          one bar at the bottom of the map so they read as the map's own. The
          bar is inside the scope they restyle, so it changes with the map. */}
      <ThemeTry
        brand={brand}
        className={styles.mapsTry}
        label="Customize the map"
        mode={mode}
        onBrand={setBrand}
        onMode={setMode}
        ref={bar}
        sent={sent}
      >
        {/* **The same control as the mode beside it**, since it is the same
            kind of choice: a button of its own drew a second label style
            and a second height in a row that had one of each. */}
        {still ? null : (
          <helix-toggle-group
            label="Walker"
            layout="even"
            onChange={(event) => setWalking(event.currentTarget.value === 'walking')}
            value={walking ? 'walking' : 'paused'}
          >
            <helix-toggle value="walking">Walking</helix-toggle>
            <helix-toggle value="paused">Paused</helix-toggle>
          </helix-toggle-group>
        )}
      </ThemeTry>
    </div>
  )
}
