import { sections } from '@fusion.dev/cortex-docs'
import type { NavSection } from '@/content/helix-nav/helix-nav'

/**
 * The sidebar for every page under `/agents/docs`, from `@fusion.dev/cortex-docs`.
 *
 * The registry's sections in its own order, each page under the section it
 * names, with the index first so a reader can always get back to the list.
 */
export const cortexNavigation = (): NavSection[] => [
  { entries: [{ href: '/agents/docs', label: 'All docs' }], title: 'Cortex' },
  ...sections().map((section) => ({
    entries: section.pages.map((page) => ({
      href: `/agents/docs/${page.slug}`,
      label: page.title,
    })),
    title: section.section,
  })),
]
