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
      {/* Helix's rail opens with the tier its pages show. Cortex has no tiers. */}
      <DocsNav
        label={label}
        lead={sections ? undefined : <TierChoice />}
        path={path}
        sections={sections ?? helixNavigation()}
      />
      {children}
    </div>
  )
}

export { styles as docsShell }
