import {
  auditName,
  customElement,
  deepActiveElement,
  HelixBeforeSelectEvent,
  HelixElement,
  HelixSelectEvent,
  hostAria,
  internalsOf,
  MIRROR_RULE,
  slotFilled,
  slotNamed,
} from '@fusion.dev/helix-core'
import { caretRight } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'

/**
 * @summary One row of a drill-down, which can open a page of its own.
 *
 * @description
 * A row that opens a page contains that page: the page's rows are this row's
 * own children, assigned to the `page` slot. There are no ids to wire, and
 * moving a row moves its page with it.
 *
 * What the item renders depends on the stack:
 *
 * - On the page that is showing, it renders its row.
 * - When its own page is showing, it renders only that page's rows. Its row
 *   belongs to the page above.
 * - When a page further down its own is showing, it renders its page's slot
 *   alone, so the rows below reach the page.
 * - Otherwise it renders nothing. The rows stay in the light DOM untouched, so
 *   there is no state to keep.
 *
 * Choosing a row dispatches an event, and the stack decides whether that drills
 * in or runs a command.
 *
 * A row that opens a page shows a caret after its text and sets
 * `aria-haspopup`, the same way `Menu` marks a row with a submenu. The server
 * render leaves both out, because the server cannot see the children.
 *
 * **A row with an `href` is a link.** The row itself renders as an `<a>`
 * carrying `menuitem`, as `Menu.Item` does, so a middle click, a modified
 * click and the status bar keep working. Enter follows it, and Space does too.
 * Choosing it fires `helix-before-select` first: cancel the event and the link is not
 * followed, so a router can take the navigation. A row that opens a page, or a
 * disabled row, renders no link.
 *
 * A development build warns when a row has no words to be named by, such as a
 * row holding only an icon with no label.
 *
 * The row is named by its label alone. Words in `description`, a line under
 * the label, and in `end` describe it instead, through `aria-describedby`, as
 * `Menu.Item` does: a reader hears "Theme", then "Dark".
 *
 * @since 0.1.0
 * @status stable
 * @aliases Panel item, Drill row
 * @documentation https://fusion.dev/design/components/drilldown
 *
 * @slot - The row's label.
 * @slot chevron - Replaces the caret of a row that opens a page, such as with your own icon.
 * @slot description - A line under the label that describes the row. It describes the row to a screen reader and is not part of its name.
 * @slot end - Content after the label, such as the setting a page holds or a count. It describes the row and is not part of its name.
 * @slot page - The rows of the page this row opens.
 * @slot start - Content before the label, usually an icon.
 *
 * @event {HelixBeforeSelectEvent} helix-before-select - Fired when the row is chosen. Cancelable: canceling it stops the change and leaves the decision to you.
 * @event {HelixSelectEvent} helix-select - Fired after the row is chosen, once the choice stands. A row that opens a page chooses nothing and sends none, and its drilldown sends `helix-navigate`.
 *
 * @csspart item - The row itself, which is an `<a>` where `href` is set.
 * @csspart label - The row's label.
 * @csspart mark - The caret at the end of a row that opens a page, after the `end` slot. The caret points, so a stylesheet mirrors it in a right-to-left document.
 */
@customElement('helix-headless-drilldown-item')
export class HelixHeadlessDrilldownItem extends HelixElement {
  protected static override markRules = [MIRROR_RULE]

  /**
   * Whether the row can be reached at all.
   */
  @property({ reflect: true, type: Boolean })
  disabled = false

  /**
   * Whether the link downloads the file when the row is chosen. Only
   * meaningful beside an `href`, and only for a file served from this origin.
   */
  @property({ type: Boolean })
  download = false

  /**
   * @internal Whether this row holds the region's tab stop. Set by the drill-down.
   *
   * A drill-down keeps one stop and moves within it on the arrows, so every
   * other row is at `-1`. Leave it off every row, including the first, and
   * nothing in the region is tab-reachable: the keyboard cannot get in without
   * first clicking something with a pointer.
   *
   * No attribute, the same as `Button`'s: this is coordination between
   * elements, and writing `tabindex` onto a host the consumer rendered is a
   * change a React consumer's hydration reports and does not patch up. The stop
   * lands inside this shadow root instead.
   */
  @property({ attribute: false })
  focusable = false

  /**
   * The URL the row links to. Setting it renders the row as a link, unless the
   * row opens a page or is disabled.
   */
  @property()
  href = ''

  /**
   * @internal Whether the row is a list item of a drilldown with
   * `navigation`. Written by the stack.
   */
  @property({ attribute: false })
  listed = false

  /**
   * @internal Read by a parent to identify its children across the light DOM,
   * which is cheaper than `instanceof` and is why this is public rather than
   * protected. Not a consumer's to read or set.
   */
  readonly isDrilldownItem = true

  /**
   * @internal Whether the page showing is the one this row is on. Written by
   * the stack, and not a consumer's to set: a framework reading `onPage` as an
   * event handler is why it is kept off the typings.
   */
  @property({ attribute: false })
  onPage = true

  /**
   * @internal Whether the page showing is below this row's own, deeper than one
   * level. Written by the stack.
   */
  @property({ attribute: false })
  onPath = false

  /**
   * The link's `rel`. Set it whenever you set `target="_blank"`.
   */
  @property()
  rel = ''

  /**
   * @internal Whether this row's own page is the one showing. Written by the
   * stack.
   */
  @property({ attribute: false })
  showingPage = false

  /**
   * Where the link opens, for rows that should open outside the current page.
   */
  @property()
  target = ''

  /**
   * Identifies the row to your event listeners.
   */
  @property()
  value = ''

  /**
   * Whether anything is slotted into `page`.
   *
   * State rather than a getter over `children`, for the reason `Menu.Item`
   * backs `hasSubmenu` the same way: a getter is read during `render()` with
   * nothing to re-read it, so a page a framework fills after the row's first
   * render would open with no caret on the row that leads to it.
   */
  @state()
  private page = false

  /** Whether anything is slotted under the label, read the way `page` is. */
  @state()
  private description = false

  /** Whether anything is slotted after the label, read the way `page` is. */
  @state()
  private end = false

  /**
   * Reads the children before each render, where they can be known.
   *
   * Not on the server, where there are none to read, nor while hydrating what
   * one sent, whose row carried no caret. `finishHydration` asks for the read
   * that skipped.
   */
  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* A list item only where its row shows. A row that holds the page showing
       passes that page's rows through, and a row off the page draws nothing,
       so neither is an item of the list. */
    const item = this.listed && this.onPage && !this.showingPage && !this.onPath
    hostAria(internalsOf(this), { role: item ? 'listitem' : '' })
    if (this.childrenKnown) {
      const named = (name: string): boolean =>
        this.knownChildren.some((child) => child.slot === name)
      this.page = named('page')
      this.description = named('description')
      this.end = named('end')
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    /* Once the row is first drawn, which for a page's row is when the page
       first shows: until then there is no row to name. */
    if (this.partNamed('item')) {
      auditName(
        this,
        /* A row that stopped drawing before the read, such as a page's row
           drawn before the stack said it is off the page showing, is read
           when it is next drawn. Null would say the host is the control,
           and the host has no words of its own. */
        () => this.partNamed('item') ?? undefined,
        'row',
      )
    }
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  /**
   * Re-reads whether a page is slotted, from whichever `page` slot is current.
   *
   * Bound in the template, on both of them. The row and the page it opens each
   * render a `slot[name="page"]`, and moving between them makes Lit build a new
   * slot and throw the old one away, which fires on its way out with nothing
   * assigned: a listener on the discarded one would clear the caret on every row
   * that has been drilled into and back out of. `Menu.Item.readSubmenu` carries
   * the same note.
   */
  private readonly readPage = (): void => {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot[name="page"]')
    this.page = (slot?.assignedElements().length ?? 0) > 0
  }

  /** Re-reads whether the line under the label or the words after it are filled. */
  private readonly readWords = (): void => {
    this.description = slotFilled(slotNamed(this.renderRoot, 'description'))
    this.end = slotFilled(slotNamed(this.renderRoot, 'end'))
  }

  /** What describes the row: the line under its label and the words after it. */
  private get describedBy(): string | typeof nothing {
    const ids = [this.description ? 'description' : '', this.end ? 'end' : '']
      .filter((id) => id !== '')
      .join(' ')
    return ids === '' ? nothing : ids
  }

  /** Moves focus onto the row itself. */
  focusItem(): void {
    this.partNamed('item')?.focus()
  }

  /**
   * Whether the row has focus, which makes it the row the keyboard is on.
   *
   * `Option` calls the same thing `active`. A page of rows holds no answer the
   * way a radio group does, only the row a reader has walked to, so focus is
   * the whole of what "the current one" can mean here. This is `Menu.Item`'s
   * reading word for word, and the two are one pattern: a menu that drills and
   * a drill-down are the same rows through the same controller.
   *
   * The focused node is found through every shadow root and asked whether it
   * is in this row's own, as `Menu.Item` does, so a drill-down inside another
   * component's shadow root still knows its current row.
   */
  get active(): boolean {
    const active = deepActiveElement()
    return active !== null && active.getRootNode() === this.renderRoot
  }

  /**
   * Whether the row has focus, the same as `active`.
   *
   * @deprecated Read `active`. Everywhere else in the library `selected` means
   * chosen out of a set, and a drill-down row is never chosen that way.
   */
  get selected(): boolean {
    return this.active
  }

  /** Fires `helix-before-select` for this row. */
  select(): void {
    this.choose()
  }

  /** Fires `helix-before-select`, and returns whether the choice stood. */
  private choose(): boolean {
    if (this.disabled) {
      return false
    }
    if (!this.dispatchEvent(new HelixBeforeSelectEvent({ value: this.value }))) {
      return false
    }
    /* A row that opens a page has chosen nothing, so nothing is said to
       stand: the drilldown shows the page and sends `helix-navigate`. Read
       from the children, because `page` waits for the next update. */
    if (![...this.children].some((child) => child.slot === 'page')) {
      this.dispatchEvent(new HelixSelectEvent({ value: this.value }))
    }
    return true
  }

  /**
   * A press on the row. On a link, a refused `helix-before-select` stops the link
   * from being followed, so a router can take the navigation.
   */
  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.choose() && this.linked) {
      event.preventDefault()
    }
  }

  /**
   * Space on a link presses it, which an anchor does not do on its own. Enter
   * is the anchor's, which fires a click and follows the link.
   */
  private readonly handleLinkKeydown = (event: KeyboardEvent): void => {
    if (event.key !== ' ') {
      return
    }
    event.preventDefault()
    if (!event.repeat) {
      ;(event.currentTarget as HTMLAnchorElement).click()
    }
  }

  /** Whether the row renders as a link. */
  private get linked(): boolean {
    return this.href !== '' && !this.disabled && !this.page
  }

  /**
   * The caret of a row that opens a page, as the `chevron` slot's fallback, so
   * an icon of your own replaces it by being slotted.
   */
  protected renderMark(): TemplateResult {
    return html`<slot name="chevron" aria-hidden="true"
      ><svg part="mark" data-mirror fill="currentColor" viewBox=${caretRight.viewBox} aria-hidden="true">
        ${unsafeSVG(caretRight.content)}
      </svg></slot
    >`
  }

  /**
   * Presses the row, as `click()` presses a native button: passed to the
   * control inside, which is what answers a click, so a script's `click()`
   * chooses the row, or follows its link, once.
   */
  override click(): void {
    const control = this.partNamed('item')
    if (control) {
      control.click()
    } else {
      super.click()
    }
  }

  protected override render(): TemplateResult | typeof nothing {
    /* A row above the page showing passes its page through as well: the row
       that opens the page showing is one of its page's rows, so without the
       slot it and every row below it leave the flat tree. */
    if (this.showingPage || this.onPath) {
      return html`<slot name="page" @slotchange=${this.readPage}></slot>`
    }
    if (!this.onPage) {
      return nothing
    }
    /* A real `<button>`, and `role="menuitem"` on it.
     *
     * A `<div role="button">` with a click handler cannot be activated from the
     * keyboard: Enter and Space are behavior the platform gives a real button
     * and gives nothing else. Same argument `Button` makes for rendering one
     * rather than reproducing it.
     *
     * `menuitem` because the stack says `role="menu"`, and a menu whose
     * children are buttons is not a menu: a reader would be told the count of
     * items by one role and the kind of them by the other.
     *
     * `aria-disabled` rather than `disabled`, so a row that cannot be chosen is
     * still reachable and still announces why. `select()` is what refuses.
     *
     * The page's slot stays while the row shows, in a hidden box, so a page
     * that arrives later is heard and the caret follows it. Nothing in it
     * paints: its rows are not on the page showing and draw nothing, and
     * anything else in it is hidden with the box.
     *
     * The description and the `end` words are hidden from the row's name and
     * named by its `aria-describedby`, which reads them all the same. The
     * description takes no box while it is empty, so a row without one lays
     * out as it did; `data-empty` says which it is. */
    const inside = html`<slot name="start"></slot>
      <span part="label"><slot></slot></span>
      <slot
        id="description"
        name="description"
        aria-hidden="true"
        ?data-empty=${!this.description}
        @slotchange=${this.readWords}
      ></slot>
      <slot id="end" name="end" aria-hidden="true" @slotchange=${this.readWords}></slot>
      ${this.page ? this.renderMark() : nothing}`
    /* One row, two tags, as `Menu.Item` writes them: the anchor carries the
       role and the tab stop, since a `menuitem` cannot contain a link. */
    const row = this.linked
      ? html`<a
          part="item"
          href=${this.href}
          target=${this.target || nothing}
          rel=${this.rel || nothing}
          ?download=${this.download}
          role=${this.listed ? nothing : 'menuitem'}
          aria-describedby=${this.describedBy}
          tabindex=${this.focusable ? '0' : '-1'}
          ?data-described=${this.description}
          @click=${this.handleClick}
          @keydown=${this.handleLinkKeydown}
        >${inside}</a>`
      : html`<button
          part="item"
          type="button"
          role=${this.listed ? nothing : 'menuitem'}
          aria-describedby=${this.describedBy}
          aria-disabled=${this.disabled ? 'true' : nothing}
          aria-haspopup=${this.page && !this.listed ? 'menu' : nothing}
          tabindex=${this.focusable ? '0' : '-1'}
          ?data-described=${this.description}
          @click=${this.handleClick}
        >${inside}</button>`
    return html`${row}
    <div hidden><slot name="page" @slotchange=${this.readPage}></slot></div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-drilldown-item': HelixHeadlessDrilldownItem
  }
}
