import Link from 'next/link'
import { Band, band } from '@/components/band/band'
import { Eyebrow } from '@/components/eyebrow/eyebrow'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { ProductEyebrow } from '@/components/product-eyebrow/product-eyebrow'
import { SectionTitle } from '@/components/section-title/section-title'
import { Showcase } from '@/components/showcase/showcase'
import { Picture } from '@/components/site-nav/tiles'
import { ThemeScope } from '@/components/theme-context/theme-context'
import { HERO } from '@/content/landing/helix-landing'
import { PRODUCTS } from '@/content/products/products'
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

        <section className={`${hero.hero} ${hero.heroTop}`} id="helix-hero">
          <helix-flex
            align-items="center"
            class={hero.heroShell}
            data-shell
            direction="column"
            gap="lg"
            id="helix-hero-words"
          >
            <ProductEyebrow mark="helix" name={product.name} state={product.state} />

            <h1 className={hero.tDisplay}>
              Web components, <span className={hero.tDisplayAccent}>themed from your brand.</span>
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
                <Link data-button="outlined" href="/design/docs">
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

        {/* **The product, before the places to read about it.** The same live
            panel the landing page runs: real Helix elements, which change with
            the theme a reader picks. A product page that only links onward asks
            the reader to take the components on trust. */}
        <Band cardId="helix-showcase" shell="plain" wide>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>Components</Eyebrow>
            <SectionTitle>Live Components, in Your Browser</SectionTitle>
          </helix-flex>
          {/* Bare: the panel pads its own stage by the section's amount, so a
              section around it set the components 32px in from the heading. */}
          <Showcase />
        </Band>

        {/* The same places the masthead's band shows, from the same list, with
            the same pictures: a panel and a page disagreeing about what a
            product contains is the fault two lists of it would produce. */}
        <Band cardId="helix-places">
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <SectionTitle>Design System, Maps, and Graph</SectionTitle>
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
            <SectionTitle>Start Building With Helix</SectionTitle>
            <Lede>Install one package, then pick a component from the reference.</Lede>
            <helix-flex
              class="siteActions"
              data-density="lg"
              gap="sm"
              justify-content="center"
              wrap
            >
              <Link data-button="solid" data-button-tone="primary" href="/design/components">
                Browse the Components
              </Link>
              <Link data-link="quiet" href="/contact">
                Start a Conversation
                <helix-icon name="arrow-right"></helix-icon>
              </Link>
            </helix-flex>
          </helix-flex>
        </section>
      </div>
    </ThemeScope>
  )
}
