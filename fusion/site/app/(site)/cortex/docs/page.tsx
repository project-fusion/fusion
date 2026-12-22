import { sections } from '@fusion.dev/cortex-docs'
import Link from 'next/link'
import { CodeText } from '@/components/code-text/code-text'
import { docsShell } from '@/components/docs-shell/docs-shell'
import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'

export const metadata = pageMetadata({
  description: 'Install Cortex, record notes, and trace each answer to where it came from.',
  path: '/cortex/docs',
  title: 'Cortex docs',
})

/**
 * Every page of `@fusion.dev/cortex-docs`, by section, with the line each page
 * describes itself in, as `/design/docs` lists Helix's.
 */
export default function CortexDocsIndex() {
  return (
    <article className={`${docsShell.docsMain} ${docsShell.docsMainWide}`}>
      <helix-flex class={styles.head} direction="column" gap="sm">
        <helix-flex align-items="center" data-density="sm" gap="xs">
          <helix-tag>Cortex</helix-tag>
        </helix-flex>
        <helix-text as="h1">Docs</helix-text>
        <helix-text as="p" class={styles.lede} emphasis="muted">
          Install the command, record your notes, and trace each answer to the notes it came from.
        </helix-text>
      </helix-flex>

      {sections().map((section) => (
        <helix-flex class={styles.section} direction="column" gap="md" key={section.section}>
          <helix-text as="h2" scale="subheading">
            {section.section}
          </helix-text>
          <div className={styles.pages}>
            {section.pages.map((page) => (
              <Link className={styles.page} href={`/cortex/docs/${page.slug}`} key={page.slug}>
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
