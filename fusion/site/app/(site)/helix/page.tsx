import Link from 'next/link'
import { Band, band } from '@/components/band/band'
import { Eyebrow } from '@/components/eyebrow/eyebrow'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { NewsKicker } from '@/components/news-kicker/news-kicker'
import { ProductMark } from '@/components/product-mark/product-mark'
import { SectionTitle } from '@/components/section-title/section-title'
import { Picture } from '@/components/site-nav/tiles'
import { ThemeScope } from '@/components/theme-context/theme-context'
import { HERO } from '@/content/landing/helix-landing'
import { PRODUCTS, showsState } from '@/content/products/products'
import { findVertical } from '@/content/verticals/verticals'
import { pageMetadata } from '@/utils/metadata/metadata'
import { getFamilies } from '../../../content/catalog/catalog'
import { HelixStrands } from './helix-strands'
import styles from './page.module.css'

const vertical = findVertical('/helix')
const product = PRODUCTS.find((entry) => entry.href === '/helix')

/**
 * Helix, which is what this route is about rather than what it lists.
 */
export const metadata = pageMetadata({
  description: product?.body ?? vertical?.summary ?? '',
  path: '/helix',
  title: product?.name ?? vertical?.name ?? 'Helix',
})

/**
 * The Helix page in the landing page's idiom: the strand, a claim over it,
 * and a glass band of the places a reader goes, which are the same tiles the
 * masthead's band shows, from the same list.
 */
export default function Page() {
  if (!vertical || !product) {
    return null
  }
  const families = getFamilies().length
  const places = product.destinations.filter((destination) => destination.picture)
  /* The rows, less the one that is this page. */
  const reads = product.destinations.filter(
    (destination) => !destination.picture && destination.href && destination.href !== product.href,
  )

  return (
    <ThemeScope>
      <div className={`${styles.reel} ${styles.noRules}`}>
        <HelixStrands className={styles.reelStrands} />

        <section className={`${hero.hero} ${styles.productHero}`} id="helix-hero">
          <helix-flex
            align-items="center"
            class={hero.heroShell}
            data-shell
            direction="column"
            gap="lg"
            id="helix-hero-words"
          >
            {/* The stage, as the kicker the landing page opens with, and a
                way to the thesis's account of where the work stands. */}
            <ProductMark id="helix" size={64} />
            <NewsKicker
              href="/company/thesis#where-the-work-stands"
              label={showsState(product.state) ? product.state : undefined}
              text={`${families} component families are published`}
            />

            <h1 className={hero.tDisplay}>
              Web components,{' '}
              <span className={hero.tDisplayAccent}>
                built to the standard of the best software.
              </span>
            </h1>

            <Lede balance>
              {`${families} component families, from a form field to a 3D chart and a live map, in one system.`}
            </Lede>

            <helix-flex class={hero.heroActions} direction="column" gap="md">
              <helix-flex
                align-items="center"
                data-density="lg"
                gap="sm"
                justify-content="center"
                wrap
              >
                <Link data-button="solid" data-button-tone="primary" href="/design/components">
                  Browse the Components
                </Link>
                <Link data-button="subtle" href="/design/docs">
                  Read the Docs
                </Link>
              </helix-flex>
              {product.install && (
                <helix-flex
                  align-items="center"
                  class={hero.heroInstall}
                  gap="2xs"
                  justify-content="between"
                >
                  <code>{product.install}</code>
                  <helix-copy-button
                    copied-label="Copied"
                    label="Copy the install command"
                    value={product.install}
                  ></helix-copy-button>
                </helix-flex>
              )}
            </helix-flex>

            <p className={hero.heroWorks}>{HERO.works}</p>
          </helix-flex>
        </section>

        {/* The same places the masthead's band shows, from the same list, with
            the same pictures: a panel and a page disagreeing about what a
            product contains is the fault two lists of it would produce. */}
        <Band cardId="helix-places">
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>Where to go</Eyebrow>
            <SectionTitle>What Fusion Helix Ships, and How You Work With It</SectionTitle>
          </helix-flex>

          <div className={`${styles.places} ${styles.stagger}`}>
            {places.map((place) => (
              <Link className={styles.place} href={place.href ?? product.href} key={place.title}>
                {place.picture && <Picture name={place.picture} />}
                <span className={styles.placeName}>{place.title}</span>
                <span className={styles.placeSummary}>{place.summary}</span>
              </Link>
            ))}
          </div>

          <div className={styles.reads}>
            {[...new Set(reads.map((read) => read.column))].map((heading) => (
              <div className={styles.readGroup} key={heading ?? ''}>
                {heading && <Eyebrow>{heading}</Eyebrow>}
                {reads
                  .filter((read) => read.column === heading)
                  .map((read) => (
                    <Link className={styles.read} href={read.href ?? product.href} key={read.title}>
                      <span className={styles.placeName}>{read.title}</span>
                      <span className={styles.placeSummary}>{read.summary}</span>
                    </Link>
                  ))}
              </div>
            ))}
          </div>
        </Band>

        <section className={styles.closingCard} data-band data-closing id="close">
          <helix-flex align-items="center" data-shell direction="column" gap="lg">
            <SectionTitle>Work With Us</SectionTitle>
            <Lede>
              We deliver interface work into your repository, built on Helix, so each engagement
              adds to the foundation.
            </Lede>
            <a
              className="siteActions"
              data-button="solid"
              data-button-tone="primary"
              data-density="lg"
              href="/contact"
            >
              Start a Conversation
            </a>
          </helix-flex>
        </section>
      </div>
    </ThemeScope>
  )
}
