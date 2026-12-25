'use client'

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { HELD, whenPreviewsDrawn } from '@/components/helix-elements/previews-drawn'
import { whenIdle } from '@/components/helix-elements/when-idle'
import { savesData } from '@/utils/save-data/save-data'

interface Props {
  children: ReactNode
  /** What the empty space is dressed as, so it takes the room of what comes. */
  className?: string
  style?: CSSProperties
}

/**
 * Holds what is down the page until it is on the screen, or until the previews
 * before it are drawn and the page is idle, whichever is first.
 *
 * For a preview below the first: each one is a document with a Helix of its
 * own to run, and a component's page has up to seven. Started together, the
 * one a reader is looking at waited for them all. The rest still load without
 * being scrolled to, so the page prints whole and a search in it finds what
 * they say.
 *
 * **On the screen, with no margin**: a component's pictures start just below
 * a phone's first screen, and with a margin four of them loaded beside the
 * first preview. With data saving on nothing loads by itself, so they start a
 * screen ahead.
 *
 * The space is there from the start, in `className` and `style`, so nothing
 * moves as it fills.
 */
export function NearScreen({ children, className, style }: Props) {
  const space = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const here = space.current
    if (!here) {
      return
    }
    let live = true
    let stopLooking: (() => void) | undefined
    let callOff: (() => void) | undefined
    const show = () => setNear(true)
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          show()
        }
      },
      { rootMargin: savesData() ? '100% 0px' : '0px' },
    )
    watch.observe(here)
    /* A preview says that it waits to draw only once its element is defined. */
    void customElements.whenDefined('helix-sandbox-preview').then(() => {
      if (live && !savesData()) {
        stopLooking = whenPreviewsDrawn(() => {
          callOff = whenIdle(show)
        })
      }
    })
    return () => {
      live = false
      stopLooking?.()
      callOff?.()
      watch.disconnect()
    }
  }, [])

  return near ? (
    children
  ) : (
    <span aria-hidden="true" className={className} ref={space} style={style} {...{ [HELD]: '' }} />
  )
}
