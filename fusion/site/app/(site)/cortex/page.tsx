import Link from 'next/link'
import { Band, band } from '@/components/band/band'
import { Claim } from '@/components/claim/claim'
import { Eyebrow } from '@/components/eyebrow/eyebrow'
import hero from '@/components/hero/hero.module.css'
import { Lede } from '@/components/lede/lede'
import { NewsKicker } from '@/components/news-kicker/news-kicker'
import { ProductMark } from '@/components/product-mark/product-mark'
import { SectionTitle } from '@/components/section-title/section-title'
import { Picture } from '@/components/site-nav/tiles'
import { ThemeScope } from '@/components/theme-context/theme-context'
import { PRODUCTS, showsState } from '@/content/products/products'
import { findVertical, stageAppearance } from '@/content/verticals/verticals'
import { pageMetadata } from '@/utils/metadata/metadata'
import { CortexAura } from './cortex-aura'
import { CORTEX_MODULES } from './modules'
import styles from './page.module.css'
import { TraceGraph } from './trace-graph'

const vertical = findVertical('/cortex')
const product = PRODUCTS.find((entry) => entry.href === '/cortex')

/**
 * Cortex, which is what this route is now named for.
 */
export const metadata = pageMetadata({
  description: product?.body ?? vertical?.summary ?? '',
  path: '/cortex',
  title: product?.name ?? vertical?.name ?? 'Cortex',
})

/**
 * What a reader can check about any fact Cortex keeps, which is the argument
 * for a memory layer at all. Each is a line from the thesis.
 */
const ACCOUNTS = [
  {
    body: 'Engram keeps what a system has seen and what it has learned, as two stores, and moves facts from the first to the second.',
    name: 'What it knows',
  },
  {
    body: 'Trace links every memory, context, and output to its inputs, so you can follow any claim back to the source it came from.',
    name: 'Where it learned it',
  },
  {
    body: 'The record is kept apart from the model. Replace the model, and what the system knows and where it came from stays.',
    name: 'How far to trust it',
  },
]

/**
 * The command that installs Cortex, as `@fusion.dev/cortex-docs`' command page
 * gives it, in the short form so it fits a phone's column.
 */
const CORTEX_INSTALL = 'npm i -g @fusion.dev/cortex-cli'

/**
 * The Cortex page in the landing page's idiom: the light, a claim over it, and
 * glass bands. A product page, so the hero is shorter than the landing's
 * screen and the first band is what the product is made of.
 */
export default function Page() {
  if (!vertical || !product) {
    return null
  }
  return (
    <ThemeScope>
      <div className={`${styles.reel} ${styles.noRules}`}>
        <CortexAura className={styles.reelAura} />

        <section className={`${hero.hero} ${styles.productHero}`} id="cortex-hero">
          <helix-flex
            align-items="center"
            class={hero.heroShell}
            data-shell
            direction="column"
            gap="lg"
            id="cortex-hero-words"
          >
            {/* The stage, as a kicker, and a way to the page that says where the
                work stands. It carries the stage, so nothing under the doors
                has to. */}
            <ProductMark id="cortex" size={64} />
            <NewsKicker
              href="/company/thesis#where-the-work-stands"
              label={showsState(product.state) ? product.state : undefined}
              text="Engram, Trace, and Recall are in the command line"
            />

            <h1 className={hero.tDisplay}>
              Memory for AI systems,{' '}
              <span className={hero.tDisplayAccent}>kept across models.</span>
            </h1>

            <Lede>Cortex records each fact, where it came from, and how far to trust it.</Lede>

            <helix-flex class={hero.heroActions} direction="column" gap="md">
              <helix-flex
                align-items="center"
                data-density="lg"
                gap="sm"
                justify-content="center"
                wrap
              >
                <a data-button="solid" data-button-tone="primary" href="#trace-example">
                  See an Example Trace
                </a>
                {/* The docs, where the thesis was: a developer who has read
                    the claim looks for how to use it, and the kicker above
                    still leads to where the work stands. */}
                <Link data-button="subtle" href="/cortex/docs">
                  Read the Docs
                </Link>
              </helix-flex>
              {/* **The command, where a developer looks for it.** Cortex is
                  something you install, and the page gave no way to: the owner
                  decided on December 8, 2026 (console plan 35, D3) that it
                  shows its install line, as the landing page shows Helix's. */}
              <helix-flex
                align-items="center"
                class={hero.heroInstall}
                gap="2xs"
                justify-content="between"
              >
                <code>{CORTEX_INSTALL}</code>
                <helix-copy-button
                  copied-label="Copied"
                  label="Copy the install command"
                  value={CORTEX_INSTALL}
                ></helix-copy-button>
              </helix-flex>
            </helix-flex>
          </helix-flex>
        </section>

        {/* What it is made of, first, because the division of Cortex is the
            argument. Each module carries its own stage beside its name. */}
        <Band cardId="cortex-modules">
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>What Cortex includes</Eyebrow>
            <SectionTitle>Memory, Provenance, and Context</SectionTitle>
            <Lede>Three modules, and each can say where a fact came from.</Lede>
          </helix-flex>

          <div className={`${band.bandRow} ${styles.stagger}`}>
            {/* Each cell is the module's place on the site, which the site
                menu's Engram, Trace, and Recall rows link to by its name. */}
            {CORTEX_MODULES.map((module) => (
              <helix-flex
                class={`${band.bandCell} ${styles.module}`}
                direction="column"
                gap="md"
                id={module.title.toLowerCase()}
                key={module.title}
              >
                <div className={styles.modulePicture}>
                  <Picture camera="isometric" name={module.picture} />
                </div>
                <div className={styles.moduleName}>
                  <Eyebrow>{module.title}</Eyebrow>
                  <helix-tag data-density="sm" tone={stageAppearance(module.stage)}>
                    {module.stage}
                  </helix-tag>
                </div>
                <Claim>{module.job}</Claim>
                <helix-text as="p" emphasis="muted">
                  {module.body}
                </helix-text>
              </helix-flex>
            ))}
          </div>
        </Band>

        {/* **What Trace records, drawn with Helix**: an example of the graph
            Trace keeps, in its own terms, and its deletion run on it. Said to
            be an example, since Trace is still being built. */}
        <Band cardId="trace-card" id="trace-example">
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>Trace</Eyebrow>
            <SectionTitle>Every Answer, Traced to Its Inputs</SectionTitle>
            <Lede>Trace links every output to what it was derived from.</Lede>
          </helix-flex>
          <div className={band.bandSection}>
            <TraceGraph />
          </div>
        </Band>

        {/* The argument for a memory layer, after the thing itself: what a
            reader can check about any fact Cortex keeps. */}
        <Band>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>Why a memory layer</Eyebrow>
            <SectionTitle>The Record Stays When You Replace the Model</SectionTitle>
            <Lede>
              Cortex records what a system knows, where it learned it, and how far to trust it. That
              mattered less when a person wrote every line. It matters now that most lines are
              generated.
            </Lede>
          </helix-flex>

          <div className={`${band.bandRow} ${styles.stagger}`}>
            {ACCOUNTS.map((one) => (
              <helix-flex class={band.bandCell} direction="column" gap="sm" key={one.name}>
                <Claim>{one.name}</Claim>
                <helix-text as="p" emphasis="muted">
                  {one.body}
                </helix-text>
              </helix-flex>
            ))}
          </div>
        </Band>

        {/* The close, in the brand's own fill: the one solid object on the
            page, and the one place it asks for something. */}
        <section className={styles.closingCard} data-band data-closing id="close">
          <helix-flex align-items="center" data-shell direction="column" gap="lg">
            <SectionTitle>Work With Us</SectionTitle>
            <Lede>
              We take on work that also improves Cortex, so each engagement adds to the foundation.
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
