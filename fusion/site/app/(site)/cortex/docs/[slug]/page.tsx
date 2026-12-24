import { docSources, findPage, pages } from '@fusion.dev/cortex-docs'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DocsPage } from '@/components/docs-page/docs-page'
import { pageMetadata } from '@/utils/metadata/metadata'
import { renderMdx } from '../../../../../utils/mdx/mdx'

/**
 * One page of Cortex's docs, compiled from the MDX the package inlines, the way
 * `/design/docs/[slug]` renders Helix's.
 */
export const dynamicParams = false

export function generateStaticParams(): { slug: string }[] {
  return pages.map((page) => ({ slug: page.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const page = findPage((await params).slug)
  return page
    ? pageMetadata({
        description: page.description,
        path: `/cortex/docs/${page.slug}`,
        title: `${page.title} · Cortex docs`,
      })
    : {}
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = findPage(slug)
  const source = docSources[slug]
  if (!page || !source) {
    notFound()
  }

  return (
    <DocsPage section={page.section} source={source}>
      {await renderMdx(source)}
    </DocsPage>
  )
}
