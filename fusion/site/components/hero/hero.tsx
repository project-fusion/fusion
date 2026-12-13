import Link from 'next/link'
import { Lede } from '@/components/lede/lede'
import { HERO } from '@/content/landing/helix-landing'
import styles from './hero.module.css'

/**
 * The landing page's opening band: the light, the claim and the two doors.
 */
export function Hero() {
  return (
    <section className={styles.hero} id="hero">
      {/* **Plain elements, so the claim is on screen with the HTML.** The column
          and its rows were `helix-flex`, which `helix.css` hides until Helix's
          definitions load after hydration: on a phone at a quarter of the CPU
          the heading first showed at about 2.2 s, and Lighthouse put the page's
          largest paint at 8.6 s (December 8, 2026). The layout they gave is
          restated in `hero.module.css`. */}
      <div className={`${styles.heroShell} ${styles.heroWords}`} data-shell id="hero-words">
        <h1 className={styles.tDisplay}>
          {HERO.title} <span className={styles.tDisplayAccent}>{HERO.accent}</span>
        </h1>

        <Lede>{HERO.lede}</Lede>

        <div className={styles.heroActions}>
          <div className={styles.heroButtons} data-density="lg">
            <Link data-button="solid" data-button-tone="primary" href="/helix">
              Open Fusion Helix
            </Link>
            <Link data-button="outlined" href="/company/services">
              Work With Us
            </Link>
          </div>
          <div className={styles.heroInstall}>
            <code>{HERO.install}</code>
            <helix-copy-button
              copied-label="Copied"
              label="Copy the install command"
              value={HERO.install}
            ></helix-copy-button>
          </div>
        </div>

        {/* Below the actions: a reader looks at the buttons, asks "can I use
            this", and the answer is the next thing down. */}
        <p className={styles.heroWorks}>{HERO.works}</p>
      </div>
    </section>
  )
}
