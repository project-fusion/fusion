import Link from 'next/link'
import { CONTACT, INCLUDE, NEXT } from '@/content/contact/contact'
import { pageMetadata } from '@/utils/metadata/metadata'
import { EMAIL, MAILTO } from '@/utils/site/site'
import styles from './page.module.css'

export const metadata = pageMetadata({
  description:
    'How to reach Fusion Development Group, what to put in the first message, and what happens after you send it.',
  path: '/contact',
  title: 'Contact',
})

/** The address, as one control: write to it, or copy it. */
function Address() {
  return (
    <helix-flex data-density="lg">
      <helix-button-group label="Reach us">
        <a data-button="solid" data-button-tone="primary" href={MAILTO}>
          {EMAIL}
        </a>
        <helix-copy-button
          copied-label="Address copied"
          emphasis="solid"
          label="Copy the address"
          tone="primary"
          value={EMAIL}
        ></helix-copy-button>
      </helix-button-group>
    </helix-flex>
  )
}

export default function Page() {
  return (
    <>
      <section className={styles.head} data-band>
        <helix-flex data-shell direction="column" gap="lg">
          <helix-flex direction="column" gap="md">
            <helix-text emphasis="muted" scale="label">
              Contact
            </helix-text>
            <helix-text as="h1" data-measure data-section-title>
              {CONTACT.title}
            </helix-text>
          </helix-flex>
          <helix-text as="p" class={styles.lede} data-measure emphasis="muted">
            One address, read by the people who would do the work.
          </helix-text>
          {/*
           * *One control with two actions on the same address.**
           *               This was a button and a line of text repeating what the button
           *               said, which existed because a `mailto:` gives a reader with no mail
           *               client nothing to copy. That is a real gap and a second copy of the
           *               address is the wrong way to close it: the address appeared twice,
           *               and the sentence had to explain itself.
           */}
          <helix-flex align-items="center" gap="sm" wrap>
            <Address />
            <Link data-button="outlined" data-density="lg" href="/folio/help">
              Folio Help
            </Link>
            <a
              data-button="outlined"
              data-density="lg"
              href="https://github.com/project-fusion/fusion/discussions"
            >
              GitHub Discussions
            </a>
          </helix-flex>
        </helix-flex>
      </section>

      <section className={styles.follow} data-band>
        <helix-flex data-shell direction="column" gap="xl">
          <helix-text as="h2" data-measure data-section-title>
            {CONTACT.blocks[0]?.title}
          </helix-text>
          {/* Two columns, because there are four of these.
              At `18rem` the grid fitted three at desktop width and orphaned the
              fourth onto a row of its own with two empty columns beside it,
              which reads as a missing item rather than as a list of four. A
              wider floor makes the same auto-fit grid land on two, so four
              items fill two rows evenly and it still collapses to one column
              when there is no room for two. 30rem, since 26 fitted three
              again in the band's 90rem from 1920 (round 17). */}
          {/* Glass, as the site's other cards: without a material these had no
              fill and no edge, and in light a card was its words on the page
              with a moving ring around nothing. */}
          <helix-grid gap="xl" min="30rem">
            {INCLUDE.map((item) => (
              <helix-flex
                data-material="glass"
                data-substrate
                direction="column"
                gap="sm"
                key={item.name}
              >
                <helix-text as="h3" data-substrate-name>
                  {item.name}
                </helix-text>
                <helix-text as="p" emphasis="muted">
                  {item.body}
                </helix-text>
              </helix-flex>
            ))}
          </helix-grid>
        </helix-flex>
      </section>

      <section className={styles.follow} data-band>
        <helix-flex data-shell direction="column" gap="xl">
          <helix-text as="h2" data-measure data-section-title>
            {CONTACT.blocks[1]?.title}
          </helix-text>
          <helix-flex direction="column">
            {NEXT.map((item, index) => (
              <helix-flex
                align-items="baseline"
                class={styles.step}
                data-row
                gap="lg"
                key={item.name}
                wrap
              >
                <helix-text class={styles.stepNumber} emphasis="muted" scale="label">
                  {String(index + 1).padStart(2, '0')}
                </helix-text>
                {/* The name and the body side by side, not stacked.
                    A step's rule runs the width of the shell and the row lights
                    up on hover across the same width, and stacked at `62ch` the
                    content stopped around half of it: measured, a 1264px rule
                    over 611px of text, so the right half of every step was
                    empty and the rule read as a column that had gone missing.
                    Two tracks with a floor, so they sit beside each other while
                    there is room and stack when there is not, which is the same
                    rule the grid above this section uses. */}
                <helix-grid class={styles.stepBody} gap="lg" min="20rem">
                  <helix-text as="h3" data-substrate-name>
                    {item.name}
                  </helix-text>
                  <helix-text as="p" emphasis="muted">
                    {item.body}
                  </helix-text>
                </helix-grid>
              </helix-flex>
            ))}
          </helix-flex>
          {/* The address again, since the first is at the top of a page that is long on a phone. */}
          <Address />
        </helix-flex>
      </section>
    </>
  )
}
