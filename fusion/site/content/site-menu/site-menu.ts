/** A link in a menu. */
export interface MenuLink {
  /**
   * In the drawer alone, where the bar shows the same place as an icon: the
   * icon goes at the width the drawer's button comes, so there is always one.
   */
  drawerOnly?: true
  href: string
  label: string
}

/** A menu of plain links, in two short columns. */
export interface LinkMenu {
  /** The places it holds besides its links, each with the pages under it. */
  covers?: readonly string[]
  groups: readonly { items: readonly MenuLink[]; title: string }[]
  label: string
}

const DEVELOPERS: LinkMenu = {
  /* A reader inside the docs, or at a component reached from them, is still in
     this section. */
  covers: ['/design/docs', '/design/components', '/cortex/docs', '/folio/docs'],
  groups: [
    {
      items: [
        { href: '/design/docs', label: 'Helix Docs' },
        { href: '/cortex/docs', label: 'Cortex Docs' },
        { href: '/folio/docs', label: 'Folio Docs' },
      ],
      title: 'Docs',
    },
    {
      items: [
        { href: '/design/sandbox', label: 'Sandbox' },
        { href: '/design/theme', label: 'Theme Builder' },
        { drawerOnly: true, href: 'https://github.com/project-fusion', label: 'GitHub' },
      ],
      title: 'Tools',
    },
  ],
  label: 'Developers',
}

const RESOURCES: LinkMenu = {
  groups: [
    {
      items: [
        { href: '/insights', label: 'Insights' },
        { href: '/announcements', label: 'Announcements' },
        { href: '/company/thesis', label: 'Thesis' },
      ],
      title: 'Reading',
    },
    {
      items: [
        { href: '/company/security', label: 'Security' },
        { href: '/status', label: 'Status' },
        { href: '/contact', label: 'Contact' },
      ],
      title: 'Company',
    },
  ],
  label: 'Resources',
}

/**
 * The top level after Products, for the bar and the drawer alike: Products,
 * Developers, Services, Resources and Pricing (the owner, December 22, 2026).
 */
export const SECTIONS: readonly (LinkMenu | MenuLink)[] = [
  DEVELOPERS,
  { href: '/company/services', label: 'Services' },
  RESOURCES,
  { href: '/pricing', label: 'Pricing' },
]

/** Whether a page is in one of the places a menu holds besides its links. */
export const isCovered = (menu: LinkMenu, pathname: string): boolean =>
  (menu.covers ?? []).some((place) => pathname === place || pathname.startsWith(`${place}/`))
