import { MdxPage, mdxPageMetadata } from '@/components/mdx-page/mdx-page'

/**
 * Announcements, which belong to neither `/legal` nor `/company`.
 *
 * Left-aligned on the reading column with its kicker, like every other document
 * on the site. Centered over a left-aligned body, the head and the text had two
 * different axes.
 */
export const dynamicParams = false

export function generateMetadata() {
  return mdxPageMetadata('/announcements')
}

export default function Page() {
  return <MdxPage path="/announcements" shape={{}} />
}
