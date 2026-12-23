'use client'

import type { HelixGraph } from '@fusion.dev/helix'
import type { RadialDriver, RadialSource } from '@fusion.dev/helix-graph/radial'
import { useEffect, useRef, useState } from 'react'
import { GRAPH_FAILED } from '@/content/graph/graph'
import type { GraphNode } from '@/content/landing/build-examples'
import styles from './build-section.module.css'

/**
 * What can move the drawing or its selection. **Not `click`**: a press redraws
 * the hub under it, and the browser sends no click for an element that is gone.
 */
const PRESSES = ['pointerup', 'keyup', 'helix-activate'] as const

/** What a chart says under itself once something in it is pressed. */
export interface Said {
  /** About a group, by its name, when the drawing moves in on it. */
  group?: (name: string) => string | undefined
  /** About a note, by its id, when it is selected. */
  note?: (id: string) => string | undefined
}

/**
 * One of the section's charts: Helix's Graph frame with the radial driver,
 * connected once it is nearly in view, and a line under it that says in words
 * what was pressed.
 */
export function RadialChart({
  center,
  hint,
  ink = false,
  label,
  nodes,
  said,
  sourceOf,
  sources,
}: {
  center: string
  /** The line under the chart before anything is pressed. */
  hint: string
  /** Whether every note is drawn in the ink, with the accent kept for the sources. */
  ink?: boolean
  label: string
  nodes: readonly GraphNode[]
  said: Said
  sourceOf?: (id: string) => string | undefined
  sources?: readonly RadialSource[]
}) {
  const frame = useRef<HelixGraph>(null)
  const box = useRef<HTMLDivElement>(null)
  const [words, setWords] = useState<string>()
  const [failed, setFailed] = useState(false)
  const given = useRef({ center, ink, nodes, said, sourceOf, sources })

  useEffect(() => {
    const host = frame.current
    const drawing = box.current
    if (!host || !drawing) {
      return
    }
    let live = true
    let stop = (): void => undefined
    const start = async (): Promise<void> => {
      const [{ connectGraph }, { radialDriver }] = await Promise.all([
        import('@fusion.dev/helix-graph'),
        import('@fusion.dev/helix-graph/radial'),
        customElements.whenDefined('helix-graph'),
      ])
      if (!live) {
        return
      }
      const { center, ink, nodes, said, sourceOf, sources } = given.current
      host.nodes = [...nodes]
      host.groupOrder = [center]
      const driver: RadialDriver = radialDriver(drawing, { center, namesUpTo: 0 })
      const connection = connectGraph(host, driver, ink ? { center: false, palette: 'ink' } : {})
      if (sources) {
        driver.sources(sources)
      }
      /* Read a frame after the press, once the driver has moved. */
      const read = (event: Event): void => {
        const hub = (event.target as Element | null)
          ?.closest?.('[data-hub]')
          ?.getAttribute('data-hub')
        requestAnimationFrame(() => {
          const note = host.active || undefined
          /* The middle does not open on a wide drawing, so a press picks it out. */
          const group = driver.focused() ?? (hub === center ? center : undefined)
          driver.highlight(driver.focused() === undefined ? group : undefined)
          driver.pickSource(note === undefined ? undefined : sourceOf?.(note))
          setWords(
            (note === undefined ? undefined : said.note?.(note)) ??
              (group === undefined ? undefined : said.group?.(group)),
          )
        })
      }
      for (const event of PRESSES) {
        host.addEventListener(event, read)
      }
      stop = () => {
        for (const event of PRESSES) {
          host.removeEventListener(event, read)
        }
        connection.disconnect()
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
    near.observe(drawing)
    return () => {
      live = false
      near.disconnect()
      stop()
    }
  }, [])

  return (
    <div className={styles.chart}>
      <helix-graph
        class={styles.chartFrame}
        gestures="cooperative"
        label={label}
        no-panel
        ref={frame}
      >
        <div className={styles.canvas} ref={box} />
      </helix-graph>
      <helix-text aria-live="polite" class={styles.said} emphasis="muted" scale="caption">
        {failed ? GRAPH_FAILED : (words ?? hint)}
      </helix-text>
    </div>
  )
}
