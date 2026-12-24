import { findSitePage } from '@fusion.dev/insights'
import type { DocsIndexSection } from '@/components/docs-index/docs-index'
import type { PageCopy } from '../copy/copy'
import type { NavSection } from '../helix-nav/helix-nav'

/** Where Folio's docs are. The app opens this address, and each page's, from Help. */
export const FOLIO_DOCS = '/folio/docs'

/**
 * Folio's docs, by section, in the order of the sidebar.
 *
 * **The one list of them.** The routes, the sidebar, the index, its Markdown
 * copy, and the site's search read it, and each page's title and line come from
 * its own MDX. Keep an address that is here: the app links to it.
 */
const SECTIONS = [
  {
    pages: [
      'getting-started',
      'editing-and-publishing',
      'your-sites-address',
      'connecting-your-store',
    ],
    title: 'Your Site',
  },
  { pages: ['inviting-your-team', 'plans-and-billing'], title: 'Your Workspace' },
  { pages: ['if-something-goes-wrong', 'getting-help'], title: 'Help' },
]

/** The sections, each page with its address, its title, and its line. */
export const folioDocs = (): DocsIndexSection[] =>
  SECTIONS.map(({ pages, title }) => ({
    pages: pages.map((slug) => {
      const href = `${FOLIO_DOCS}/${slug}`
      const page = findSitePage(href)
      return { description: page?.description ?? '', href, title: page?.title ?? '' }
    }),
    title,
  }))

/** The sidebar for every page under `/folio/docs`, the index first. */
export const folioNavigation = (): NavSection[] => [
  { entries: [{ href: FOLIO_DOCS, label: 'All docs' }], title: 'Folio' },
  ...folioDocs().map(({ pages, title }) => ({
    entries: pages.map((page) => ({ href: page.href, label: page.title })),
    title,
  })),
]

/** The index, as the document its `.md` serves: each page is a link there too. */
export const folioDocsCopy = (): PageCopy => ({
  blocks: folioDocs().map(({ pages, title }) => ({
    items: pages.map((page) => ({
      body: page.description,
      name: `[${page.title}](${page.href})`,
    })),
    title,
  })),
  lede: 'How to start, edit, publish, and share a site with Folio, and where to get help.',
  source: 'the list of Folio docs, which the page also renders from',
  title: 'Folio Docs',
})
