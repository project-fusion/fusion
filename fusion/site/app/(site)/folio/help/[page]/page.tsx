import { MdxPage, mdxPageMetadata, type PageShape } from '@/components/mdx-page/mdx-page'

const SHAPE: PageShape = { outline: true, reference: true }

/** Folio's help pages. Help in the app opens each by its address, so keep an address that is here. */
const PAGES = [
  'connecting-your-store',
  'editing-and-publishing',
  'getting-help',
  'getting-started',
  'if-something-goes-wrong',
  'inviting-your-team',
  'plans-and-billing',
  'your-sites-address',
]

export const dynamicParams = false

export function generateStaticParams() {
  return PAGES.map((page) => ({ page }))
}

export async function generateMetadata({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params
  return mdxPageMetadata(`/folio/help/${page}`)
}

export default async function Page({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params
  return <MdxPage path={`/folio/help/${page}`} shape={SHAPE} />
}
