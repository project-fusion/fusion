'use client'

import type { HelixAppHeader, HelixMegamenu } from '@fusion.dev/helix'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { PreferencesDrawer } from '@/components/preferences/preferences'
import { hasMark, ProductMark } from '@/components/product-mark/product-mark'
import { useAccount } from '@/components/site-account/site-account'
import { type Account, AccountButton, AccountRows } from '@/components/site-account/site-account-ui'
import { type Findable, SiteFind } from '@/components/site-find/site-find'
import { Wordmark } from '@/components/wordmark/wordmark'
import { GROUPS, PRODUCTS, showsState, stateAppearance } from '@/content/products/products'
import { MAILTO } from '@/utils/site/site'
import styles from './site-nav.module.css'

/** The id of the box under the bar that each page's strands go quiet behind. */
export const MASTHEAD_QUIET = 'masthead-quiet'

/** A link in a menu. */
interface MenuLink {
  /**
   * In the drawer alone, where the bar shows the same place as an icon: the
   * icon goes at the width the drawer's button comes, so there is always one.
   */
  drawerOnly?: true
  href: string
  label: string
}

/** A menu of plain links, in two short columns. */
interface LinkMenu {
  groups: readonly { items: readonly MenuLink[]; title: string }[]
  label: string
}

const DEVELOPERS: LinkMenu = {
  groups: [
    {
      items: [
        { href: '/design/docs', label: 'Helix Docs' },
        { href: '/design/components', label: 'Components' },
        { href: '/cortex/docs', label: 'Cortex Docs' },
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
        { href: '/folio/help', label: 'Folio Help' },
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

const PRODUCTS_LABEL = 'Products'

/**
 * The top level after Products, for the bar and the drawer alike: Products,
 * Developers, Services, Resources and Pricing (the owner, December 22, 2026).
 */
const SECTIONS: readonly (LinkMenu | MenuLink)[] = [
  DEVELOPERS,
  { href: '/company/services', label: 'Services' },
  RESOURCES,
  { href: '/pricing', label: 'Pricing' },
]

/**
 * The products in their two columns, for the bar's panel and the drawer alike.
 * Each is a link to its page with its mark, its state where it is not
 * released, and its line.
 *
 * **Each column is a list labeled by its name**, so a screen reader announces
 * "Open Source, list, 3 items".
 */
function ProductGroups({
  compact = false,
  pathname,
}: {
  /** The drawer's form: no line under the name. */
  compact?: boolean
  pathname: string
}) {
  return (
    <>
      {GROUPS.map((group) => {
        const label = `${compact ? 'drawer' : 'panel'}-${group.id}`
        /* The drawer's own row already says Products, right above. */
        const said = compact && group.title === PRODUCTS_LABEL
        return (
          <div className={styles.group} key={group.id}>
            {/* A label, and not a heading: the panel sits ahead of every
                page's `h1` (round 19). */}
            {!said && (
              <p className={styles.groupName} id={label}>
                {group.title}
              </p>
            )}
            <ul
              aria-label={said ? group.title : undefined}
              aria-labelledby={said ? undefined : label}
              className={styles.list}
            >
              {PRODUCTS.filter((product) => product.group === group.id).map((product) => (
                <li className={styles.product} key={product.href}>
                  <Link
                    aria-current={pathname === product.href ? 'page' : undefined}
                    className={styles.productLink}
                    href={product.href}
                  >
                    {hasMark(product.mark) && <ProductMark id={product.mark} size={32} />}
                    <strong>
                      {product.name}
                      {showsState(product.state) && (
                        <helix-tag data-density="sm" tone={stateAppearance(product.state)}>
                          {product.state}
                        </helix-tag>
                      )}
                    </strong>
                    {!compact && <span>{product.summary}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </>
  )
}

/** A menu's links in their columns, each column a list labeled by its name. */
function LinkGroups({
  compact = false,
  menu,
  pathname,
}: {
  compact?: boolean
  menu: LinkMenu
  pathname: string
}) {
  return (
    <>
      {menu.groups.map((group) => {
        const label = `${compact ? 'drawer' : 'panel'}-${group.title.toLowerCase()}`
        return (
          <div className={styles.group} key={group.title}>
            <p className={styles.groupName} id={label}>
              {group.title}
            </p>
            <ul aria-labelledby={label} className={`${styles.list} ${styles.links}`}>
              {group.items
                .filter((item) => compact || !item.drawerOnly)
                .map((item) => (
                  <li key={item.href}>
                    {item.href.startsWith('https:') ? (
                      <a href={item.href} rel="noreferrer" target="_blank">
                        {item.label}
                      </a>
                    ) : (
                      <Link
                        aria-current={pathname === item.href ? 'page' : undefined}
                        href={item.href}
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        )
      })}
    </>
  )
}

/** A top-level row of the drawer that opens in place. */
function DrawerMenu({ children, label }: { children: ReactNode; label: string }) {
  return (
    <li>
      <helix-accordion>
        <helix-accordion-item>
          <span slot="summary">{label}</span>
          {children}
        </helix-accordion-item>
      </helix-accordion>
    </li>
  )
}

/**
 * The site's destinations in a drawer, wherever a header has no room for them.
 */
export function SiteMenu({
  account: given,
  onOpenChange,
  onPreferences,
  open,
  path,
  placement = 'end',
}: {
  /** The account, where the bar already asks after it; the tools' menus ask for their own. */
  account?: Account
  onOpenChange: (open: boolean) => void
  /**
   * Opens the preferences drawer, where the bar has no room to show its own
   * control.
   *
   * The panel closes first. Two drawers open at once is two scrims and two
   * things to dismiss, and the second arrives over the first from the same edge,
   * which reads as the panel having changed rather than as a new surface.
   */
  onPreferences?: () => void
  open: boolean
  /** The page the tree marks current, where it is not the address. */
  path?: string | undefined
  /**
   * Which edge it arrives from, because a drawer comes from where it was
   * opened. The site's Menu sits at the end of the bar and its panel arrives
   * from the end; the tools put theirs ahead of the wordmark, so theirs arrives
   * from the start. A panel flying in from the opposite edge to the button that
   * summoned it reads as a second, unrelated thing appearing.
   */
  placement?: 'end' | 'start'
}) {
  const address = usePathname()
  const pathname = path ?? address
  const own = useAccount()
  const account = given ?? own

  return (
    <helix-drawer
      class={styles.siteDrawer}
      dismissible
      label="Site navigation"
      onhelix-before-close={() => onOpenChange(false)}
      onhelix-before-open={() => {
        account.ask()
        onOpenChange(true)
      }}
      open={open}
      placement={placement}
    >
      <span slot="header">
        <Wordmark />
      </span>
      <div className={styles.navMenu}>
        {/* **The account first** (the owner, December 17, 2026): Sign In, or
            the person and the account's ways into the app, above the
            products. */}
        <AccountRows account={account} />
        {/* **The bar's five, in the bar's order.** The three menus open in
            place, so the whole top level is on the first screen of a phone. */}
        <ul className={styles.sections}>
          <DrawerMenu label={PRODUCTS_LABEL}>
            <div className={styles.drawerProducts}>
              <ProductGroups compact pathname={pathname} />
            </div>
          </DrawerMenu>
          {SECTIONS.map((section) =>
            'groups' in section ? (
              <DrawerMenu key={section.label} label={section.label}>
                <div className={styles.drawerLinks}>
                  <LinkGroups compact menu={section} pathname={pathname} />
                </div>
              </DrawerMenu>
            ) : (
              <li key={section.href}>
                <Link
                  aria-current={pathname === section.href ? 'page' : undefined}
                  href={section.href}
                >
                  {section.label}
                </Link>
              </li>
            ),
          )}
        </ul>
        {/* **What the bar drops on a narrow screen, picked up here**, so the
            bar carries the wordmark and one way in. The source on GitHub is
            under Developers. */}
        {onPreferences && (
          <button className={styles.navExtra} onClick={onPreferences} type="button">
            <helix-icon name="gear"></helix-icon>
            Preferences
          </button>
        )}
      </div>
      {/* **The two actions, pinned under the list**, so they are on the
          first screen however long the list grows. */}
      <helix-flex class={styles.navActions} direction="column" gap="sm" slot="footer">
        <a
          className={styles.navAction}
          data-button="solid"
          data-button-tone="primary"
          data-density="lg"
          href={MAILTO}
        >
          Get in Touch
        </a>
      </helix-flex>
    </helix-drawer>
  )
}

/**
 * Site navigation: the sections, centered in the masthead.
 */
export function SiteNav({
  findable = [],
  path,
}: {
  findable?: Findable[]
  /**
   * The page the masthead marks current, where it is not the address. Only the
   * loading stand-ins pass one: each is drawn at `/stand-ins/…`, which no item
   * holds, and the masthead a reader sees while a page loads is already marking
   * the page on its way.
   */
  path?: string | undefined
}) {
  const address = usePathname()
  const pathname = path ?? address
  const [open, setOpen] = useState(false)
  const account = useAccount()

  const [prefsOpen, setPrefsOpen] = useState(false)
  /* The panel that is down, or none. The element itself and never a flag,
     because the sheet has to measure the one that opened and a product's panel
     is one of several. */
  const [openPanel, setOpenPanel] = useState<HelixMegamenu | null>(null)
  /* A panel handing over to the next opens the next first, so closing clears
     only its own. */
  const panel = {
    'onhelix-before-close': (event: { currentTarget: unknown }) => {
      const closing = event.currentTarget
      setOpenPanel((current) => (current === closing ? null : current))
    },
    'onhelix-before-open': (event: { currentTarget: unknown }) =>
      setOpenPanel(event.currentTarget as HelixMegamenu),
  }
  const headerRef = useRef<HelixAppHeader>(null)

  /* Whether the bar has something under it, read off the bar rather than
     computed again.
   *
   * `AppHeader` already decides this, with a band around the threshold so a
   * page that rubber-bands does not flicker, and it carries the answer as the
   * custom state `scrolled`, announcing each crossing. A second scroll listener
   * here would be a second opinion on the same question and would eventually
   * disagree with the first. */
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const header = headerRef.current
    if (!header) {
      return
    }
    /* **The header says so, rather than being watched.** An attribute the
       element writes onto itself is markup the server never sent, so reading a
       `data-scrolled` with a `MutationObserver` costs every server-rendered
       consumer a hydration error. The threshold is a custom state, which is not
       in the DOM and so cannot be observed, and the header announces crossings
       instead.

       `scrolled` for the state it is already in, since a listener only hears
       the next change and a reload part-way down the page has already crossed.

       **Read once the header is defined**, which on a cold load is after this
       runs. Until then it has no `scrolled` to read, and it says nothing of
       the position it starts at. A page scrolled while it loaded, or reloaded
       part-way down, kept a bar with no glass under it, and its text ran
       through the wordmark until the page went back to its top. */
    let mounted = true
    void customElements.whenDefined('helix-app-header').then(() => {
      if (mounted) {
        setScrolled(header.scrolled)
      }
    })
    const hear = (event: Event) => {
      setScrolled((event as CustomEvent<{ scrolled: boolean }>).detail.scrolled)
    }
    header.addEventListener('helix-scrolled', hear)
    return () => {
      mounted = false
      header.removeEventListener('helix-scrolled', hear)
    }
  }, [])

  /* **The sheet stays the bar's height.** It grew to the bottom of an open
     panel while the panel was a band across the page; the Products panel
     floats now (December 13, 2026) and draws its own glass, so the sheet only
     lights while it is open. */

  const within = (href: string) => pathname === href || pathname.startsWith(`${href}/`)

  /* Gallery heroes and the scale candidate run up behind the masthead, so the
     bar has nothing to separate itself from until the page moves. Component
     pages under `/design` keep a white top. */
  /* The landing page joins these because its hero draws an aura, and a bar with
     a fill of its own would cut a strip of flat background across the top of
     the light. `transparent` takes the fill back once anything scrolls under
     it, which is the state a hero is guaranteed not to still be in. */
  const onHero =
    pathname === '/' || pathname === '/helix' || pathname === '/cortex' || pathname === '/insights'

  return (
    <>
      {/* **Where the strands go quiet, at the top of the page under the bar.**
          Over a hero the bar is clear, and a bright ridge of the light crossed
          its end: "Menu" measured 2.86:1 at its tenth percentile at 390 in
          dark. Each page's strands name this box in `quiet`, which dims the
          light behind it to a glow that eases back below the bar. A box of its
          own rather than the bar, because the bar is sticky and the strands
          measure where a quiet element sits on the page: this one stays at the
          top. */}
      <div aria-hidden="true" className={styles.navQuiet} id={MASTHEAD_QUIET} />

      {/* The one glass, under both the bar and the panel.

          Always rendered and lit by an attribute rather than mounted on demand:
          unmounted, it would vanish on the frame the panel began collapsing,
          because nothing transitions out of the DOM. */}
      <div className={styles.navGlass} data-lit={scrolled || openPanel ? '' : undefined} />

      <helix-app-header
        /* Describes the page it is over, and nothing more. The sheet under it
         * does the painting in both states, so this no longer decides whether
         * the bar has glass: the hooks in `site.css` hold it clear at all
         * times. Kept because it is still true, and because the day the sheet
         * goes away this is what the bar falls back to. */
        material={onHero ? 'transparent' : undefined}
        ref={headerRef}
        sticky
      >
        <a data-link="quiet" href="/" slot="start">
          <Wordmark />
        </a>

        <helix-navigation class={styles.wideOnly} label="Sections">
          {/* **Each menu hangs under its own word** (the owner, December 22,
              2026). The trigger is the megamenu's own button, named by
              `label`, because none of the three has a page of its own; it
              shows as current when a link in the panel is the page.
              `suppressHydrationWarning`, because the element writes
              `data-narrow` onto its own host as it watches the viewport,
              which React would otherwise find on the server's HTML. */}
          <helix-megamenu
            class={styles.navPanel}
            label={PRODUCTS_LABEL}
            suppressHydrationWarning
            {...panel}
          >
            <div className={`${styles.columns} ${styles.products}`}>
              <ProductGroups pathname={pathname} />
            </div>
          </helix-megamenu>
          {SECTIONS.map((section) =>
            'groups' in section ? (
              <helix-megamenu
                class={styles.navPanel}
                key={section.label}
                label={section.label}
                suppressHydrationWarning
                {...panel}
              >
                <div className={`${styles.columns} ${styles.linkMenu}`}>
                  <LinkGroups menu={section} pathname={pathname} />
                </div>
              </helix-megamenu>
            ) : (
              <Link
                aria-current={within(section.href) ? 'page' : undefined}
                href={section.href}
                key={section.href}
              >
                {section.label}
              </Link>
            ),
          )}
        </helix-navigation>

        {/* The trigger and the palette both, from the one component the
            workbench renders too. Hidden on a narrow screen, where there is no
            keyboard to press the shortcut with and the drawer is the way
            through. */}
        <div slot="end">
          <SiteFind findable={findable} />
        </div>

        {/* **Between the search and the preferences, and an anchor.** The two
            controls either side are `helix-icon-button`, which is a `button`
            and takes no `href`; `data-icon-link` is the recipe that gives a
            real link the same size and weight. Not hidden on a narrow screen
            the way the search is: the search needs a keyboard and this needs a
            tap. */}
        <helix-tooltip
          class={styles.wideOnly}
          content="Source on GitHub"
          placement="bottom"
          slot="end"
        >
          <a
            aria-label="Fusion source on GitHub"
            data-icon-link
            href="https://github.com/project-fusion"
            rel="noreferrer"
            target="_blank"
          >
            <helix-icon name="github-logo"></helix-icon>
          </a>
        </helix-tooltip>

        <helix-tooltip class={styles.wideOnly} content="Preferences" placement="bottom" slot="end">
          <helix-icon-button label="Preferences" onClick={() => setPrefsOpen(true)}>
            <helix-icon name="gear"></helix-icon>
          </helix-icon-button>
        </helix-tooltip>

        {/* **The account, as the last thing on the bar** before the menu
            (owner item 22, December 16, 2026): the sign-in glyph, or the
            person, whose menu leads into the app. The app is reached from
            here and never marketed (launch plan D8). On a phone it heads the
            drawer. */}
        <AccountButton account={account} className={styles.wideOnly} />

        <helix-button
          class={styles.narrowOnly}
          emphasis="ghost"
          onClick={() => setOpen(true)}
          onPointerDown={account.ask}
          onPointerEnter={account.ask}
          slot="end"
        >
          Menu
        </helix-button>
      </helix-app-header>

      <PreferencesDrawer onOpenChange={setPrefsOpen} open={prefsOpen} />

      <SiteMenu
        account={account}
        onOpenChange={setOpen}
        onPreferences={() => {
          setOpen(false)
          setPrefsOpen(true)
        }}
        open={open}
        path={path}
      />
    </>
  )
}
