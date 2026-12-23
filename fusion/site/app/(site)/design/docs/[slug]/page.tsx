import { docSources, findPage, navigation, pages } from '@fusion.dev/helix-docs'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DocsRail, docsShell } from '@/components/docs-shell/docs-shell'
import { PageOutline } from '@/components/page-outline/page-outline'
import { pageMetadata } from '@/utils/metadata/metadata'
import { outlineOf } from '@/utils/outline/outline'
import { renderMdx } from '../../../../../utils/mdx/mdx'
import prose from './page.module.css'

/** An address that names no page is a 404. */
export const dynamicParams = false

/**
 * One documentation page.
 *
 * The body is MDX compiled at build, the same way `/thesis` and the essays are,
 * and the source arrives as a string from the package rather than as a path,
 * because a content package that read the filesystem would put back the file
 * tracing this app does without.
 */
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
        path: `/design/docs/${page.slug}`,
        /* Named as docs, so a guide's tab and search result differ from the
           tool it explains: the Maps, Sandbox, and Theme builder guides each
           share a name with a page. */
        title: `${page.title} · Helix docs`,
      })
    : {}
}

/** The section a page is in, for the line above its title. */
const sectionOf = (slug: string) =>
  navigation().find((section) =>
    section.pages.some(
      (page) => page.slug === slug || page.children.some((child) => child.slug === slug),
    ),
  )?.title

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = findPage(slug)
  const source = docSources[slug]
  if (!page || !source) {
    notFound()
  }

  /* From the source rather than the registry: see the note on `outlineOf`. The
     docs shell already lays out three columns and this page filled two, so the
     rail lands in a track that was standing empty beside every prose page while
     the reference next door had one. */
  const outline = outlineOf(source)

  return (
    <>
      <article className={docsShell.docsMain}>
        {/*
         *  The section, and then the document.
         */}
        <helix-text emphasis="muted" scale="label">
          {sectionOf(slug)}
        </helix-text>

        <div className={prose.prose} data-prose>
          {await renderMdx(source)}
        </div>
      </article>

      <DocsRail>
        <PageOutline className={docsShell.docsRailTitle} entries={outline} />
      </DocsRail>
    </>
  )
}
