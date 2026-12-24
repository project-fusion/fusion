import type { ReactNode } from 'react'
import { DocsShell } from '@/components/docs-shell/docs-shell'
import { folioNavigation } from '@/content/folio-docs/folio-docs'

/** Folio's docs, in the shell Helix's and Cortex's use, with Folio's own sidebar. */
export default function FolioDocsLayout({ children }: { children: ReactNode }) {
  return (
    <DocsShell label="Folio documentation" sections={folioNavigation()}>
      {children}
    </DocsShell>
  )
}
