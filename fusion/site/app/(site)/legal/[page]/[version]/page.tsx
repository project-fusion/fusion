import { findSitePage, sitePages } from '@fusion.dev/insights'
import type { Metadata } from 'next'
import Link from 'next/link'
import { MdxPage, mdxPageMetadata } from '@/components/mdx-page/mdx-page'
import { formatDate } from '@/content/insights'

/**
 * An earlier version of a legal page, kept at its own dated address.
 *
 * **A file is the whole of it.** To replace a legal page, copy the text it
 * leaves to `content/<page>-<date>.mdx` in `@fusion.dev/insights`, with the date
 * as `updated` and `/legal/<page>/<date>` as `path`, and link it from the
 * current page. This route finds it by its address.
 *
 * **Absent from the route registry on purpose.** The registry feeds the
 * sitemap, `llms.txt`, and the site's search, and each of those should lead to
 * the rules in force.
 */
const EARLIER = /^\/legal\/([^/]+)\/(\d{4}-\d{2}-\d{2})$/

interface Params {
  page: string
  version: string
}

export const dynamicParams = false

export function generateStaticParams(): Params[] {
  return sitePages.flatMap(({ path }) => {
    const [, page, version] = EARLIER.exec(path) ?? []
    return page && version ? [{ page, version }] : []
  })
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { page, version } = await params
  const path = `/legal/${page}/${version}`
  const title = `${findSitePage(path)?.title ?? ''}, ${formatDate(version)}`
  return { ...mdxPageMetadata(path), robots: { index: false }, title }
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { page, version } = await params
  const current = findSitePage(`/legal/${page}`)
  return (
    <MdxPage
      path={`/legal/${page}/${version}`}
      shape={{
        meta: (
          <helix-flex direction="column" gap="sm">
            <helix-text emphasis="muted" scale="caption">
              Last updated {formatDate(version)}
            </helix-text>
            <helix-text as="p" data-prose="">
              <strong>This version has been replaced.</strong> Read the current page:{' '}
              <Link href={`/legal/${page}`}>{current?.title}</Link>.
            </helix-text>
          </helix-flex>
        ),
        outline: true,
        reference: true,
      }}
    />
  )
}
