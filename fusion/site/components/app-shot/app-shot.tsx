import Image from 'next/image'
import type { Shot } from '@/content/hartley/hartley'
import styles from './app-shot.module.css'

/**
 * How wide each place on the site draws a picture, measured on December 28,
 * 2026 from 390 to 2560. Two slopes, since the root grows past 1440, and a stop
 * at 2560, where it no longer does. A `sizes` in fixed rem never saw the growth,
 * and a 750px file was drawn 1,042px wide at 1920.
 */
const SHOT_SIZES = {
  /** Beside the words of a band on Home. */
  band: '(min-width: 160rem) 66rem, (min-width: 60rem) min(88vw - 37rem, 19vw + 36rem), 88vw',
  /** Under the words of a product page's hero. */
  hero: '(min-width: 160rem) 87.5rem, min(88vw, 25vw + 47.5rem)',
  /** One of two, side by side, on a product page. */
  pair: '(min-width: 160rem) 50.5rem, (min-width: 60rem) min(44vw - 4.7rem, 14.4vw + 27.4rem), 88vw',
  /** Beside the words of a product page's section. */
  split: '(min-width: 160rem) 73.5rem, (min-width: 60rem) min(88vw - 31rem, 21vw + 40rem), 88vw',
} as const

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
  /** Where it is drawn, which says how wide. */
  sizes: keyof typeof SHOT_SIZES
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
          sizes={SHOT_SIZES[sizes]}
          src={source('light')}
          width={shot.width}
        />
        <Image
          alt={shot.alt}
          className={styles.dark}
          height={shot.height}
          loading="lazy"
          sizes={SHOT_SIZES[sizes]}
          src={source('dark')}
          width={shot.width}
        />
      </div>
    </figure>
  )
}
