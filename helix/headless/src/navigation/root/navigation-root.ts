import {
  AriaForwardController,
  customElement,
  deepContains,
  firstControl,
  focusItemOf,
  formatWords,
  HelixElement,
  HoverMarkController,
  IndicatorController,
  insideBox,
  KeyboardNavigationController,
  type NavigableItem,
  OverflowController,
  reportRuntime,
  untilReactHydrated,
  words,
} from '@fusion.dev/helix-core'
import { caretDown, list } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { html } from 'lit/static-html.js'
import '../../menu/index.js'

/** Whether a slotted element is a list of destinations, such as a `<ul>`. */
const isList = (element: Element): boolean =>
  element.localName === 'ul' ||
  element.localName === 'ol' ||
  element.getAttribute('role') === 'list'

/** A Navigation Item, which draws its link in its own shadow root. */
const ITEM = 'helix-navigation-item, helix-headless-navigation-item'

/** A Tooltip, which draws no box of its own, so a destination inside one is measured in its place. */
const TOOLTIP = 'helix-tooltip, helix-headless-tooltip'

/** What can stand as a destination inside a Tooltip: a Navigation Item, or a link of your own. */
const WRAPPED = `${ITEM}, a[href], [data-navigation-item], button`

/**
 * The destination a slotted element stands for: itself, or the destination
 * inside a Tooltip that wraps it, as a collapsed column names each icon, a
 * Navigation Item or a link of your own alike. A Tooltip draws no box, so the
 * marker measured it at nothing.
 */
const destinationOf = (element: Element): Element => {
  if (!element.matches(TOOLTIP)) {
    return element
  }
  /* The tooltip's trigger, never a link in its own rich `content`. */
  for (const child of element.children) {
    if (child.slot === 'content') {
      continue
    }
    const found = child.matches(WRAPPED) ? child : child.querySelector(WRAPPED)
    if (found) {
      return found
    }
  }
  return element
}

/**
 * A Tooltip placed beside its destination with `for`, rather than around it,
 * which is no destination of its own: counted, the arrow keys stopped on it
 * and the fold measured it.
 */
const isBesideTip = (element: Element): boolean =>
  element.matches(TOOLTIP) && element.hasAttribute('for')

/**
 * What says a destination is current: a link's `aria-current`, or the
 * `current` of a Navigation Item, of a Megamenu, or of a Megamenu Item in its
 * panel.
 */
const MARKED = `[aria-current], :is(${ITEM}, helix-megamenu, helix-headless-megamenu, helix-megamenu-item, helix-headless-megamenu-item)[current]:not([current="false"])`

/** Whether a change to a destination's contents added or removed something marked. */
const movesMark = ({ addedNodes, removedNodes, type }: MutationRecord): boolean =>
  type === 'attributes' ||
  [...addedNodes, ...removedNodes].some(
    (node) =>
      node instanceof Element && (node.matches(MARKED) || node.querySelector(MARKED) !== null),
  )

/**
 * The value that says a destination is current, or `null` where nothing
 * does: on the destination itself, or on the link or item inside it. An
 * item's bare `current` is `true`.
 */
const currentOf = (item: HTMLElement): string | null => {
  const mark = item.matches(MARKED) ? item : item.querySelector(MARKED)
  if (mark === null) {
    return null
  }
  const current = mark.getAttribute('aria-current') ?? mark.getAttribute('current')
  return current === '' ? 'true' : current
}

/** What carries its own control, as a Navigation Item and a Megamenu do. */
type Controlled = HTMLElement & { navigationControl?: HTMLElement | undefined }

/**
 * A destination as the keyboard controller moves through it: the link itself,
 * a Navigation Item's link, a `Megamenu`'s trigger, or the first thing inside it that takes focus.
 *
 * `contains` is that control and what is inside it, and not the whole
 * destination, so an arrow pressed among the links of an open megamenu panel
 * stays with the panel.
 */
const navigable = (item: HTMLElement): NavigableItem => {
  const control = (): HTMLElement | undefined =>
    (item as Controlled).navigationControl ??
    item.querySelector<Controlled>(ITEM)?.navigationControl ??
    firstControl([item], { held: true })
  return focusItemOf(item, {
    focus: () => control()?.focus(),
    owns: (node) => {
      const target = control()
      return target !== undefined && node !== null && deepContains(target, node)
    },
  })
}

/**
 * The link a destination leads to: the destination itself, the link inside a
 * list item, or a Navigation Item with an `href`, which carries the same
 * attributes on its host.
 */
const linkOf = (item: HTMLElement): Element | null =>
  item.matches(`a[href], :is(${ITEM})[href]:not([href=""])`)
    ? item
    : item.querySelector(`:scope > :is(a[href], :is(${ITEM})[href]:not([href=""]))`)

/** A destination's name, as its link gives it. */
const nameOf = (link: Element): string =>
  (link.getAttribute('aria-label') ?? link.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The navigations on the page, to tell two with one name apart. */
const connected = new Set<HelixHeadlessNavigation>()

/** The navigations already warned about, each once. */
const warned = new WeakSet<HelixHeadlessNavigation>()

/**
 * @summary A set of destinations, with a marker on the current one.
 *
 * @description
 * Renders a real `<nav>`, the landmark that screen reader users jump to.
 * Navigation is its own component, separate from `AppHeader`, so you can use it
 * in a header, a footer, or a sidebar.
 *
 * **The destinations are Navigation Items or links of your own.** An item
 * draws its link and says it is current with `current`. A link of your own
 * says it with `aria-current="page"`, and the `data-navigation-item` recipe
 * styles it as an item is styled. Use links of your own where a router
 * renders the anchors, since it cannot render them inside the component's
 * shadow root.
 *
 * The component moves a marker to the current item. Any `current` or
 * `aria-current` value but `false` counts, so a sidebar of sections on one
 * page can mark the section in view as `location`. Where several are marked,
 * `page` wins.
 *
 * **The destinations can be a list.** Slot a `<ul>` or an `<ol>` of `<li>`
 * elements, each holding a link, and a screen reader says how many there are
 * and where each one is, as in Radix's `NavigationMenu.List`. The marker and
 * the arrow keys work on the list items as they do on bare links. Give the
 * list `role="list"` as well, since Safari drops the semantics of a list drawn
 * without bullets.
 *
 * Set `orientation="vertical"` to stack the destinations in a column, for a
 * sidebar.
 *
 * **A column can collapse to tiles.** Set `collapsed` on a vertical
 * navigation of Navigation Items, and each item shows its `start` icon alone
 * on a square tile, its name kept as the link's accessible name, and a count
 * in its `end` slot moves to the tile's corner. Wrap each item in a `Tooltip`
 * with its name, as an icon-only `Icon Button` is named: the navigation reads
 * the destination inside the tooltip, a Navigation Item or a link of your
 * own, and a Tooltip set beside its destination with `for` is no destination
 * at all. Disable the tooltips while the column is open, where each would
 * repeat the name beside it. The page sets and clears `collapsed`, as a
 * sidebar that opens under the pointer does.
 *
 * An item with no `start` icon collapses to an empty tile, so give every item
 * one. A link of your own, drawn by the `data-navigation-item` recipe, does
 * not collapse: use Navigation Items in a column that does.
 *
 * A key in an item's `end`, such as a `Kbd`, is read as part of the link's
 * name unless it is hidden from it. Put the Kbd in a `<span slot="end"
 * aria-hidden="true">`, so the name is the same open and collapsed.
 *
 * **A row too narrow for its destinations folds them into a menu.** The
 * destinations fold from the end, one at a time, into a menu behind a button
 * after the last one on the row, named by `more-label`, until the row fits.
 * The current destination stays on the row, so the marker has somewhere to
 * be: where it would fold, the one before it folds instead. Where the button
 * and the current destination do not both fit, every destination folds and
 * the button names the current one. Where that name does not fit, the button
 * reads `more-label` and is drawn as the current one, and where neither fits it
 * is a glyph alone. Screen readers hear the current one's name in all three. Each row in the menu is a link
 * to the same address, and the current one is checked.
 *
 * A destination that folds is `hidden`: the link, or the list item that holds
 * it. A destination that is no link, such as a `Megamenu`, stays on the row.
 * A server serves every destination on the row, and the browser folds what
 * does not fit once it has measured it. Set `overflow="scroll"` to scroll a
 * long row inside itself instead. A column never folds.
 *
 * Set `arrows` and the arrow keys move focus between the destinations, as
 * Radix's navigation menu does: left and right along a row, up and down a
 * column, Home and End to the ends. A `Megamenu` among them is reached at its
 * trigger. Tab still stops at every link, since a navigation is a list of
 * links and not a single control, and the keys across the other axis are
 * left to the page and to an open panel.
 *
 * While a `Megamenu`, or another disclosure among the destinations, is open,
 * the navigation is `:state(open)`, so a page can dim what lies under the
 * panel, as Radix's navigation menu marks its open state.
 *
 * A screen reader lists the page's navigation landmarks by name, so two named
 * alike cannot be told apart. Where another navigation in the same document
 * has the same name, "Main" for two with no `label`, the later one warns once
 * with the kind `duplicate-name`.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases Nav, NavList, Tabs
 * @use Links to the sections of a site or an app, with the current page marked.
 * @instead tabs - Panels on one page that a row of tabs switches between.
 * @instead megamenu - A section of a site's navigation that opens a panel of links.
 * @instead app-header - The banner at the top of the page that holds the navigation.
 * @anatomy nav
 * @anatomy indicator
 * @practice Mark the current link with `aria-current`. - The marker reads it, so the attribute a screen reader announces also places the marker.
 * @practice Set `bleed` on a navigation whose words start on the content keyline. - Each fill then hangs 12px past the keyline, as a selected row's does, and the words stay on it.
 * @documentation https://fusion.dev/design/components/navigation
 *
 * @slot - The destinations: Navigation Items, or links of your own.
 * @slot indicator - A marker of your own, drawn inside the `indicator` part, where the current destination's place and size reach it.
 * @slot menu-icon - Replaces the glyph on the overflow button where it is too narrow for words.
 * @slot more-icon - Replaces the caret on the button that opens the overflow menu.
 *
 * @csspart highlight - The wash under the pointer, which glides from destination to destination while a mouse or pen moves along them. It carries the destination's place and size as the indicator does, `data-placed` while it is over one, and `data-gliding` from the frame after it arrives. Hidden until a stylesheet shows it, so the headless tier lays out as it did without it.
 * @csspart indicator - The marker that moves to the current destination. It carries the destination's place and size as `--indicator-x`, `--indicator-y`, `--indicator-inline-size` and `--indicator-block-size`, and `data-placed` once it has been placed.
 * @csspart more - The button that opens the overflow menu, drawn after the last destination on the row while any has folded.
 * @csspart more-current - The current destination's name on the button, while every destination has folded.
 * @csspart more-glyph - The glyph on the button where it is too narrow for words, where none is slotted.
 * @csspart more-label - The button's name, `more-label`, while the current destination is still on the row.
 * @csspart more-mark - The caret on the button, where none is slotted.
 * @csspart nav - The navigation landmark.
 * @csspart overflow - The menu of the destinations that do not fit on the row.
 * @csspart overflow-back - The control that returns from a submenu.
 * @csspart overflow-back-mark - The glyph on the back control of a submenu.
 * @csspart overflow-backdrop - The box that covers the page behind the menu when it opens as a sheet. Not shown, since this menu opens as a popover.
 * @csspart overflow-empty - The text shown when the menu has no items.
 * @csspart overflow-grip - The bar at the top of the menu when it opens as a sheet. Not shown, since this menu opens as a popover.
 * @csspart overflow-header - The bar above a submenu, holding the way back and its name.
 * @csspart overflow-highlight - Forwarded from the menu: the wash on the row with focus, which glides from row to row.
 * @csspart overflow-live - The overflow menu's live region, which repeats the empty and loading text for screen readers.
 * @csspart overflow-loading - The text shown while the items are loading.
 * @csspart overflow-option - One destination in the overflow menu, a link to its address. Checked where it is the current one.
 * @csspart overflow-option-end - A destination's trailing column.
 * @csspart overflow-option-item - A destination's row, an `<a>`.
 * @csspart overflow-option-mark - The check beside the current destination.
 * @csspart overflow-option-shortcut - A destination's key.
 * @csspart overflow-option-shortcut-kbd - The key inside it.
 * @csspart overflow-option-shortcut-key - One key of a destination's chord.
 * @csspart overflow-option-shortcut-separator - The `+` between two keys of a destination's chord.
 * @csspart overflow-option-start - A destination's leading column.
 * @csspart overflow-option-surface - A destination's submenu panel, which a destination does not open.
 * @csspart overflow-search-field - The overflow menu's filter field, drawn with `filterable`.
 * @csspart overflow-surface - The floating panel the overflow menu is drawn on.
 * @csspart overflow-title - The name of the submenu that is showing.
 *
 * @cssstate folded - While any destination has folded into the overflow menu.
 * @cssstate gliding - While a mouse or pen is over a destination, so the highlight draws the hover wash in place of each destination's own.
 * @cssstate open - While a megamenu or another disclosure among the destinations is open.
 */
@customElement('helix-headless-navigation')
export class HelixHeadlessNavigation extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-navigation': { fallbackLabel: 'Hauptmenü' } })`.
   */
  static words = 'helix-navigation'

  /* The controller carries the RTL sign and border correction: a distance
     measured from the physical left and applied from the inline-start edge
     travels the wrong way in a right-to-left document. */
  private readonly indicator = new IndicatorController(this, {
    active: () => {
      const items = this.items
      const marked = (item: HTMLElement): boolean => {
        const current = currentOf(item)
        return current !== null && current !== 'false'
      }
      const current = items.find((item) => currentOf(item) === 'page') ?? items.find(marked)
      /* A current destination that folded is named by the button. */
      if (current?.hidden) {
        const button = this.buttonAt(this.fold.step)
        return button.named && !button.compact ? (this.partNamed('more') ?? undefined) : undefined
      }
      return current
    },
    indicator: () => this.partNamed('indicator'),
    observe: () => [...this.items, ...[this.partNamed('more')].filter((one) => one !== null)],
    surface: () => this.partNamed('nav'),
  })

  /** Moves the hover wash to whichever destination is under the pointer. */
  protected readonly highlight = new HoverMarkController(this, {
    gliding: (on) => this.toggleState('gliding', on),
    item: (under) => {
      const more = this.partNamed('more')
      const items = this.items
      return under.find(
        (one): one is HTMLElement =>
          one instanceof HTMLElement && (one === more || items.includes(one)),
      )
    },
    mark: () => this.partNamed('highlight'),
    observe: () => this.items,
    surface: () => this.partNamed('nav'),
  })

  /**
   * Whether the arrow keys move focus between the destinations.
   *
   * Off by default, so a page whose readers scroll with the arrow keys while
   * a link has focus keeps doing so.
   */
  @property({ type: Boolean })
  arrows = false

  /**
   * Draws a column's Navigation Items as tiles: each its `start` icon alone,
   * the name kept as the link's accessible name and out of sight, and a
   * `helix-badge` in its `end` slot over the tile's corner. Anything else in
   * `end`, such as a key, is hidden. Only with `orientation="vertical"`.
   *
   * The page decides when, as a sidebar that opens under the pointer sets and
   * clears it, and names each tile with a `Tooltip` around its item.
   *
   * Reflected and left unset by default, so the host carries nothing a
   * consumer's server markup does not already have.
   */
  @property({ reflect: true, type: Boolean })
  collapsed?: boolean

  /**
   * The name of the button that opens the overflow menu, where every
   * destination has folded. `{name}` is the current destination's, which the
   * button shows.
   */
  @words
  @property({ attribute: 'current-label' })
  currentLabel = '{name}, more destinations'

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Main'

  /**
   * The landmark's name, read by screen readers.
   *
   * An `aria-label` or `aria-labelledby` on the host names the landmark too,
   * and wins over this, so a footer navigation written the usual way is not a
   * second "Main".
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /* The arrow keys, through the shared controller: from where focus is,
     choosing nothing, stopping at the ends. Only the axis the destinations run
     along: the other is the page's to scroll with and an open panel's. */
  protected readonly keys = new KeyboardNavigationController(this, {
    items: () =>
      this.arrows
        ? [...this.items.filter((item) => !item.hidden), ...this.shownMore].map(navigable)
        : [],
    origin: 'focus',
    reserved: () =>
      this.orientation === 'vertical' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowDown', 'ArrowUp'],
    selects: () => false,
    wrap: false,
  })

  /** Carries a host `aria-label` and `aria-labelledby` to the `<nav>`. */
  protected readonly aria = new AriaForwardController(this, {
    label: true,
    target: () => this.partNamed('nav'),
  })

  /**
   * How the destinations are drawn, with `Tabs`' three values and for the same
   * reasons.
   *
   * Unset is a pill under the current destination with nothing behind the row,
   * for a bar inside other chrome. `underlined` is a rule under the row and a
   * thicker one under the current destination, for a bar that heads a page, as
   * a repository's or a project's sections do. `segmented` puts the pill in a
   * framed, sunken track, for a short set that reads as one control.
   *
   * **The same words as `Tabs`, because a reader cannot tell the two apart.**
   * Navigation moves between pages and tabs between the panels of one page,
   * and the bar looks the same either way. A console whose sections are pages
   * could not draw them the way its underlined tabs were drawn.
   *
   * Down a column, `underlined` stands the rule and the mark along the
   * column's inline end.
   *
   * Reflected and left unset by default, so the host carries nothing a
   * consumer's server markup does not already have.
   */
  @property({ reflect: true })
  marker?: 'segmented' | 'underlined'

  /**
   * The words on the button that opens the overflow menu, and the menu's name.
   */
  @words
  @property({ attribute: 'more-label' })
  moreLabel = 'More'

  /**
   * Stacks the destinations in a column, for a sidebar, where unset is a row
   * for a header or a footer. The marker follows the current destination down
   * the column as it does along the row.
   */
  @property({ reflect: true })
  orientation?: 'vertical'

  /**
   * What a row too narrow for its destinations does. Unset, the destinations
   * that do not fit fold into the overflow menu. `scroll` keeps them all on
   * the row and scrolls it inside itself, for a strip read by swiping.
   *
   * Reflected and left unset by default, so the host carries nothing a
   * consumer's server markup does not already have.
   */
  @property({ reflect: true })
  overflow?: 'scroll'

  private current: MutationObserver | undefined

  /** The disclosures among the destinations that are open. */
  private readonly opened = new Set<EventTarget>()

  /** The destinations this element hid by folding them, so unfolding shows only those. */
  private readonly hid = new WeakSet<HTMLElement>()

  /**
   * Folds the destinations that do not fit on the row into the overflow
   * menu: step `n` folds the first `n` of `foldOrder`.
   */
  private readonly fold = new OverflowController(this, {
    apply: (step) => this.applyFold(step),
    box: () => (this.folds ? this.partNamed('nav') : null),
    /* The destinations on the row and the button, read one by one: the marker
       is placed after a measure, so it still stands where the last step put
       it, and under a current destination at the end of the row it reaches
       past the bar. */
    fits: (box) => {
      const menu = this.partNamed('overflow')
      const more = menu && !menu.hidden ? this.partNamed('more') : null
      return insideBox(box, [...this.items.filter((item) => !item.hidden), ...(more ? [more] : [])])
    },
    observe: () => this.items,
    /* The destinations are the page's, and a write before React hydrates them
       is a mismatch React reports and never repairs. */
    ready: () => untilReactHydrated(this),
    steps: () =>
      this.folds && this.foldOrder.length > 0
        ? this.foldOrder.length + (this.currentFoldable ? 2 : 1)
        : 0,
  })

  /**
   * Hears a disclosure among the destinations open or close. In capture,
   * because `toggle` does not bubble.
   */
  private readonly handleToggle = (event: Event): void => {
    const target = event.target
    if (target === this || target === null) {
      return
    }
    if ((event as ToggleEvent).newState === 'open') {
      this.opened.add(target)
    } else {
      this.opened.delete(target)
    }
    this.toggleState('open', this.opened.size > 0)
  }

  /** Whether the row folds what does not fit: a row, without `overflow="scroll"`. */
  private get folds(): boolean {
    return this.orientation !== 'vertical' && this.overflow !== 'scroll'
  }

  /** The destinations that can fold: each a link, and none the page hid itself. */
  private get foldable(): HTMLElement[] {
    return this.items.filter(
      (item) => linkOf(item) !== null && (!item.hidden || this.hid.has(item)),
    )
  }

  /** The current destination among those that can fold, where it is one. */
  private get currentFoldable(): HTMLElement | undefined {
    const foldable = this.foldable
    const current = (item: HTMLElement): string | null => currentOf(item)
    return (
      foldable.find((item) => current(item) === 'page') ??
      foldable.find((item) => {
        const value = current(item)
        return value !== null && value !== 'false'
      })
    )
  }

  /**
   * The order destinations fold in: from the end, the current one last, so a
   * step that folds it folds every destination.
   */
  private get foldOrder(): HTMLElement[] {
    const current = this.currentFoldable
    const rest = this.foldable.filter((item) => item !== current).reverse()
    return current ? [...rest, current] : rest
  }

  /** The destinations step `step` folds. */
  private foldedAt(step: number): Set<HTMLElement> {
    return new Set(step <= 0 ? [] : this.foldOrder.slice(0, step))
  }

  /**
   * How the overflow button reads at step `step`. Once every destination has
   * folded it is `named` for the current one. Past that, where the name does
   * not fit, it is `worded`: `more-label`, still marked as the current one. Past
   * that it is `compact`, a glyph alone. All three are `named` for screen readers.
   */
  private buttonAt(step: number): {
    compact: boolean
    label: string
    named: boolean
    worded: boolean
  } {
    /* Nothing folded reads no destination, as on a server, which has none to read. */
    if (step === 0) {
      return { compact: false, label: this.moreLabel, named: false, worded: true }
    }
    const order = this.foldOrder
    const current = this.currentFoldable
    const compact = order.length > 0 && step > order.length + (current ? 1 : 0)
    const named = current !== undefined && order.length > 0 && step >= order.length
    const link = named && current ? linkOf(current) : null
    const name = link ? nameOf(link) : ''
    return {
      compact,
      label: named ? formatWords(this, 'currentLabel', { name }) : this.moreLabel,
      named,
      worded: !compact && (!named || step > order.length),
    }
  }

  /** The overflow button while it shows, for the arrow keys. */
  private get shownMore(): HTMLElement[] {
    const more = this.partNamed('more')
    return more && this.fold.step > 0 ? [more] : []
  }

  /**
   * Writes a step onto the row as the render draws it: the folded
   * destinations `hidden`, the menu shown while any has folded, and the
   * button naming the current destination once every one has.
   */
  private applyFold(step: number): void {
    const folded = this.foldedAt(step)
    for (const item of this.foldable) {
      if (folded.has(item)) {
        if (!item.hidden) {
          item.hidden = true
          this.hid.add(item)
        }
      } else if (this.hid.has(item)) {
        item.hidden = false
        this.hid.delete(item)
      }
    }
    const { compact, label, named, worded } = this.buttonAt(step)
    const menu = this.partNamed('overflow')
    if (menu) {
      menu.hidden = folded.size === 0
    }
    const more = this.partNamed('more')
    if (more) {
      more.toggleAttribute('data-current', named && !compact)
      more.toggleAttribute('data-compact', compact)
      if (named || compact) {
        more.setAttribute('aria-label', label)
      } else {
        more.removeAttribute('aria-label')
      }
    }
    const words = this.partNamed('more-label')
    const current = this.partNamed('more-current')
    const caret = this.renderRoot.querySelector<HTMLElement>('slot[name="more-icon"]')
    const glyph = this.renderRoot.querySelector<HTMLElement>('slot[name="menu-icon"]')
    if (words && current && caret && glyph) {
      words.hidden = !worded
      current.hidden = worded || compact
      caret.hidden = compact
      glyph.hidden = !compact
    }
    this.toggleState('folded', folded.size > 0)
    this.indicator.place()
  }

  /** The landmark's name as a screen reader lists it. */
  private get landmarkName(): string {
    const labeled = this.getAttribute('aria-labelledby')
    if (labeled) {
      const root = this.getRootNode() as Document | ShadowRoot
      return labeled
        .split(/\s+/)
        .map((id) => root.getElementById?.(id)?.textContent?.trim() ?? '')
        .join(' ')
        .trim()
    }
    return (this.getAttribute('aria-label') ?? (this.label || this.fallbackLabel)).trim()
  }

  /**
   * Warns once where another navigation in the same document has the same
   * name, a task after the first render, so the page's other landmarks have
   * rendered too.
   */
  private auditTwin(): void {
    setTimeout(() => {
      if (!this.isConnected || warned.has(this)) {
        return
      }
      const name = this.landmarkName
      const root = this.getRootNode()
      const twin = [...connected].some(
        (other) =>
          other !== this &&
          other.isConnected &&
          (other.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
          other.getRootNode() === root &&
          other.landmarkName === name,
      )
      if (twin) {
        warned.add(this)
        reportRuntime({
          kind: 'duplicate-name',
          message: `<${this.localName}> has the name "${name}", which another navigation on the page has too, so a screen reader lists the two alike. Give each a \`label\` that says what it holds, such as "Footer".`,
          tag: this.localName,
        })
      }
    })
  }

  /**
   * The destinations the consumer slotted, and the items of a slotted list in
   * place of the list.
   */
  private get items(): HTMLElement[] {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot:not([name])')
    return (slot?.assignedElements() ?? [])
      .filter((one) => !isBesideTip(one))
      .flatMap((one) =>
        isList(one)
          ? [...one.children].filter((child) => !isBesideTip(child)).map(destinationOf)
          : [destinationOf(one)],
      ) as HTMLElement[]
  }

  /** Re-measures when the links change or hand over the current page. */
  private watch(): void {
    this.current?.disconnect()

    /* Nothing is written onto the items, and `data-navigation-item` must not be
     * written here: it would land after upgrade, so a server-rendered nav would
     * arrive unstyled and restyle itself a frame later, and a React consumer
     * who wrote the attribute themselves gets `data-navigation-item="true"`
     * from JSX, which overwriting reports as a hydration mismatch. The base
     * layer selects the links through the host instead, so the styling is true
     * the moment the markup is parsed, on the server and on the client. */
    this.indicator.place()

    // Client-side routing changes `aria-current` in place rather than
    // reloading, so nothing else would tell the marker to move. A current
    // destination that moves into the menu changes what folds, too. The marked
    // element itself can come and go as well, as a panel's links do.
    this.current = new MutationObserver((changes) => {
      if (!changes.some(movesMark)) {
        return
      }
      this.indicator.place()
      this.fold.request()
      this.requestUpdate()
    })
    for (const item of this.items) {
      /* The subtree too, for the link inside a list item. */
      this.current.observe(item, {
        attributeFilter: ['aria-current', 'current'],
        childList: true,
        subtree: true,
      })
    }
  }

  /* Rebuilt on reconnection, because nothing else does it.
   *
   * `firstUpdated` runs once for the life of the element and
   * `disconnectedCallback` runs every time it moves, so a framework reordering
   * a list left this permanently dead: the observer gone, nothing to rebuild
   * it, and the component still rendering as though it were watching. Guarded
   * on `hasUpdated`, because the first connection happens before the first
   * render and there is nothing to watch yet. */
  override connectedCallback(): void {
    super.connectedCallback()
    connected.add(this)
    this.addEventListener('toggle', this.handleToggle, true)
    if (this.hasUpdated) {
      this.watch()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    connected.delete(this)
    this.removeEventListener('toggle', this.handleToggle, true)
    this.opened.clear()
    this.toggleState('open', false)
    this.current?.disconnect()
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.watch()
    this.auditTwin()
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* A label, the orientation, or `overflow` can change what fits or whether
       anything folds. */
    this.fold.request()
  }

  /** The destinations changed: watched again, and what fits measured again. */
  private readonly handleSlotChange = (): void => {
    this.watch()
    this.fold.request()
    this.requestUpdate()
  }

  /**
   * The overflow menu, after the last destination: a row for each destination
   * that folded, a link to the same address. Kept in the tree while nothing
   * has folded, hidden, so a measure can show it at once.
   *
   * **The button is drawn as a destination**, words and a caret, since it
   * stands in the row of links and the words say what it holds. Once every
   * destination has folded, it names the current one, so the row still says
   * where the reader is.
   */
  protected renderOverflow(): TemplateResult | typeof nothing {
    if (!this.folds) {
      return nothing
    }
    const menu = this.tag('menu')
    const item = this.tag('menu-item')
    const step = this.fold.step
    const { compact, label, named, worded } = this.buttonAt(step)
    const current = named ? this.currentFoldable : undefined
    const currentLink = current ? linkOf(current) : null
    const currentName = currentLink ? nameOf(currentLink) : ''
    const folded = step > 0 ? this.foldedAt(step) : new Set<HTMLElement>()
    const rows = step > 0 ? this.foldable.filter((one) => folded.has(one)) : []
    return html`<${menu}
      part="overflow"
      exportparts="back: overflow-back, back-mark: overflow-back-mark, backdrop: overflow-backdrop, empty: overflow-empty, grip: overflow-grip,
        header: overflow-header, highlight: overflow-highlight, live: overflow-live, loading: overflow-loading,
        search-field: overflow-search-field, surface: overflow-surface,
        title: overflow-title"
      label=${this.moreLabel}
      placement=${named || compact ? 'bottom-start' : 'bottom-end'}
      ?hidden=${step === 0}
    >
      <button
        part="more"
        slot="trigger"
        type="button"
        aria-label=${named || compact ? label : nothing}
        ?data-current=${named && !compact}
        ?data-compact=${compact}
      >
        <span part="more-label" ?hidden=${!worded}>${this.moreLabel}</span>
        <span part="more-current" ?hidden=${worded || compact}>${currentName}</span>
        <slot name="menu-icon" ?hidden=${!compact}
          ><svg part="more-glyph" aria-hidden="true" data-glyph fill="currentColor" viewBox=${list.viewBox}>
            ${unsafeSVG(list.content)}
          </svg></slot
        >
        <slot name="more-icon" ?hidden=${compact}
          ><svg part="more-mark" aria-hidden="true" data-glyph fill="currentColor" viewBox=${caretDown.viewBox}>
            ${unsafeSVG(caretDown.content)}
          </svg></slot
        >
      </button>
      ${rows.map((one) => {
        const link = linkOf(one) as Element
        return html`<${item}
          part="overflow-option"
          exportparts="end: overflow-option-end, item: overflow-option-item, mark: overflow-option-mark,
            shortcut: overflow-option-shortcut, shortcut-kbd: overflow-option-shortcut-kbd,
            shortcut-key: overflow-option-shortcut-key, shortcut-separator: overflow-option-shortcut-separator,
            start: overflow-option-start, surface: overflow-option-surface"
          href=${link.getAttribute('href') ?? ''}
          target=${link.getAttribute('target') ?? nothing}
          rel=${link.getAttribute('rel') ?? nothing}
          ?checkable=${named}
          ?exclusive=${named}
          ?checked=${one === current}
          @helix-before-check=${this.keepCheck}
        >
          ${nameOf(link)}
        </${item}>`
      })}
    </${menu}>`
  }

  /** Keeps the check on the current destination: choosing a row follows its link and changes no check. */
  private readonly keepCheck = (event: Event): void => {
    if (event.target === event.currentTarget) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  protected override render(): TemplateResult {
    return html`<nav part="nav" aria-label=${this.label || this.fallbackLabel}>
      <div part="highlight" aria-hidden="true" hidden></div>
      <div part="indicator" aria-hidden="true"><slot name="indicator"></slot></div>
      <slot @slotchange=${this.handleSlotChange}></slot>
      ${this.renderOverflow()}
    </nav>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-navigation': HelixHeadlessNavigation
  }
}
