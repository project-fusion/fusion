import Link from 'next/link'
import styles from './trouble.module.css'

/**
 * The 404's body, rendered by three files because Next needs them.
 *
 * **`app/global-not-found.tsx` answers a URL that matched no route, and
 * `app/(site)/not-found.tsx` answers `notFound()` thrown inside the group**,
 * both under the masthead and above the footer. `app/not-found.tsx` answers a
 * `notFound()` thrown anywhere else, and renders above every layout but the
 * root's, so it has neither.
 *
 * **The status differs between the two and that is the framework's**, not a
 * defect: an unmatched URL is 404, and a `notFound()` inside a streamed response
 * is 200, because the status is written before the stream opens. It is worth
 * knowing before somebody reports the second one as a bug.
 *
 * **It is also the answer for any other name under fusion.dev**, which
 * `next.config.ts` sends to the first of the three, where `HomeLinks` sends
 * every link to the site's own address.
 */
export function NotFoundBody() {
  return (
    <div className={styles.trouble}>
      <p className={styles.troubleKicker}>404</p>
      <h1 className={styles.troubleTitle}>That page is not here.</h1>
      <p className={styles.troubleLede}>
        The link may be old, or the address may have a typo in it.
      </p>

      <div className={styles.troubleWays}>
        <Link data-link="quiet" href="/">
          Home
        </Link>
        <Link data-link="quiet" href="/helix">
          Helix
        </Link>
        <Link data-link="quiet" href="/insights">
          Insights
        </Link>
      </div>
    </div>
  )
}
