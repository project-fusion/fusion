import { DocsIndex } from '@/components/docs-index/docs-index'
import { FOLIO_DOCS, folioDocs, folioDocsCopy } from '@/content/folio-docs/folio-docs'
import { pageMetadata } from '@/utils/metadata/metadata'

const { lede, title } = folioDocsCopy()

export const metadata = pageMetadata({ description: lede, path: FOLIO_DOCS, title })

/** Folio's docs: the list of its pages, which Help in the app opens. */
export default function FolioDocsIndex() {
  return <DocsIndex lede={lede} product="Folio" sections={folioDocs()} />
}
