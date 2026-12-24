import { navigation } from '@fusion.dev/helix-docs'
import Link from 'next/link'
import { CodeText } from '@/components/code-text/code-text'
import { DocsRail, docsShell } from '@/components/docs-shell/docs-shell'
import { PageOutline } from '@/components/page-outline/page-outline'
import { slugify } from '@/components/prose/prose'
import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'

/**
 * The guides index, which is a page rather than a redirect to the first page of
 * the first section.
 */
export const metadata = pageMetadata({
  description: 'Install Helix, set a theme, and read how each part works.',
  path: '/design/docs',
  title: 'Docs',
})

export default function DocsIndex() {
  const sections = navigation().map((section) => ({ ...section, id: slugify(section.title) }))

  return (
    <>
      {/* **`docsMain`, not the vertical product shell.** `vertical-page.module.css` carries
      `padding-block: var(--site-band)`, the marketing band inset that `/helix` and `/cortex` need
      because they have no chrome above them. Inside the docs layout, which already pads 48px below
      the header, the two stack: the index's title sits at 249 where every page it links to starts
      at 134, and 108px below its own sidebar. An index that does not line up with its siblings
      reads as a different kind of page. */}
      <article className={docsShell.docsMain}>
        <helix-flex class={styles.head} direction="column" gap="sm">
          <helix-flex align-items="center" data-density="sm" gap="xs">
            <helix-tag>Helix</helix-tag>
          </helix-flex>
          <helix-text as="h1">Docs</helix-text>
          <helix-text as="p" class={styles.lede} emphasis="muted">
            Install Helix, set a theme, and read how each part works.
          </helix-text>
          {/* The components are one press from here at every width: the sidebar
              that lists them folds away on a phone. */}
          <helix-flex>
            <Link data-button="outlined" href="/design/components">
              All Components
            </Link>
          </helix-flex>
        </helix-flex>

        {/*
         * *Descriptions, which is what the sidebar cannot show.** Every page
         *           carries a one-line summary in its frontmatter, and without them the
         *           index is the navigation again in boxes: the same six sections and the
         *           same forty-two titles a reader already has two inches to the left, at
         *           3,838px of page. A card per section adds a border and an inset and no
         *           information.
         */}
        {sections.map((section) => (
          <helix-flex
            class={styles.section}
            direction="column"
            gap="md"
            id={section.id}
            key={section.id}
          >
            <helix-text as="h2" scale="subheading">
              {section.title}
            </helix-text>
            <div className={styles.pages}>
              {section.pages.map((page) => (
                <Link className={styles.page} href={`/design/docs/${page.slug}`} key={page.slug}>
                  <helix-text class={styles.title} scale="body-strong">
                    {page.title}
                  </helix-text>
                  <helix-text as="span" class={styles.summary} scale="caption">
                    <CodeText>{page.description}</CodeText>
                  </helix-text>
                </Link>
              ))}
            </div>
          </helix-flex>
        ))}
      </article>
      <DocsRail>
        <PageOutline
          className={docsShell.docsRailTitle}
          entries={sections.map(({ id, title }) => ({ id, label: title }))}
        />
      </DocsRail>
    </>
  )
}
