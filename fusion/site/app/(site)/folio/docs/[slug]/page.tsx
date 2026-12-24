import { findSitePage, sitePageSources } from '@fusion.dev/insights'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DocsPage } from '@/components/docs-page/docs-page'
import { FOLIO_DOCS, folioDocs } from '@/content/folio-docs/folio-docs'
import { renderMdx } from '@/utils/mdx/mdx'
import { pageMetadata } from '@/utils/metadata/metadata'

export const dynamicParams = false

export function generateStaticParams(): { slug: string }[] {
  return folioDocs().flatMap(({ pages }) =>
    pages.map(({ href }) => ({ slug: href.slice(FOLIO_DOCS.length + 1) })),
  )
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const path = `${FOLIO_DOCS}/${(await params).slug}`
  const page = findSitePage(path)
  return page
    ? pageMetadata({ description: page.description, path, title: `${page.title} · Folio docs` })
    : {}
}

/** One of Folio's docs, from its MDX, whose title is in the frontmatter. */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const path = `${FOLIO_DOCS}/${(await params).slug}`
  const page = findSitePage(path)
  const source = page && sitePageSources[page.slug]
  const section = folioDocs().find(({ pages }) => pages.some(({ href }) => href === path))
  if (!page || !source || !section) {
    notFound()
  }
  return (
    <DocsPage section={section.title} source={source}>
      <helix-text as="h1">{page.title}</helix-text>
      {await renderMdx(source)}
    </DocsPage>
  )
}
