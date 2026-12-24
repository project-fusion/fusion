import { pages as cortexDocPages } from '@fusion.dev/cortex-docs'
import { pages as docPages, navigation } from '@fusion.dev/helix-docs'
import { findSitePage } from '@fusion.dev/insights'
import { LANDING } from '@/content/landing/landing'
import { getFamilies } from '../catalog/catalog'
import { INSIGHTS } from '../insights'

/*
 * Every page this site serves, in one module.
 *
 * **Nothing else enumerates routes.** The sitemap, `llms.txt` and the markdown
 * generator all read this, which is what makes `turbo run routes -- --check`
 * possible, and `turbo run routes -- --check` is what stops the markdown surface decaying into
 * a stale parallel site. That decay is the failure mode of every
 * documentation-for-models project that keeps two lists.
 *
 * **A route says how to get its document rather than holding one.** The three
 * kinds of page here have three different sources: a component page comes from
 * the manifest, a docs page from MDX in `@fusion.dev/helix-docs`, and a prose page from
 * a module in this app. Holding the text here would be a fourth copy of all
 * three and the one that goes stale.
 */

/** Where a route's markdown comes from, and what kind of page it is. */
export type RouteKind = 'component' | 'doc' | 'insight' | 'page'

export interface Route {
  /** One-line summary, for `llms.txt` and for a search result. */
  description: string
  kind: RouteKind
  /** Path as served, with a leading slash and no extension. */
  path: string
  /**
   * Relative importance, for the sitemap.
   *
   * 1 is the landing page and 0.3 the legal pages: what a reader came for
   * ranks above what the site is obliged to serve.
   */
  priority: number
  /** Grouping in `llms.txt`. */
  section: string
  title: string
}

/**
 * Prose pages, whose text lives in this app.
 *
 * Written out rather than discovered from the filesystem, because a route is a
 * promise and a file is not: a `page.tsx` under a route group that nothing
 * links to should not appear in a sitemap because it happens to exist.
 */
const PROSE: Route[] = [
  {
    /* The one route whose words are not written here. The landing page's copy
       module is the source for its title and its lede, and a second wording in
       this file would be exactly the drift the module exists to remove. The
       site's own name stays the title, because that is what a sitemap and a
       search result want and the page's headline is not it. */
    description: LANDING.lede,
    kind: 'page',
    path: '/',
    priority: 1,
    section: 'Fusion',
    title: 'Fusion Development Group',
  },
  {
    description: findSitePage('/company/thesis')?.description ?? '',
    kind: 'page',
    path: '/company/thesis',
    priority: 0.8,
    section: 'Fusion',
    title: 'Thesis',
  },
  {
    description: 'A smart, easy CMS for your website.',
    kind: 'page',
    path: '/folio',
    priority: 0.9,
    section: 'Folio',
    title: 'Folio',
  },
  {
    description: findSitePage('/folio/help')?.description ?? '',
    kind: 'page',
    path: '/folio/help',
    priority: 0.6,
    section: 'Folio',
    title: 'Folio Help',
  },
  {
    description: findSitePage('/folio/help/getting-started')?.description ?? '',
    kind: 'page',
    path: '/folio/help/getting-started',
    priority: 0.5,
    section: 'Folio',
    title: 'Getting Started',
  },
  {
    description: findSitePage('/folio/help/editing-and-publishing')?.description ?? '',
    kind: 'page',
    path: '/folio/help/editing-and-publishing',
    priority: 0.5,
    section: 'Folio',
    title: 'Editing and Publishing',
  },
  {
    description: findSitePage('/folio/help/inviting-your-team')?.description ?? '',
    kind: 'page',
    path: '/folio/help/inviting-your-team',
    priority: 0.5,
    section: 'Folio',
    title: 'Inviting Your Team',
  },
  {
    description: findSitePage('/folio/help/your-sites-address')?.description ?? '',
    kind: 'page',
    path: '/folio/help/your-sites-address',
    priority: 0.5,
    section: 'Folio',
    title: "Your Site's Address",
  },
  {
    description: findSitePage('/folio/help/connecting-your-store')?.description ?? '',
    kind: 'page',
    path: '/folio/help/connecting-your-store',
    priority: 0.5,
    section: 'Folio',
    title: 'Connecting Your Store',
  },
  {
    description: findSitePage('/folio/help/plans-and-billing')?.description ?? '',
    kind: 'page',
    path: '/folio/help/plans-and-billing',
    priority: 0.5,
    section: 'Folio',
    title: 'Plans and Billing',
  },
  {
    description: findSitePage('/folio/help/if-something-goes-wrong')?.description ?? '',
    kind: 'page',
    path: '/folio/help/if-something-goes-wrong',
    priority: 0.5,
    section: 'Folio',
    title: 'If Something Goes Wrong',
  },
  {
    description: findSitePage('/folio/help/getting-help')?.description ?? '',
    kind: 'page',
    path: '/folio/help/getting-help',
    priority: 0.5,
    section: 'Folio',
    title: 'Getting Help',
  },
  {
    description: 'The agent that shows its work. Use any model, and search what it said and did.',
    kind: 'page',
    path: '/hartley',
    priority: 0.9,
    section: 'Hartley',
    title: 'Hartley',
  },
  {
    description: 'Free, Site, and Team plans, and what each one includes.',
    kind: 'page',
    path: '/pricing',
    priority: 0.7,
    section: 'Fusion',
    title: 'Pricing',
  },
  {
    description: 'The services we offer, and what you have at the end of each.',
    kind: 'page',
    path: '/company/services',
    priority: 0.7,
    section: 'Fusion',
    title: 'Services',
  },
  {
    description: 'How to reach us.',
    kind: 'page',
    path: '/contact',
    priority: 0.5,
    section: 'Fusion',
    title: 'Contact',
  },
  {
    description: findSitePage('/company/security')?.description ?? '',
    kind: 'page',
    path: '/company/security',
    priority: 0.4,
    section: 'Fusion',
    title: 'Security',
  },
  {
    description: 'Whether each Fusion service is answering now, and its last 90 days.',
    kind: 'page',
    path: '/status',
    priority: 0.4,
    section: 'Fusion',
    title: 'Status',
  },
  /* The two legal pages, at a lower priority than anything a reader came for.
     Listed rather than omitted because `turbo run routes -- --check` holds every address the
     site serves, and an unlisted page is one a sitemap never names and nothing
     notices going missing. */
  {
    description: findSitePage('/legal/terms')?.description ?? '',
    kind: 'page',
    path: '/legal/terms',
    priority: 0.3,
    section: 'Fusion',
    title: 'Terms of Use',
  },
  {
    description: findSitePage('/legal/privacy')?.description ?? '',
    kind: 'page',
    path: '/legal/privacy',
    priority: 0.3,
    section: 'Fusion',
    title: 'Privacy',
  },
  {
    description: findSitePage('/legal/acceptable-use')?.description ?? '',
    kind: 'page',
    path: '/legal/acceptable-use',
    priority: 0.3,
    section: 'Fusion',
    title: 'Acceptable Use',
  },
  {
    description: 'Web components, charts, maps, and graphs for the products you build.',
    kind: 'page',
    path: '/helix',
    priority: 0.9,
    section: 'Helix',
    title: 'Helix',
  },
  {
    description: 'Install Helix, build a theme, and learn how it works.',
    kind: 'page',
    path: '/design/docs',
    priority: 0.9,
    section: 'Helix',
    title: 'Docs',
  },
  {
    description: 'Every Helix component, with its API and a live example.',
    kind: 'page',
    path: '/design/components',
    priority: 0.9,
    section: 'Helix',
    title: 'Components',
  },
  {
    description: 'Memory, provenance, and context for AI systems.',
    kind: 'page',
    path: '/cortex',
    priority: 0.9,
    section: 'Cortex',
    title: 'Cortex',
  },
  {
    description: 'The hosted version of Cortex: shared memory for your team and its agents.',
    kind: 'page',
    path: '/cortex/teams',
    priority: 0.8,
    section: 'Cortex',
    title: 'Cortex for Teams',
  },
  {
    description: 'Install Cortex, record notes, and trace each answer to where it came from.',
    kind: 'page',
    path: '/cortex/docs',
    priority: 0.8,
    section: 'Cortex',
    title: 'Cortex Docs',
  },
  {
    description:
      'Twelve animated backgrounds colored by your tokens, with controls for every parameter.',
    kind: 'page',
    path: '/design/aura',
    priority: 0.4,
    section: 'Helix',
    title: 'Aura',
  },
  {
    description: 'Interactive maps for your own product, drawn by MapLibre or Leaflet.',
    kind: 'page',
    path: '/maps',
    priority: 0.5,
    section: 'Helix',
    title: 'Maps',
  },
  {
    description: 'Interactive graphs in 2D and 3D, drawn by Sigma.js, cosmos.gl, or three.js.',
    kind: 'page',
    path: '/design/graph',
    priority: 0.5,
    section: 'Helix',
    title: 'Graph',
  },
  {
    description:
      'Edit the source of any Helix component example and see the result beside it. Link to an example with `?e=<family>.<example>`.',
    kind: 'page',
    path: '/design/sandbox',
    priority: 0.5,
    section: 'Helix',
    title: 'Sandbox',
  },
  {
    description:
      'Enter your brand color and get a full palette. Helix measures the contrast of each pair it solves.',
    kind: 'page',
    path: '/design/theme',
    priority: 0.6,
    section: 'Helix',
    title: 'Theme Builder',
  },
]

/** Every component family, from the manifest. */
const components = (): Route[] =>
  getFamilies().map((family) => ({
    description: family.summary,
    kind: 'component' as const,
    path: `/design/components/${family.slug}`,
    priority: 0.7,
    section: 'Helix components',
    title: family.label,
  }))

/** Every documentation page, from `@fusion.dev/helix-docs`. */
const docs = (): Route[] => {
  const order = new Map(
    navigation().flatMap((section, index) =>
      section.pages.flatMap((page) => [
        [page.slug, index] as const,
        ...page.children.map((child) => [child.slug, index] as const),
      ]),
    ),
  )
  return docPages.map((page) => ({
    description: page.description,
    kind: 'doc' as const,
    path: `/design/docs/${page.slug}`,
    priority: order.get(page.slug) === 0 ? 0.8 : 0.6,
    section: `Helix docs: ${page.section}`,
    title: page.title,
  }))
}

/** Every page of Cortex's docs, from `@fusion.dev/cortex-docs`. */
const cortexDocs = (): Route[] =>
  cortexDocPages.map((page) => ({
    description: page.description,
    kind: 'doc' as const,
    path: `/cortex/docs/${page.slug}`,
    priority: page.section === 'Overview' ? 0.7 : 0.5,
    section: `Cortex docs: ${page.section}`,
    title: page.title,
  }))

/** Every published insight. */
const insights = (): Route[] => [
  {
    description: 'Articles on what we are building and why.',
    kind: 'page',
    path: '/insights',
    priority: 0.6,
    section: 'Insights',
    title: 'Insights',
  },
  ...INSIGHTS.map((insight) => ({
    description: insight.summary,
    kind: 'insight' as const,
    path: `/insights/${insight.slug}`,
    priority: 0.5,
    section: 'Insights',
    title: insight.title,
  })),
]

/**
 * Every route, in the order `llms.txt` lists them.
 *
 * Computed rather than a constant, because two thirds of it comes from
 * generated sources: a family added to the library and a page added to
 * `@fusion.dev/helix-docs` both appear here without anyone editing this file, which is
 * the only arrangement under which the two can not drift apart.
 */
export const routes = (): Route[] => [
  ...PROSE,
  ...docs(),
  ...cortexDocs(),
  ...components(),
  ...insights(),
]

/** The route at a given path, if this site serves one. */
export const findRoute = (path: string): Route | undefined =>
  routes().find((route) => route.path === path)

/** Routes grouped by section, in first-seen order, for `llms.txt`. */
export const routeSections = (): Array<{ routes: Route[]; section: string }> => {
  const grouped = new Map<string, Route[]>()
  for (const route of routes()) {
    grouped.set(route.section, [...(grouped.get(route.section) ?? []), route])
  }
  return [...grouped.entries()].map(([section, entries]) => ({ routes: entries, section }))
}
