import { fusion } from '@fusion.dev/helix-icons'
import styles from './wordmark.module.css'

/**
 * The Fusion lockup: the mark and the name, set together.
 *
 * **Plain markup, with no Helix element in it.** Every Helix tag is hidden until
 * its script arrives, so this drew nothing for the first seconds of a slow load,
 * and nothing at all with scripts off. The mark is the same `fusion` icon
 * `helix-icon` draws, in its own `<svg>`, so it is one drawing before and after.
 */
export function Wordmark({ size = '1.5rem' }: { size?: string }) {
  return (
    <span className={styles.lockup}>
      <svg
        aria-hidden="true"
        className={styles.mark}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: the icon package's own markup, built from its source
        dangerouslySetInnerHTML={{ __html: fusion.content }}
        style={{ blockSize: size, inlineSize: size }}
        viewBox={fusion.viewBox}
      />
      <span className={styles.name}>Fusion</span>
    </span>
  )
}
