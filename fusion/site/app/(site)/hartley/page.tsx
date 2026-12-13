import Link from 'next/link'
import { AppShot } from '@/components/app-shot/app-shot'
import { Band, band } from '@/components/band/band'
import { Claim } from '@/components/claim/claim'
import { Eyebrow } from '@/components/eyebrow/eyebrow'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { NewsKicker } from '@/components/news-kicker/news-kicker'
import { SectionTitle } from '@/components/section-title/section-title'
import { ThemeScope } from '@/components/theme-context/theme-context'
import { ALPHA, CONVERSATION, HARTLEY_HERO, JOIN, PROOFS } from '@/content/hartley/hartley'
import { PRODUCTS } from '@/content/products/products'
import { findVertical } from '@/content/verticals/verticals'
import { pageMetadata } from '@/utils/metadata/metadata'
import { CortexAura } from '../cortex/cortex-aura'
import styles from './page.module.css'

const vertical = findVertical('/hartley')
const product = PRODUCTS.find((entry) => entry.href === '/hartley')

export const metadata = pageMetadata({
  description: product?.body ?? vertical?.summary ?? '',
  path: '/hartley',
  title: product?.name ?? vertical?.name ?? 'Hartley',
})

/**
 * The Hartley page in the Cortex page's idiom: the light, a claim over it,
 * and glass bands. The hero carries the app itself, a session as Hartley
 * draws it, and each of the three claims after it has a section with the
 * picture that shows it.
 */
export default function Page() {
  if (!vertical || !product) {
    return null
  }
  return (
    <ThemeScope>
      <div className={`${styles.reel} ${styles.noRules}`}>
        {/* The field Cortex's page draws, as threads: Hartley's record is
            Cortex's, so the two pages share a light. */}
        <CortexAura className={styles.reelAura} variant="threads" />

        <section className={hero.hero} id="hartley-hero">
          <helix-flex
            align-items="center"
            class={hero.heroShell}
            data-shell
            direction="column"
            gap="lg"
            id="hartley-hero-words"
          >
            <NewsKicker href="#alpha" label={product.stage} text={HARTLEY_HERO.kicker} />

            <h1 className={hero.tDisplay}>
              {HARTLEY_HERO.title}{' '}
              <span className={hero.tDisplayAccent}>{HARTLEY_HERO.accent}</span>
            </h1>

            <Lede>{HARTLEY_HERO.lede}</Lede>

            <helix-flex class={hero.heroActions} direction="column" gap="md">
              <helix-flex
                align-items="center"
                data-density="lg"
                gap="sm"
                justify-content="center"
                wrap
              >
                <a data-button="solid" data-button-tone="primary" href={JOIN}>
                  Join the alpha
                </a>
                <Link data-button="subtle" href="/cortex">
                  Read about Cortex
                </Link>
              </helix-flex>
            </helix-flex>

            {/* The app, under the words, as wide as the shell allows. */}
            <AppShot
              chrome
              className={styles.heroShot}
              folder="hartley"
              motion="tilt"
              shot={CONVERSATION}
              sizes="(min-width: 75rem) 70rem, 100vw"
            />
          </helix-flex>
        </section>

        <Band cardId="hartley-proofs">
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>What Hartley does</Eyebrow>
            <SectionTitle>Any model, a full record, and your approval</SectionTitle>
          </helix-flex>

          <div className={`${band.bandRow} ${styles.stagger}`}>
            {PROOFS.map((proof) => (
              <a
                className={`${band.bandCell} ${styles.proofCell}`}
                href={`#${proof.id}`}
                key={proof.id}
              >
                <Eyebrow>{proof.name}</Eyebrow>
                <Claim>{proof.claim}</Claim>
              </a>
            ))}
          </div>
        </Band>

        {/* **One section a claim, and no two alike in shape.** The words lead
            and the picture follows, the picture leads in the second, and the
            third sets its two pictures side by side under the words, so the
            page reads as a sequence rather than as one block repeated. */}
        {PROOFS.map((proof, index) => {
          const pair = proof.shots.length > 1
          return (
            <Band cardId={`${proof.id}-card`} id={proof.id} key={proof.id}>
              <div
                className={`${band.bandSplit} ${pair ? styles.proofPair : styles.proofSplit}`}
                data-flip={!pair && index % 2 === 1 ? '' : undefined}
              >
                <helix-flex
                  class={`${band.bandSection} ${styles.proofWords}`}
                  direction="column"
                  gap="md"
                >
                  <Eyebrow>{proof.name}</Eyebrow>
                  <SectionTitle>{proof.title}</SectionTitle>
                  <Lede>{proof.body}</Lede>
                </helix-flex>
                <div className={`${band.bandSection} ${styles.shots}`}>
                  {proof.shots.map((shot) => (
                    <AppShot
                      folder="hartley"
                      key={shot.name}
                      shot={shot}
                      sizes={
                        pair ? '(min-width: 60rem) 34rem, 100vw' : '(min-width: 60rem) 44rem, 100vw'
                      }
                    />
                  ))}
                </div>
              </div>
            </Band>
          )
        })}

        <section className={styles.closingCard} data-band data-closing id="alpha">
          <helix-flex align-items="center" data-shell direction="column" gap="lg">
            <SectionTitle>{ALPHA.title}</SectionTitle>
            <Lede>{ALPHA.lede}</Lede>
            <a
              className="siteActions"
              data-button="solid"
              data-button-tone="primary"
              data-density="lg"
              href={JOIN}
            >
              Join the alpha
            </a>
          </helix-flex>
        </section>
      </div>
    </ThemeScope>
  )
}
