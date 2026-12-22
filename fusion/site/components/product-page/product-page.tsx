import Link from 'next/link'
import { AppShot } from '@/components/app-shot/app-shot'
import { Band, band } from '@/components/band/band'
import { Claim } from '@/components/claim/claim'
import { Eyebrow } from '@/components/eyebrow/eyebrow'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { ProductEyebrow } from '@/components/product-eyebrow/product-eyebrow'
import type { MarkId } from '@/components/product-mark/product-mark'
import { SectionTitle } from '@/components/section-title/section-title'
import { Snippet } from '@/components/snippet/snippet'
import { ThemeScope } from '@/components/theme-scope/theme-scope'
import type { Proof, Shot } from '@/content/hartley/hartley'
import type { ProductState } from '@/content/products/products'
import { CortexAura } from '../../app/(site)/cortex/cortex-aura'
import styles from './product-page.module.css'

/** An action on a product page: the main one, or a quieter one beside it. */
export interface Action {
  href: string
  label: string
}

/**
 * A product page in the Cortex page's idiom: the light, a claim over it, the
 * app under the words, a row of the three things it does, a section for each
 * with the picture that shows it, and a closing card with the one action.
 *
 * Folio's and Hartley's pages are this with their own words and pictures, so
 * the two read as one site's products and a fix to one reaches both.
 */
export function ProductPage({
  action,
  close,
  desktop,
  folder,
  hero: words,
  id,
  mark,
  more,
  name,
  proofs,
  proofsLede,
  proofsTitle,
  secondary,
  setup,
  shot,
  stage,
}: {
  /** The page's one ask, in the hero and in the closing card. */
  action: Action
  /** The closing card's heading and line. */
  close: { lede: string; title: string }
  /**
   * Whether the product is a desktop app, whose picture takes the window's
   * controls. An app in a browser leaves no place for them.
   */
  desktop?: boolean | undefined
  /** The folder under `public/media` the pictures are in. */
  folder: string
  /** The hero's words. `note` is the one quiet line under its actions. */
  hero: { accent: string; lede: string; note: string; title: string }
  /** The product's mark, small, beside its name over the headline. */
  mark: MarkId
  /** A quieter link beside the action in the closing card. */
  more?: Action | undefined
  /** The product's name, over the headline. */
  name: string
  /** The page's own name, for the ids its sections take. */
  id: string
  proofs: readonly Proof[]
  /** A line under that heading, where the hero does not already say it. */
  proofsLede?: string | undefined
  /** The heading over the row of three. */
  proofsTitle: string
  /** A quieter action beside the main one in the hero. */
  secondary?: Action | undefined
  /** The commands that set it up, in a section of their own, where a terminal is how it starts. */
  setup?: { code: string; label: string; lede: string; name: string; title: string } | undefined
  /**
   * The picture under the hero's words, where the product has one to show.
   * A page with none keeps its words and the row of claims.
   */
  shot?: Shot | undefined
  /** The product's state, beside its name, where it shows one. */
  stage: ProductState
}) {
  const external = (href: string) => href.startsWith('http') || href.startsWith('mailto:')
  const link = (one: Action, props: Record<string, string>) =>
    external(one.href) ? (
      <a {...props} href={one.href}>
        {one.label}
      </a>
    ) : (
      <Link {...props} href={one.href}>
        {one.label}
      </Link>
    )
  return (
    <ThemeScope>
      <div className={`${styles.reel} ${styles.noRules}`}>
        {/* The field the Cortex page draws, as threads: every product keeps
            its record in Cortex, so the product pages share its light. */}
        <CortexAura className={styles.reelAura} pattern="threads" />

        <section className={`${hero.hero} ${hero.heroTop}`} id={`${id}-hero`}>
          <helix-flex
            align-items="center"
            class={hero.heroShell}
            data-shell
            direction="column"
            gap="lg"
            id={`${id}-hero-words`}
          >
            <ProductEyebrow mark={mark} name={name} state={stage} />

            <h1 className={hero.tDisplay}>
              {words.title} <span className={hero.tDisplayAccent}>{words.accent}</span>
            </h1>

            <Lede balance>{words.lede}</Lede>

            <helix-flex class={hero.heroActions} direction="column" gap="md">
              <helix-flex
                align-items="center"
                data-density="lg"
                gap="sm"
                justify-content="center"
                wrap
              >
                {link(action, { 'data-button': 'solid', 'data-button-tone': 'primary' })}
                {secondary && link(secondary, { 'data-button': 'outlined' })}
              </helix-flex>
            </helix-flex>

            <p className={hero.heroWorks}>{words.note}</p>

            {/* The app, under the words, as wide as the shell allows. */}
            {shot && (
              <AppShot
                chrome={desktop}
                className={styles.heroShot}
                folder={folder}
                motion="tilt"
                shot={shot}
                sizes="(min-width: 75rem) 70rem, 100vw"
              />
            )}
          </helix-flex>
        </section>

        <Band cardId={`${id}-proofs`}>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <SectionTitle>{proofsTitle}</SectionTitle>
            {proofsLede && <Lede>{proofsLede}</Lede>}
          </helix-flex>

          <div className={`${band.bandRow} ${styles.stagger}`}>
            {/* A link where the claim has a section below to go to. */}
            {proofs.map((proof) =>
              proof.shots.length > 0 ? (
                <a
                  className={`${band.bandCell} ${styles.proofCell}`}
                  href={`#${proof.id}`}
                  key={proof.id}
                >
                  <Eyebrow>{proof.name}</Eyebrow>
                  <Claim>{proof.claim}</Claim>
                </a>
              ) : (
                <div className={`${band.bandCell} ${styles.proofCell}`} key={proof.id}>
                  <Eyebrow>{proof.name}</Eyebrow>
                  <Claim>{proof.claim}</Claim>
                </div>
              ),
            )}
          </div>
        </Band>

        {/* **One section a claim, and no two alike in shape.** The words lead
            and the picture follows, the picture leads in the second, and a
            claim with two pictures sets them side by side under the words, so
            the page reads as a sequence rather than as one block repeated. */}
        {/* A claim with no picture yet stays in the row above, and takes no
            section of its own words alone. */}
        {proofs
          .filter((proof) => proof.shots.length > 0)
          .map((proof, index) => {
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
                    {proof.shots.map((one) => (
                      <AppShot
                        folder={folder}
                        key={one.name}
                        shot={one}
                        sizes={
                          pair
                            ? '(min-width: 60rem) 34rem, 100vw'
                            : '(min-width: 60rem) 44rem, 100vw'
                        }
                      />
                    ))}
                  </div>
                </div>
              </Band>
            )
          })}

        {setup && (
          <Band cardId={`${id}-setup-card`} id="setup">
            <div className={`${band.bandSplit} ${styles.proofSplit}`}>
              <helix-flex
                class={`${band.bandSection} ${styles.proofWords}`}
                direction="column"
                gap="md"
              >
                <Eyebrow>{setup.name}</Eyebrow>
                <SectionTitle>{setup.title}</SectionTitle>
                <Lede>{setup.lede}</Lede>
              </helix-flex>
              <div className={band.bandSection}>
                <Snippet code={setup.code} label={setup.label} language="sh" wrap />
              </div>
            </div>
          </Band>
        )}

        <section className={styles.closingCard} data-band data-closing id="start">
          <helix-flex align-items="center" data-shell direction="column" gap="lg">
            <SectionTitle>{close.title}</SectionTitle>
            <Lede>{close.lede}</Lede>
            <helix-flex
              align-items="center"
              class="siteActions"
              data-density="lg"
              gap="lg"
              justify-content="center"
              wrap
            >
              {link(action, { 'data-button': 'solid', 'data-button-tone': 'primary' })}
              {more && link(more, { 'data-link': '' })}
            </helix-flex>
          </helix-flex>
        </section>
      </div>
    </ThemeScope>
  )
}
