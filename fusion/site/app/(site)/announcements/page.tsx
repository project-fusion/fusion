import { MdxPage, mdxPageMetadata } from '@/components/mdx-page/mdx-page'

/**
 * Announcements, which belong to neither `/legal` nor `/company`.
 *
 * Left-aligned on the reading column with its kicker, like every other document
 * on the site. Centered over a left-aligned body, the head and the text had two
 * different axes.
 */
const NEXT = [
  { body: 'Components, themes, and documentation.', href: '/design', name: 'Helix' },
  {
    body: 'An audit, a design system sprint, or a build.',
    href: '/company/services',
    name: 'Services',
  },
  { body: 'The arguments behind what we build.', href: '/insights', name: 'Insights' },
]

export const dynamicParams = false

export function generateMetadata() {
  return mdxPageMetadata('/announcements')
}

export default function Page() {
  return <MdxPage path="/announcements" shape={{ next: NEXT }} />
}
