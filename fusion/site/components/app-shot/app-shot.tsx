import Image from 'next/image'
import type { Shot } from '@/content/hartley/hartley'
import styles from './app-shot.module.css'

/**
 * A picture of an app, in the site's light or dark, in a window's frame.
 *
 * **Both modes are in the page and one is shown**, the way the Graph page
 * swaps its posters: the site's mode is a class on the root that a reader can
 * change after load, so a `<picture>` keyed on the system's scheme would show
 * the wrong one to anyone who chose a mode on the site. The hidden one is
 * `display: none`, so a screen reader hears one description.
 *
 * **`next/image`, so a phone is sent a picture its width needs** from the
 * widths `sizes` names. Both are lazy, the hero's too: a lazy picture that is
 * not shown is never fetched, so a reader downloads one mode, and an eager
 * one would fetch both.
 *
 * **The frame is the media slot.** A short loop of the same scene replaces the
 * two pictures inside it later, keeping the frame and its shape, with a still
 * where motion is reduced.
 */
export function AppShot({
  chrome,
  className,
  folder,
  motion = 'rise',
  shot,
  sizes,
}: {
  /**
   * The window's controls, drawn in the place the app leaves for them, for a
   * picture of the whole window taken as the desktop app draws it. A detail
   * of one keeps the frame alone.
   */
  chrome?: boolean | undefined
  className?: string | undefined
  /**
   * How it arrives as it scrolls in: `rise` lifts it into place, and `tilt`
   * lays it back and brings it flat, for the hero's window. Both stay still
   * where motion is reduced or turned off on the site.
   */
  motion?: 'rise' | 'tilt'
  /** The folder under `public/media` the pictures are in. */
  folder: string
  shot: Shot
  /** How wide it is drawn, as the `sizes` attribute says it. */
  sizes: string
}) {
  const source = (mode: string) => `/media/${folder}/${shot.name}-${mode}.webp`
  return (
    <figure className={`${styles.shot} ${className ?? ''}`} data-app-shot data-motion={motion}>
      <div className={styles.frame}>
        {chrome && (
          <div aria-hidden="true" className={styles.bar}>
            <span />
            <span />
            <span />
          </div>
        )}
        <Image
          alt={shot.alt}
          className={styles.light}
          height={shot.height}
          loading="lazy"
          sizes={sizes}
          src={source('light')}
          width={shot.width}
        />
        <Image
          alt={shot.alt}
          className={styles.dark}
          height={shot.height}
          loading="lazy"
          sizes={sizes}
          src={source('dark')}
          width={shot.width}
        />
      </div>
    </figure>
  )
}
