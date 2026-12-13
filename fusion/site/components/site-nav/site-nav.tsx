'use client'

import type { HelixAppHeader, HelixMegamenu } from '@fusion.dev/helix'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { PreferencesDrawer } from '@/components/preferences/preferences'
import { type Findable, SiteFind } from '@/components/site-find/site-find'
import { Wordmark } from '@/components/wordmark/wordmark'
import { PRODUCTS, type Product, showsState, stateAppearance } from '@/content/products/products'
import { APP, MAILTO } from '@/utils/site/site'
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

/** Whether `path` is a product's page or a page under it. */
const inProduct = (path: string, product: Product) =>
  path === product.href ||
  path.startsWith(`${product.href}/`) ||
  product.destinations.some(
    (destination) => destination.href !== undefined && path === destination.href,
  )

/**
 * The top level, with every destination in it exactly once.
 */
export const DESTINATIONS = [
  ...PRODUCTS.map((product) => ({ href: product.href, label: product.name })),
  ...SECTIONS,
]

/**
 * The site's destinations in a drawer, wherever a header has no room for them.
 */
export function SiteMenu({
  onOpenChange,
  onPreferences,
  open,
  path,
  placement = 'end',
}: {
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

  return (
    <helix-drawer
      dismissible
      label="Site navigation"
      onhelix-before-close={() => onOpenChange(false)}
      onhelix-before-open={() => onOpenChange(true)}
      open={open}
      placement={placement}
    >
      <span slot="header">Menu</span>
      <div className={styles.navMenu}>
        {/*
         *  A tree, because the depth is real. A flat list of four destinations
         *             leaves everything a reader actually goes to inside Helix, the docs,
         *             the component reference, the sandbox, the theme builder, reachable
         *             only by landing on `/design` first and looking for it.
         *
         *             **Every row at one size, the product rows included.** Under
         *             `subordinate` Docs and Sandbox came out smaller than Services and
         *             Insights while all four are pages a reader can open. Under
         *             `heading` the product names became 12px muted labels, which reads
         *             as a label over its list while the branch is open, and as two
         *             smaller, grayer rows beside Services and Insights while it is
         *             closed, which is how the drawer opens on most pages. At the
         *             default `peer`, the four products are rows like the rest, and
         *             the chevron says each one holds more. A product row still
         *             carries no `href`: its own page sits under it as Overview.
         */}
        <helix-tree active={pathname} label="Site navigation">
          {/* **Products, as the bar has it**: one branch holding the four
              products, each a link to its page with the places its panel
              column lists under it. Open where the reader already is, so a
              reader on a product's page sees it marked without opening
              anything. `default-open` and not `open`, because after that
              first paint the branch is the reader's to open and shut. */}
          <helix-tree-item default-open={PRODUCTS.some((product) => inProduct(pathname, product))}>
            Products
            {PRODUCTS.map((product) => {
              const rows = product.destinations.filter((destination) => destination.menu)
              const stage = showsState(product.state) && (
                <helix-tag
                  data-density="sm"
                  key="state"
                  slot="end"
                  tone={stateAppearance(product.state)}
                >
                  {product.state}
                </helix-tag>
              )
              /* A product with places under it is a branch, and a branch row
                 carries no `href`: its own page sits under it as Overview. A
                 product with none is a link. */
              return rows.length === 0 ? (
                <helix-tree-item
                  href={product.href}
                  key={product.href}
                  slot="children"
                  value={product.href}
                >
                  {product.name}
                  {stage}
                </helix-tree-item>
              ) : (
                <helix-tree-item
                  default-open={inProduct(pathname, product)}
                  key={product.href}
                  slot="children"
                >
                  {product.name}
                  {stage}
                  <helix-tree-item href={product.href} slot="children" value={product.href}>
                    Overview
                  </helix-tree-item>
                  {rows.map((destination) => (
                    <helix-tree-item
                      href={destination.href}
                      key={destination.title}
                      slot="children"
                      value={destination.href}
                    >
                      {destination.title}
                    </helix-tree-item>
                  ))}
                </helix-tree-item>
              )
            })}
          </helix-tree-item>
          {SECTIONS.map((section) => (
            <helix-tree-item href={section.href} key={section.href} value={section.href}>
              {section.label}
            </helix-tree-item>
          ))}
        </helix-tree>
        <a
          className={styles.navAction}
          data-button="solid"
          data-button-tone="primary"
          data-density="lg"
          href={MAILTO}
        >
          Get in touch
        </a>
        {/* The app, which the site reaches and never markets (launch plan
            D8): a workspace's owner signs in to it from here. */}
        <a
          className={styles.navAction}
          data-button="outlined"
          data-button-tone="primary"
          data-density="lg"
          href={APP}
        >
          Sign In
        </a>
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

  /* How far down the sheet reaches. The bar's own height at rest, and the
     panel's bottom edge while one is down, which is the only number here the
     app has to go and measure.
   *
   * **An effect and an observer, not a frame callback.** `helix-before-open` fires
   * before the panel has moved, so the measurement cannot happen there, and the
   * obvious repair is to defer it a frame. A `requestAnimationFrame` never runs
   * in a background tab, so the sheet would open at the bar's own height and
   * stay there until something else re-rendered: measured exactly that way
   * here, where the panel reached 371 and the sheet held at 56.
   *
   * The effect's own call is synchronous after layout, which is the value that
   * matters, and the observer keeps it true when the panel's content or the
   * viewport changes under it. */
  const [panelBottom, setPanelBottom] = useState(0)

  useEffect(() => {
    /* `surface`, which is what the part is called, and it has to track the
       component's own name. A query that matches nothing is not an error: this
       returns early, the sheet stays at the bar's own height, and the only
       symptom is a navigation panel you can read the hero through. */
    const panel = openPanel?.shadowRoot?.querySelector('[part="surface"]')
    if (!panel) {
      return
    }
    const measure = () => setPanelBottom(panel.getBoundingClientRect().bottom)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(panel)
    return () => watch.disconnect()
  }, [openPanel])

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
      <div
        className={styles.navGlass}
        data-lit={scrolled || openPanel ? '' : undefined}
        style={openPanel && panelBottom ? { blockSize: `${panelBottom}px` } : undefined}
      />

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
            class={styles.navPanel}
            label="Products"
            layout="band"
            onhelix-before-close={() => setOpenPanel(null)}
            /* Both fire before the panel moves, so the sheet starts on the
               same frame the reveal does. */
            onhelix-before-open={(event) => setOpenPanel(event.currentTarget as HelixMegamenu)}
            suppressHydrationWarning
          >
            <div className={styles.products}>
              {PRODUCTS.map((product) => (
                /* A label for each column, and not a heading: the panel sits
                   ahead of every page's `h1` (round 19). */
                <div data-megamenu-group key={product.href}>
                  <Link
                    aria-current={pathname === product.href ? 'page' : undefined}
                    className={styles.productLink}
                    data-megamenu-item
                    href={product.href}
                  >
                    <strong>
                      {product.name}
                      {showsState(product.state) && (
                        <helix-tag data-density="sm" tone={stateAppearance(product.state)}>
                          {product.state}
                        </helix-tag>
                      )}
                    </strong>
                    <span>
                      {product.summary}
                      {product.stateNote && ` ${product.stateNote}.`}
                    </span>
                  </Link>
                  {product.destinations
                    .filter((destination) => destination.menu && destination.href)
                    .map((destination) => (
                      <Link
                        aria-current={pathname === destination.href ? 'page' : undefined}
                        className={styles.productRow}
                        data-megamenu-item
                        href={destination.href ?? product.href}
                        key={destination.title}
                      >
                        <strong>{destination.title}</strong>
                      </Link>
                    ))}
                </div>
              ))}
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

        {/* **Sign In, as the last thing on the bar** before the menu: the app
            is reached from here and never marketed (launch plan D8). A quiet
            link, since the bar's one ask is to read on. On a phone it is in
            the drawer. */}
        <a
          className={`${styles.wideOnly} ${styles.signIn}`}
          data-button="ghost"
          href={APP}
          slot="end"
        >
          Sign In
        </a>

        <helix-button
          class={styles.narrowOnly}
          emphasis="ghost"
          onClick={() => setOpen(true)}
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
