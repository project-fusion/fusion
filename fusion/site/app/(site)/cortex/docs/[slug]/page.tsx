import { docSources, findPage, pages } from '@fusion.dev/cortex-docs'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { docsShell } from '@/components/docs-shell/docs-shell'
import { PageOutline } from '@/components/page-outline/page-outline'
import { pageMetadata } from '@/utils/metadata/metadata'
import { outlineOf } from '@/utils/outline/outline'
import { renderMdx } from '../../../../../utils/mdx/mdx'
import prose from './page.module.css'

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
    <>
      <article className={docsShell.docsMain}>
        <helix-text emphasis="muted" scale="label">
          {page.section}
        </helix-text>

        <div className={prose.prose} data-prose>
          {await renderMdx(source)}
        </div>
      </article>

      <aside className={docsShell.docsRail}>
        <PageOutline className={docsShell.docsRailTitle} entries={outlineOf(source)} />
      </aside>
    </>
  )
}
