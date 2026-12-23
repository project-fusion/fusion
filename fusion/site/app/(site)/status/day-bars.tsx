'use client'

import { type KeyboardEvent, type ReactNode, useState } from 'react'
import styles from './page.module.css'
import type { dayState } from './status'

/** One day as the bars draw it: its state, and that state in words. */
export type DayBar = { day: string; label: string; state: ReturnType<typeof dayState> }

/**
 * One service's days as bars, and the line under them.
 *
 * **Every day says its state in words**: under the pointer, on a tap, or with
 * the focus on it, the line under the bars gives the day and its state in place
 * of the uptime. Each bar carries the same words as its name, for a screen
 * reader.
 *
 * **One stop for the Tab key and the arrow keys inside**, since ninety stops for
 * each service would put seven hundred between the top of the page and its end.
 */
export function DayBars({
  children,
  days,
  name,
}: {
  /** The uptime, shown while no day is chosen. */
  children: ReactNode
  days: readonly DayBar[]
  name: string
}) {
  const [stop, setStop] = useState(days.length - 1)
  const [shown, setShown] = useState<number | null>(null)

  const move = (event: KeyboardEvent<HTMLOListElement>) => {
    /* A phone hides all but the last 30, and a hidden bar takes no focus. */
    const bars = [...event.currentTarget.querySelectorAll('button')]
    const first = bars.findIndex((bar) => bar.offsetParent !== null)
    const last = bars.length - 1
    const at = bars.indexOf(document.activeElement as HTMLButtonElement)
    const to = {
      ArrowLeft: Math.max(first, at - 1),
      ArrowRight: Math.min(last, at + 1),
      End: last,
      Home: first,
    }[event.key]
    if (to === undefined) {
      return
    }
    event.preventDefault()
    setStop(to)
    bars[to]?.focus()
  }

  const chosen = shown === null ? undefined : days[shown]
  return (
    <>
      <ol
        aria-label={`${name}, by day`}
        className={styles.days}
        onKeyDown={move}
        onPointerLeave={() => setShown(null)}
      >
        {days.map((day, index) => (
          <li className={styles.slot} key={day.day}>
            <button
              aria-label={day.label}
              className={styles.day}
              data-day={day.state}
              onBlur={() => setShown(null)}
              onClick={() => setShown(index)}
              onFocus={() => {
                setStop(index)
                setShown(index)
              }}
              onPointerEnter={() => setShown(index)}
              tabIndex={index === stop ? 0 : -1}
              type="button"
            />
          </li>
        ))}
      </ol>
      <div className={styles.foot}>
        <helix-text emphasis="muted" scale="caption">
          <span className={styles.wide}>{days.length} days ago</span>
          <span className={styles.phone}>30 days ago</span>
        </helix-text>
        <helix-text class={styles.uptime} scale="caption">
          {chosen ? <span aria-hidden="true">{chosen.label}</span> : children}
        </helix-text>
        <helix-text emphasis="muted" scale="caption">
          Today
        </helix-text>
      </div>
    </>
  )
}
