import { MdxPage, mdxPageMetadata, type PageShape } from '@/components/mdx-page/mdx-page'

/**
 * What the company is, beside what it sells.
 *
 * `/company/services` is a route of its own: it carries offers and a closing
 * action, which is more than a shape here can describe.
 */
const PAGES: Record<string, PageShape> = {
  security: { outline: true, reference: true },
  thesis: {
    hero: true,
    next: [
      { body: 'The design system.', href: '/design', name: 'Helix' },
      { body: 'Memory and provenance for AI.', href: '/cortex', name: 'Cortex' },
      {
        body: 'Work with the people who built both.',
        href: '/company/services',
        name: 'Services',
      },
    ],
  },
}

export const dynamicParams = false

export function generateStaticParams() {
  return Object.keys(PAGES).map((page) => ({ page }))
}

export async function generateMetadata({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params
  return mdxPageMetadata(`/company/${page}`)
}

export default async function Page({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params
  return <MdxPage path={`/company/${page}`} shape={PAGES[page] ?? {}} />
}
