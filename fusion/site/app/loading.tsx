import { Wordmark } from '@/components/wordmark/wordmark'
import styles from './loading.module.css'

/**
 * What a reader waits in front of.
 *
 * **The mark rather than a dot.** A bare `data-pulse` reads as a spinner on any
 * site and identifies this one as none. The mark the masthead already uses says
 * whose page is arriving, and the wait is short enough that a
 * second thing to look at would be noise: no copy, no progress, one mark
 * breathing.
 *
 * **Drawn in plain markup, with no Helix element in it.** This shows in place
 * of everything under the root layout, the site layout included, and the site
 * layout is where Helix registers its elements. `Wordmark` is plain markup for
 * the same reason.
 */
export default function Loading() {
  return (
    <>
      <div className={styles.loading}>
        <div className={styles.loadingMark}>
          <Wordmark size="2.5rem" />
        </div>
      </div>

      <p data-hidden-visually role="status">
        Loading
      </p>
    </>
  )
}
