import { MdxPage, mdxPageMetadata } from '@/components/mdx-page/mdx-page'

/** Folio's help: the list of its pages, which Help in the app opens. */
export function generateMetadata() {
  return mdxPageMetadata('/folio/help')
}

export default function Page() {
  return <MdxPage path="/folio/help" shape={{ reference: true }} />
}
