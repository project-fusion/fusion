import Link from 'next/link'
import { CodeText } from '@/components/code-text/code-text'
import { docsShell } from '@/components/docs-shell/docs-shell'
import styles from './docs-index.module.css'

/** One section of a product's docs, with each page's address and line. */
export interface DocsIndexSection {
  pages: readonly { description: string; href: string; title: string }[]
  title: string
}

/**
 * The front page of a product's docs: every page, by section, with the line it
 * describes itself in, as `/design/docs` lists Helix's.
 */
export function DocsIndex({
  lede,
  product,
  sections,
}: {
  lede: string
  product: string
  sections: readonly DocsIndexSection[]
}) {
  return (
    <article className={`${docsShell.docsMain} ${docsShell.docsMainWide}`}>
      <helix-flex class={styles.head} direction="column" gap="sm">
        <helix-flex align-items="center" data-density="sm" gap="xs">
          <helix-tag>{product}</helix-tag>
        </helix-flex>
        <helix-text as="h1">Docs</helix-text>
        <helix-text as="p" class={styles.lede} emphasis="muted">
          {lede}
        </helix-text>
      </helix-flex>

      {sections.map((section) => (
        <helix-flex class={styles.section} direction="column" gap="md" key={section.title}>
          <helix-text as="h2" scale="subheading">
            {section.title}
          </helix-text>
          <div className={styles.pages}>
            {section.pages.map((page) => (
              <Link className={styles.page} href={page.href} key={page.href}>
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
  )
}
