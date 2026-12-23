'use client'

import type { HelixMap } from '@fusion.dev/helix'
import type { MapSnapshot } from '@fusion.dev/helix-map/snapshot'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MapCredit } from '@/components/map-credit/map-credit'
import { PLACES } from '@/content/maps/hero'
import { MAP_FAILED } from '@/content/maps/maps'
import { WALK } from '@/content/maps/routes'
import { WALK_VIEWS, walkLayoutFor } from '@/content/maps/walk'
import styles from './build-section.module.css'

/** How far along the route the live position stands, from 0 to 1. */
const COVERED = 0.42

/** Where that is on the map. */
const [LAT, LNG] = WALK.path[Math.round(WALK.path.length * COVERED)] ?? [0, 0]

/** How long the live map waits for its picture, in milliseconds. */
const PATIENCE = 3000

type Picture = Pick<MapSnapshot, 'credit' | 'picture'>

/** The map drawn on the server, or nothing where it could not be read in time. A 504 still carries the credit. */
const pictureOf = async (layout: string): Promise<Picture | undefined> => {
  try {
    const answer = await fetch(`/maps/snapshot/walk/${layout}`, {
      signal: AbortSignal.timeout(PATIENCE),
    })
    return answer.ok || answer.status === 504 ? ((await answer.json()) as Picture) : undefined
  } catch {
    return undefined
  }
}

/**
 * Places, a route, and a live position on Helix's Map.
 *
 * **Loaded when a reader nears it, and not before**: its picture and
 * MapLibre together, and the live map drawn once the picture is in the page,
 * since the connector finds a picture only as it connects. Both are drawn from
 * one camera, so nothing on the map moves as one fades into the other.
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
    const start = async (): Promise<void> => {
      const layout = walkLayoutFor(box.clientWidth)
      const shown = pictureOf(layout).then((picture) => {
        if (live) {
          flushSync(() => setSnapshot(picture))
        }
      })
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
