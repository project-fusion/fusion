import type { ReactNode } from 'react'
import { docsShell } from '@/components/docs-shell/docs-shell'
import { PageOutline } from '@/components/page-outline/page-outline'
import { outlineOf } from '@/utils/outline/outline'
import styles from './docs-page.module.css'

/**
 * One page of a product's docs: its section's name, its words, and its own
 * headings in the rail beside them.
 */
export function DocsPage({
  children,
  section,
  source,
}: {
  children: ReactNode
  section: string
  /** The page's MDX, which the rail's headings are read from. */
  source: string
}) {
  return (
    <>
      <article className={docsShell.docsMain}>
        <helix-text emphasis="muted" scale="label">
          {section}
        </helix-text>

        <div className={styles.prose} data-prose>
          {children}
        </div>
      </article>

      <aside className={docsShell.docsRail}>
        <PageOutline className={docsShell.docsRailTitle} entries={outlineOf(source)} />
      </aside>
    </>
  )
}
