import type { ReactNode } from 'react'
import { DocsShell } from '@/components/docs-shell/docs-shell'
import { cortexNavigation } from '@/content/cortex-nav/cortex-nav'

/**
 * Cortex's docs, in the shell Helix's use, with Cortex's own sidebar.
 */
export default function CortexDocsLayout({ children }: { children: ReactNode }) {
  return (
    <DocsShell label="Cortex documentation" sections={cortexNavigation()}>
      {children}
    </DocsShell>
  )
}
