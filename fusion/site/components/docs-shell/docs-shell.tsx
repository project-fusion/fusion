import type { ReactNode } from 'react'
import { DocsNav } from '@/components/docs-nav/docs-nav'
import { TierChoice } from '@/components/tier-choice/tier-choice'
import { helixNavigation, type NavSection } from '@/content/helix-nav/helix-nav'
import styles from './docs-shell.module.css'

/**
 * The two-column shell the reference pages and the prose pages both sit in.
 */
export function DocsShell({
  children,
  label,
  path,
  sections,
}: {
  children: ReactNode
  /** Whose documentation the rail holds, where it is not Helix's. */
  label?: string | undefined
  /** The page the rail marks current, where it is not the address. */
  path?: string | undefined
  /** The sidebar, where it is not Helix's: Cortex's docs pass their own. */
  sections?: readonly NavSection[] | undefined
}) {
  return (
    <div className={styles.docsShell}>
      <DocsNav label={label} path={path} sections={sections ?? helixNavigation()} />
      {/* Over the page wherever the right rail, which holds the same choice, is
          folded away. Cortex has no tiers. */}
      {sections ? undefined : (
        <div className={styles.docsTier}>
          <TierChoice placement="start" />
        </div>
      )}
      {children}
    </div>
  )
}

/**
 * The rail at the right of a page of Helix's documentation: the tier the page
 * shows, and under it the page's own sections.
 *
 * The choice stands first, so it is in one place on every page however long
 * the list under it is.
 */
export function DocsRail({ children }: { children?: ReactNode }) {
  return (
    <aside className={styles.docsRail}>
      <TierChoice />
      {children}
    </aside>
  )
}

export { styles as docsShell }
