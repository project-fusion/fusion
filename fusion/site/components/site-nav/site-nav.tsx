'use client'

import type { HelixAppHeader, HelixMegamenu } from '@fusion.dev/helix'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { PreferencesDrawer } from '@/components/preferences/preferences'
import { hasMark, ProductMark } from '@/components/product-mark/product-mark'
import { useAccount } from '@/components/site-account/site-account'
import { type Account, AccountButton, AccountRows } from '@/components/site-account/site-account-ui'
import { type Findable, SiteFind } from '@/components/site-find/site-find'
import { Wordmark } from '@/components/wordmark/wordmark'
import { CONVERSATION } from '@/content/hartley/hartley'
import { GROUPS, PRODUCTS, showsState, stateAppearance } from '@/content/products/products'
import { MAILTO } from '@/utils/site/site'
import styles from './site-nav.module.css'

/** The id of the box under the bar that each page's strands go quiet behind. */
export const MASTHEAD_QUIET = 'masthead-quiet'

/**
 * The site's other sections, beside the Products panel.
 */
const SECTIONS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/company/services', label: 'Services' },
  { href: '/insights', label: 'Insights' },
]

/**
 * The top level, with every destination in it exactly once.
 */
export const DESTINATIONS = [
  ...PRODUCTS.map((product) => ({ href: product.href, label: product.name })),
  ...SECTIONS,
]

/**
 * The products on their two sides, Developer Tools and Apps, for the bar's panel and
 * the drawer alike. Each is a link to its page with its mark, its state where
 * it is not released, and its line; its places sit under it as quiet links.
 *
 * **Each side is a list labeled by its name**, so a screen reader announces
 * "Developer Tools, list, 3 items", and a place link such as "Docs" has its product
 * as context in the same list item.
 *
 * **Built for a second column later.** The places are data on each product
 * (`places` in `products.ts`), read here in one spot. A panel that shows the
 * pointed-at product's places in a column of their own beside these lists
 * reads the same array and adds a component; nothing here is rewritten.
 */
function ProductGroups({
  compact = false,
  pathname,
  size,
}: {
  /** The drawer's form: no line under the name, so the sections below arrive within a screen. */
  compact?: boolean
  pathname: string
  size: number
}) {
  return (
    <>
      {GROUPS.map((group) => {
        const label = `${compact ? 'drawer' : 'panel'}-${group.id}`
        return (
          <div className={styles.group} key={group.id}>
            {/* A label, and not a heading: the panel sits ahead of every
                page's `h1` (round 19). */}
            <p className={styles.groupName} id={label}>
              {group.title}
            </p>
            <ul aria-labelledby={label} className={styles.list}>
              {PRODUCTS.filter((product) => product.group === group.id).map((product) => (
                <li
                  className={styles.product}
                  key={product.href}
                  style={{ '--mark-size': `${size}px` } as CSSProperties}
                >
                  <Link
                    aria-current={pathname === product.href ? 'page' : undefined}
                    className={styles.productLink}
                    href={product.href}
                  >
                    {hasMark(product.mark) && <ProductMark id={product.mark} size={size} />}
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
                  {(product.places.length > 0 || product.part) && (
                    <div className={styles.places}>
                      {product.places.map((place) => (
                        <Link
                          aria-current={pathname === place.href ? 'page' : undefined}
                          href={place.href}
                          key={place.href}
                        >
                          {place.title}
                        </Link>
                      ))}
                      {/* In the row with the places, with its state. */}
                      {product.part && (
                        <Link className={styles.part} href={product.part.href}>
                          {product.part.title}
                          <helix-tag data-density="sm" tone={stateAppearance(product.part.state)}>
                            {product.part.state}
                          </helix-tag>
                        </Link>
                      )}
                    </div>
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

/**
 * The featured card, the panel's third column: one link, to Hartley's page,
 * and the one thing that page shows. **It does not repeat Hartley's row**: no
 * mark, tag or line of its own, and it opens the product's page, never an
 * email.
 *
 * **The session the hero shows, cropped to its two runs of steps at the
 * app's own size**, so the card shows the work its title names. Both modes are in the page and one is
 * shown, as `AppShot` does it. **The file as it is, `unoptimized`**, at an
 * address the home page's picture of the same session does not use: sharing
 * one put a larger copy in the cache, which the home page then drew from. No
 * description of its own: the link's text
 * says what it is, and a reader would hear the same thing twice.
 */
function Featured() {
  const source = (mode: string) => `/media/hartley/${CONVERSATION.name}-${mode}.webp`
  return (
    <Link className={styles.featured} href="/hartley">
      <span aria-hidden="true" className={styles.featuredShot}>
        {/* Its two runs of steps, the finding and the fix, each cut at its
            own edges so no line in either is cut off. */}
        {[498, 818].map((top) => (
          <span
            className={styles.featuredWindow}
            key={top}
            style={{ '--shot-top': `${top}px` } as CSSProperties}
          >
            {(['light', 'dark'] as const).map((mode) => (
              <Image
                alt=""
                className={styles[mode]}
                height={CONVERSATION.height}
                key={mode}
                loading="lazy"
                src={source(mode)}
                unoptimized
                width={CONVERSATION.width}
              />
            ))}
          </span>
        ))}
      </span>
      <strong>
        See Hartley at Work{' '}
        <span aria-hidden="true" className={styles.featuredArrow}>
          →
        </span>
      </strong>
      <span>It finds and fixes a bug in a cart total.</span>
    </Link>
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
        {/* **Products, as the bar's panel has them**: the two sides, each
            product a link to its page with its mark, its state where it is
            not released, and its places under it. A list and not the tree's
            branches, so a product and its places read as one, as in the panel. */}
        <ProductGroups compact pathname={pathname} size={32} />
        {/* The sections, as plain links on the products' edge. A tree of
            three flat rows announced itself as a tree, kept Services and
            Insights behind arrow keys, and started on an edge nothing above
            it used. */}
        <ul className={styles.sections}>
          {SECTIONS.map((section) => (
            <li key={section.href}>
              <Link
                aria-current={pathname === section.href ? 'page' : undefined}
                href={section.href}
              >
                {section.label}
              </Link>
            </li>
          ))}
        </ul>
        {/*
         * *What the bar drops on a narrow screen, picked up here.**
         *             The masthead had a wordmark, a repository mark, a preferences button
         *             and a Menu on a 390px line, which is four targets and a logo in 342
         *             usable pixels. The two that are not navigation move into the panel
         *             the Menu already opens, so the bar carries the wordmark and one way
         *             in.
         */}
        {onPreferences && (
          <helix-flex class={styles.navExtras} direction="column" gap="2xs">
            <button className={styles.navExtra} onClick={onPreferences} type="button">
              <helix-icon name="gear"></helix-icon>
              Preferences
            </button>
            <a
              className={styles.navExtra}
              href="https://github.com/project-fusion"
              rel="noreferrer"
              target="_blank"
            >
              <helix-icon name="github-logo"></helix-icon>
              Source on GitHub
            </a>
          </helix-flex>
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
       the next change and a reload part-way down the page has already crossed. */
    setScrolled(header.scrolled)
    const hear = (event: Event) => {
      setScrolled((event as CustomEvent<{ scrolled: boolean }>).detail.scrolled)
    }
    header.addEventListener('helix-scrolled', hear)
    return () => header.removeEventListener('helix-scrolled', hear)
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
          {/* **One Products panel, a column for each product** (launch plan
              D9, December 11, 2026). The trigger is the megamenu's own
              button, named by `label`, because "Products" has no page of its
              own; it shows as current when a link in the panel is the page.
              `suppressHydrationWarning`, because the element writes
              `data-narrow` onto its own host as it watches the viewport,
              which React would otherwise find on the server's HTML. */}
          <helix-megamenu
            /* Centered on the page, so its gutters match at every width.
               Centered under the word, the first of four centered in the bar,
               it left 100 pixels on its left and 330 on its right at 1440. */
            align="page"
            class={styles.navPanel}
            label="Products"
            onhelix-before-close={() => setOpenPanel(null)}
            onhelix-before-open={(event) => setOpenPanel(event.currentTarget as HelixMegamenu)}
            suppressHydrationWarning
          >
            {/* **A floating panel in three columns, a column for each side**
                (the owner, December 13, 2026): Developer Tools' three
                products stacked in the first, Apps' two in the second, and
                the featured card in the third. Each product is its mark,
                name, state and line, with its places as quiet links under it;
                everything else is on its page. */}
            <div className={styles.products}>
              <ProductGroups pathname={pathname} size={32} />
              <Featured />
            </div>
          </helix-megamenu>
          {SECTIONS.map((section) => (
            <Link
              aria-current={within(section.href) ? 'page' : undefined}
              href={section.href}
              key={section.href}
            >
              {section.label}
            </Link>
          ))}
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

      {/* The panel's three columns, stacked. A megamenu is a thing that hangs
          off a word in a row, and there is no row here: the drawer is already
          the disclosure, so nesting another one would be two things to open
          before reading a link. */}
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
