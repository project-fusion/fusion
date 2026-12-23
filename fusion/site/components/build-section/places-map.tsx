'use client'

import type { HelixMap } from '@fusion.dev/helix'
import type { MapSnapshot } from '@fusion.dev/helix-map/snapshot'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MapCredit } from '@/components/map-credit/map-credit'
import { PLACES } from '@/content/maps/hero'
import { MAP_FAILED } from '@/content/maps/maps'
import { WALK } from '@/content/maps/routes'
import { WALK_VIEWS, type WalkLayout, walkLayoutFor } from '@/content/maps/walk'
import styles from './build-section.module.css'

/** How far along the route the live position stands, from 0 to 1. */
const COVERED = 0.42

/** Where that is on the map. */
const [LAT, LNG] = WALK.path[Math.round(WALK.path.length * COVERED)] ?? [0, 0]

/** How long the live map waits for its picture, in milliseconds. */
const PATIENCE = 3000

type Picture = Pick<MapSnapshot, 'credit' | 'picture'>

/** The map drawn on the server, or nothing where it could not be read in time. A 504 still carries the credit. */
const pictureOf = async (layout: WalkLayout): Promise<Picture | undefined> => {
  try {
    const answer = await fetch(`/maps/snapshot/walk/${layout}`, {
      priority: 'low',
      signal: AbortSignal.timeout(PATIENCE),
    })
    return answer.ok || answer.status === 504 ? ((await answer.json()) as Picture) : undefined
  } catch {
    return undefined
  }
}

/** Whether the reader has asked their browser to use less data. Only Chromium says. */
const savesData = (): boolean =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true

/**
 * Runs `task` once the page has loaded and has been painted, and answers with
 * what calls it off. A page in a tab nobody has opened is never painted, so it
 * waits there.
 */
const afterFirstPaint = (task: () => void): (() => void) => {
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = (): void => {
    /* A frame's callbacks run before it is painted, and a timer set in one runs after. */
    frame = requestAnimationFrame(() => {
      timer = setTimeout(task)
    })
  }
  if (document.readyState === 'complete') {
    wait()
  } else {
    window.addEventListener('load', wait, { once: true })
  }
  return () => {
    window.removeEventListener('load', wait)
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/**
 * Places, a route, and a live position on Helix's Map.
 *
 * **Its picture once the page has loaded, and MapLibre when a reader nears
 * it.** The picture is about 15 KB on a phone, in the page's own colors, and
 * the first reader after a deploy waits while it is drawn: asked for only as
 * they arrived, that wait was a gray box. A reader who saves data has it asked
 * for as they near the map, with the map. The live map is drawn once the
 * picture is in the page, since the connector finds a picture only as it
 * connects. Both are drawn from one camera, so nothing on the map moves as one
 * fades into the other.
 */
export function PlacesMap() {
  const frame = useRef<HelixMap>(null)
  const container = useRef<HTMLDivElement>(null)
  const [snapshot, setSnapshot] = useState<Picture>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const host = frame.current
    const box = container.current
    if (!host || !box) {
      return
    }
    let live = true
    let teardown = (): void => undefined
    /* The picture asked for last, and the camera it is drawn from. */
    let asked: { layout: WalkLayout; shown: Promise<boolean> } | undefined
    const ask = (layout: WalkLayout): Promise<boolean> => {
      const shown = pictureOf(layout).then((picture) => {
        if (live && picture && asked?.layout === layout) {
          flushSync(() => setSnapshot(picture))
        }
        return Boolean(picture?.picture)
      })
      asked = { layout, shown }
      return shown
    }
    const early = afterFirstPaint(() => {
      if (!(asked || savesData())) {
        ask(walkLayoutFor(box.clientWidth))
      }
    })
    const start = async (): Promise<void> => {
      const layout = walkLayoutFor(box.clientWidth)
      /* Asked here where it was not asked early, where the box has changed its
         layout since, and once more where the first answer had no picture. */
      const shown =
        asked?.layout === layout
          ? asked.shown.then((drawn) => drawn || (live && ask(layout)))
          : ask(layout)
      const [{ drawMap }] = await Promise.all([import('./live-map'), shown])
      const stop = await drawMap(host, box, WALK_VIEWS[layout], () => live)
      if (live) {
        teardown = stop
      } else {
        stop()
      }
    }
    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          near.disconnect()
          start().catch((error: unknown) => {
            console.error(error)
            if (live) {
              setFailed(true)
            }
          })
        }
      },
      { rootMargin: '400px' },
    )
    near.observe(box)
    return () => {
      live = false
      near.disconnect()
      early()
      teardown()
    }
  }, [])

  return (
    /* The box the visual check masks: the map's own host draws none. */
    <div data-site-near-map="">
      <helix-map class={styles.map} gestures="cooperative" label="Map of Austin" ref={frame}>
        <div className={styles.canvas} ref={container} />
        {failed ? (
          <helix-text scale="caption" slot="footer">
            {MAP_FAILED}
          </helix-text>
        ) : null}
        {snapshot?.picture ? (
          <div
            className={styles.picture}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: an SVG this site drew on its server from map tiles
            dangerouslySetInnerHTML={{ __html: snapshot.picture }}
            data-helix-map-snapshot=""
          />
        ) : null}
        <MapCredit credit={snapshot?.credit ?? []} />
        <helix-map-route
          description="Past all seven places in order"
          label="Walking route"
          points={WALK.path.map(([lat, lng]) => ({ lat, lng }))}
          progress={COVERED}
          tone="accent"
        />
        {PLACES.map((place) => (
          <helix-map-marker
            key={place.label}
            label={place.label}
            lat={place.lat}
            lng={place.lng}
            tone="accent"
          />
        ))}
        <helix-map-position
          accuracy={25}
          description="On the way to Rainey Street"
          label="Walker"
          lat={LAT}
          lng={LNG}
        />
      </helix-map>
    </div>
  )
}
