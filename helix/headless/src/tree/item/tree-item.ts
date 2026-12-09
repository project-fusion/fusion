import {
  auditNesting,
  customElement,
  HelixBeforeSelectEvent,
  HelixElement,
  HelixLoadEvent,
  MixinControllerOpen,
} from '@fusion.dev/helix-core'
import { caretDown, dotsSixVertical } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { html } from 'lit/static-html.js'
import { fromGrip } from '../grip.js'
import '../../checkbox/index.js'

/** Where an item stands in a move: the item being moved, or the one the drop indicator is beside. */
export type TreeItemMove = 'dragging' | 'drop-after' | 'drop-before'

/**
 * @summary One node in a tree.
 *
 * @description
 * `open` comes from `MixinControllerOpen`, the same state a disclosure holds,
 * so you can respond to a branch opening and control the state yourself. The
 * row renders `aria-expanded`.
 *
 * Each item is an element because it holds state: whether it is open, selected,
 * and focused.
 *
 * An item is a branch when an item is slotted into `children`, with
 * `slot="children"` on each nested item. This is detected on the client, so
 * server-rendered markup shows a leaf and the twisty appears on hydration.
 *
 * **`href` makes the whole row a link**, rendered as an `<a>`. Enter, middle
 * click, and the status bar then work anywhere on the row.
 *
 * Pressing a branch, or Enter or Space on it, opens or closes it. A branch with
 * a `value` is chosen as well and sends `helix-before-select`, unless the tree has
 * `nesting="heading"`, where a branch names the list under it, or
 * `selection-mode="leaf"`, where only the items at the ends are chosen.
 *
 * A `disabled` item is reached by the arrow keys and announced as unavailable,
 * and a press, Enter or Space on it does nothing.
 *
 * A closed branch's children are hidden until found: the browser's find and
 * Find search them, and the branch opens on the one that holds the match,
 * unless `helix-before-open` is canceled.
 *
 * A `lazy` item is a branch whose children you load when it opens: opening it
 * sends `helix-load`, the row says it is busy, and the children you add appear
 * in it. Remove `lazy` once they are in.
 *
 * **The `actions` slot holds the row's own controls**, such as a button that
 * opens a menu of what you can do with the item. A press, a key or a
 * right-click there stays with the control: it does not choose, open, follow
 * or move the row. The actions show while the pointer is over the row, while
 * the row has focus, and while focus is inside them. Tab moves from the focused
 * row into its actions and Shift+Tab back. Every other row's actions are
 * `inert`, so Tab leaves the tree after the focused row's. A row with actions
 * is named by its label alone, so the controls are not read as part of its
 * name. On a touch screen the first tap on a row chooses and focuses it, which
 * shows its actions.
 *
 * **In a `reorderable` tree, the row has a grip** at its far end, which a
 * pointer drags to move the item among its siblings. The tree says which item
 * is moving and where the drop indicator is, with the `dragging`,
 * `drop-before`, and `drop-after` states.
 *
 * @since 0.1.0
 * @status stable
 * @aliases TreeNode, Branch, Leaf
 * @documentation https://fusion.dev/design/components/tree
 *
 * @slot - The item's label. A nested item does not go here: give it `slot="children"`. In a development build, an item nested here is reported.
 * @slot actions - Controls for the row, after `end`, such as a button that opens a menu. Shown while the row is hovered or focused.
 * @slot chevron - Replaces the expand and collapse mark of a branch, such as with your own icon.
 * @slot children - Nested items, which make this a branch.
 * @slot end - Content after the label, at the far side of the row, such as a count or a state.
 * @slot start - Content before the label and after the chevron, such as a mark for the item.
 *
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before a branch closes, and cancelable.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before a branch opens, and cancelable.
 * @event {HelixBeforeSelectEvent} helix-before-select - Fired when the item is chosen, and cancelable. Canceling it changes nothing.
 * @event {HelixLoadEvent} helix-load - Fired when a `lazy` item opens, so you can load its children.
 * @event {ToggleEvent} toggle - Sent when the branch opens or closes, with `newState` and `oldState`.
 *
 * @csspart actions - The `actions` slot, which draws no box of its own. `inert` while the actions are not shown, which takes what it holds off the tab order and out of reach of the pointer.
 * @csspart check - The inert `Checkbox` that draws the check mark, inside `checkbox`.
 * @csspart check-box - Forwarded from the checkbox: the box drawn for its input.
 * @csspart check-control - Forwarded from the checkbox: its native input, inert.
 * @csspart check-feedback - Forwarded from the checkbox. Not shown, since a check mark is never wrong.
 * @csspart check-field - Forwarded from the checkbox: the row that holds its box.
 * @csspart check-hint - Forwarded from the checkbox. Not shown, since a check mark has no help.
 * @csspart check-label - Forwarded from the checkbox. Not shown, since the item's own label names it.
 * @csspart check-mark - Forwarded from the checkbox: the tick, or the dash while some of a branch's items are checked.
 * @csspart check-mark-checked - Forwarded from the checkbox: added to `check-mark` while the item is checked.
 * @csspart check-mark-dash - Forwarded from the checkbox: added to `check-mark` while it is the dash.
 * @csspart check-mark-indeterminate - Forwarded from the checkbox: added to `check-mark` while some of a branch's items are checked.
 * @csspart checkbox - What holds the check mark, in a tree with `selection-mode="multiple"`. A press on it checks the item.
 * @csspart checkbox-checked - Added to `checkbox` while the item is checked.
 * @csspart checkbox-mixed - Added to `checkbox` while some of a branch's items are checked.
 * @csspart grip - The handle a pointer drags to move the item, in a `reorderable` tree. Hidden from screen readers, which move the item with Alt and an arrow.
 * @csspart grip-mark - The icon on the grip.
 * @csspart group - The container for nested items.
 * @csspart item - The node, and the focus target unless `href` moves it to the row.
 * @csspart label - The label text.
 * @csspart row - The clickable label row, which is an `<a>` where `href` is set.
 * @csspart toggle - The expand and collapse control.
 *
 * @cssproperty --tree-level - How deep this row sits, counting from one as `aria-level` does, for the indent.
 *
 * @cssstate actions-shown - While the row's actions are shown: the row is hovered or focused, or focus is inside the actions.
 * @cssstate checked - While it is checked, in a tree with `selection-mode="multiple"`.
 * @cssstate dragging - The item is being moved, in a `reorderable` tree.
 * @cssstate drop-after - The item being moved goes after this one when it is dropped.
 * @cssstate drop-before - The item being moved goes before this one when it is dropped.
 * @cssstate loading - While a `lazy` item is open and its children have not arrived.
 * @cssstate mixed - While some of a branch's items are checked, in a tree with `selection-mode="multiple"`.
 * @cssstate open - While its children are shown.
 * @cssstate selected - While it is selected.
 * @cssstate settled - From the frame after it first renders, so a branch open from the start is drawn open, and only an opening grows its rows.
 */
@customElement('helix-headless-tree-item')
export class HelixHeadlessTreeItem extends MixinControllerOpen(HelixElement) {
  /**
   * @internal Set by the tree: whether the item draws a check mark and is
   * checked rather than selected, as under `selection-mode="multiple"`.
   */
  @property({ attribute: false })
  checkable = false

  /**
   * @internal Set by the tree in `selection-mode="multiple"`: whether the item
   * is checked, `mixed` for a branch some of whose items are.
   */
  @property({ attribute: false })
  checked: boolean | 'mixed' = false

  /**
   * Whether the item cannot be chosen, opened or followed. The arrow keys still
   * reach it, so a reader knows it is there.
   */
  @property({ reflect: true, type: Boolean })
  disabled = false

  /**
   * @internal Whether the row draws a grip, written by a `reorderable` tree.
   * No attribute: it is coordination between elements, as `focusable` is.
   */
  @property({ attribute: false })
  grip = false

  /**
   * @internal Set by the tree: whether a branch heads the list under it, as
   * under `nesting="heading"`, or is not chosen at all, as under
   * `selection-mode="leaf"`. Such a branch only opens and closes when it is
   * pressed.
   */
  @property({ attribute: false })
  heads = false

  /**
   * The URL this node links to. Setting it makes the row a link.
   *
   * Unset by default, and unreflected: a tree of choosable nodes is not a tree
   * of links, and an empty `href` written onto every row would be a link to the
   * current page on every item a consumer never asked to be one.
   */
  @property()
  href = ''

  /**
   * Whether the item is a branch whose children are loaded when it opens.
   *
   * Opening it sends `helix-load`. Add the children to its `children` slot,
   * and remove `lazy` once they are in, as Web Awesome's tree item does.
   */
  @property({ reflect: true, type: Boolean })
  lazy = false

  /**
   * The node's depth from the root. The tree counts it, so indentation needs no
   * nested CSS.
   *
   * **Read rather than written, and no attribute at all.** The tree counts the
   * items a row sits inside and assigns this on every sync, so a value declared
   * here is overwritten before the first paint: measured at `level="2"` on three
   * rows of a flat list, all three back to 1 with `--tree-level: 1` on every
   * row. It carried an attribute and a shipped example setting it for as long as
   * both existed, which is a depth a consumer could state and nothing would
   * honor. Depth in this tree is where a row is, not what it claims: a branch's
   * children go in its `children` slot, and that nesting is also what decides
   * which rows a shut branch hides and which row the outward arrow moves to.
   *
   * Not reflected either. The tree assigns this after it upgrades, so an
   * attribute here would be a change to markup the consumer rendered and
   * hydration would report it. The indent it drives is written onto the row
   * instead, inside the shadow root, which is not part of the tree React
   * hydrates.
   */
  @property({ attribute: false, type: Number })
  level?: number

  /**
   * @internal Where the item stands in a move, written by a `reorderable`
   * tree: the item being moved, or the one the drop indicator is beside.
   */
  @property({ attribute: false })
  move?: TreeItemMove | undefined

  /**
   * @internal The item's place among its siblings, counting from one, written
   * by the tree for `aria-posinset`, for the reason `level` gives.
   */
  @property({ attribute: false, type: Number })
  position?: number | undefined

  /**
   * The link's `rel` value, which describes how the linked page relates to this
   * one.
   *
   * Set by the consumer rather than derived from `target`: `noreferrer` is a
   * decision about their own analytics and a component should not make it for
   * them. `noopener` is not needed as a default either, since every browser
   * this library supports implies it for `target="_blank"` already.
   */
  @property()
  rel = ''

  /**
   * Whether this item is the current one.
   *
   * Not reflected, for the reason `level` above gives in full: the tree assigns
   * this after it upgrades, so the attribute would be a change to markup the
   * consumer rendered and hydration would report it. Mirroring to
   * `data-selected` on the host instead is the same fault under another name.
   *
   * The stylesheet reads it from the row inside this shadow root, because the
   * row is not part of the tree React hydrates.
   */
  @property({ type: Boolean })
  selected = false

  /**
   * @internal How many siblings the item has, itself included, written by the
   * tree for `aria-setsize`, for the reason `level` gives.
   */
  @property({ attribute: false, type: Number })
  setSize?: number | undefined

  /**
   * Where the link opens. Use it for a row that leaves the site.
   */
  @property()
  target = ''

  /**
   * @internal Whether this item holds the tree's single tab stop.
   */
  @state()
  focusable = false

  /**
   * Identifies the item to your code. It is sent in `helix-before-select`.
   */
  @property()
  value = ''

  /**
   * Whether anything is slotted into `children`.
   *
   * Read from the children before each render, so the first one draws the
   * twisty, and from the slot, which is what hears a child arrive later. Not on
   * the server, where `children` is undefined, nor while hydrating what one
   * sent.
   */
  @state()
  private branch = false

  /** Whether the pointer is over the row. */
  @state()
  private hovered = false

  /** Whether focus is on the row, or inside its actions. */
  @state()
  private focusedHere = false

  /** Whether the row's actions are shown and can be reached. */
  private get actionsShown(): boolean {
    return this.hovered || this.focusedHere
  }

  /**
   * @internal Whether an event began inside the row's actions, which keep
   * their presses and keys: the tree asks before it moves or chooses.
   */
  fromActions(event: Event): boolean {
    /* The slot, or the child assigned to it: a path through a slot names the
       slot in a browser, and happy-dom leaves it out. */
    const actions = this.partNamed('actions')
    return event
      .composedPath()
      .some(
        (node) =>
          node === actions ||
          (node instanceof Element && node.parentElement === this && node.slot === 'actions'),
      )
  }

  /**
   * Focus on this row or inside its actions shows them. Focus anywhere else,
   * such as on a nested row, does not. A move from the row into its actions is
   * a `focusout` and then a `focusin` in the same task, so the update between
   * them never draws.
   */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    const first = event.composedPath()[0]
    this.focusedHere =
      this.fromActions(event) || first === this.partNamed('item') || first === this.partNamed('row')
  }

  /**
   * **Read where focus is going, never cleared and set again.** The update a
   * `focusout` asks for runs before the browser moves focus on, so clearing
   * here made the actions `inert` under a Tab already headed into them, and
   * focus fell to the page. Measured in Chromium: Tab from a row landed on
   * `<body>`.
   */
  private readonly handleFocusOut = (event: FocusEvent): void => {
    this.focusedHere = this.intoActions(event.relatedTarget)
  }

  /** Whether a node is inside what is slotted into `actions`, read up the page's own tree to this item. */
  private intoActions(node: EventTarget | null): boolean {
    let at = node instanceof Node ? node : null
    while (at && at.parentNode !== this) {
      at = at.parentNode
    }
    return at instanceof Element && at.slot === 'actions'
  }

  private readonly handleRowEnter = (): void => {
    this.hovered = true
  }

  private readonly handleRowLeave = (): void => {
    this.hovered = false
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('focusin', this.handleFocusIn)
    this.addEventListener('focusout', this.handleFocusOut)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('focusin', this.handleFocusIn)
    this.removeEventListener('focusout', this.handleFocusOut)
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
    requestAnimationFrame(() => this.toggleState('settled', true))
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot[name="children"]')
    slot?.addEventListener('slotchange', () => {
      this.branch = slot.assignedElements().length > 0
    })
    /* An item nested without `slot="children"` lands in the label and is drawn
       as words. Said once, in development builds only, and also as the label
       changes, for an item a framework adds later. */
    auditNesting(this, 'children')
    this.renderRoot
      .querySelector<HTMLSlotElement>('[part="label"] > slot')
      ?.addEventListener('slotchange', () => auditNesting(this, 'children'))
  }

  /**
   * @internal Whether pressing this branch chooses it as well as opening or
   * closing it: it has a value and does not head its list. Read by the tree
   * for Enter and Space.
   */
  get choosable(): boolean {
    return this.value !== '' && !this.heads && !this.checkable && !this.disabled
  }

  /**
   * @internal Whether this row holds children, read by the tree, which moves
   * and opens differently for a branch. Public rather than protected because
   * the tree is another element and there is no other way across; not a
   * consumer's to read, and there is nothing to set: it is what the `children`
   * slot was given, which is the markup they already wrote.
   */
  get isBranch(): boolean {
    return this.branch || this.lazy
  }

  /**
   * Moves focus to this node.
   *
   * Which element that is moves with `href`: the thing carrying `treeitem` is
   * the thing the tree's roving tab stop lives on, and with a link that is the
   * row rather than the wrapper around it.
   */
  focusItem(): void {
    /* `preventScroll`, because the browser's own answer to a focus is to walk
       every scrollable ancestor and reveal the element, which is
       `scrollIntoView` by another route and takes the page with it. The root
       calls `scrollItemIntoView` on the next line precisely to avoid that, and
       without this the careful call arrives after the thing it exists to
       prevent has already happened. */
    this.focusTarget?.focus({ preventScroll: true })
  }

  /** @internal The element that takes focus for this node, read by the tree. */
  get focusTarget(): HTMLElement | null | undefined {
    return this.renderRoot?.querySelector<HTMLElement>(
      this.href === '' ? '[part="item"]' : '[part="row"]',
    )
  }

  /** Selects this node and sends `helix-before-select`. A disabled node sends nothing. */
  select(): void {
    if (this.disabled) {
      return
    }
    this.dispatchEvent(new HelixBeforeSelectEvent({ value: this.value }))
  }

  /**
   * Chooses this node, as a press or Enter does.
   *
   * Selecting and following are two things and this is where they meet, so the
   * pointer and the keyboard take one path to the same end. The tree calls this
   * rather than `select` for the keyboard, or a nav tree whose rows are links
   * could be walked with the arrows and never entered: choosing announces a
   * value and nothing listens for it.
   */
  activate(): void {
    if (this.disabled) {
      return
    }
    this.select()
    this.follow()
  }

  /**
   * Opens or closes a branch, unless the item is disabled.
   *
   * Every press and key that opens a branch comes through here, so `disabled`
   * holds for all of them. A script can still set `open`.
   */
  override toggleOpen(): boolean {
    return this.disabled ? false : super.toggleOpen()
  }

  /**
   * Follows a link slotted into the name, if there is one.
   *
   * A row is wider than the words in it: the indent, the padding, and with the
   * chevron at the far end most of the row's width are all outside the anchor,
   * so a reader who pressed the row anywhere but on the text got nothing. The
   * words are the consumer's own content and this does not rewrite them, so
   * what it does instead is press the link they put there.
   *
   * The consumer's anchor rather than an `href` of this element's own,
   * deliberately: a framework's link component is what carries prefetching and
   * client-side routing, and a plain `<a href>` rendered in here would be a
   * full page load on a site that had neither. A synthetic click is what those
   * components listen for, so both keep working.
   *
   * `querySelector` on the light DOM, not the render root: the link is the
   * consumer's, and it is scoped to this item's own name rather than to the
   * whole subtree, or a branch would follow the first link belonging to one of
   * its children.
   */
  private follow(): void {
    /* Its own row first, where `href` made one. Pressed with a pointer the
       anchor has already navigated and this never runs; from the keyboard it
       has not, because the tree calls `preventDefault` on every key it handles
       and that is what would otherwise swallow Enter on a link. */
    const own = this.renderRoot?.querySelector<HTMLAnchorElement>('a[part="row"]')
    if (own) {
      own.click()
      return
    }
    for (const node of this.children) {
      if (node.slot !== '') {
        continue
      }
      const link =
        node instanceof HTMLAnchorElement ? node : node.querySelector<HTMLAnchorElement>('a[href]')
      if (link) {
        link.click()
        return
      }
    }
  }

  /**
   * A search found a match among the closed branch's children, and shows it
   * next: the browser's find or Find. The branch opens, and where the page
   * refuses, its children are hidden again once the search has shown them, as
   * Accordion's section is.
   */
  private readonly handleBeforeMatch = (event: Event): void => {
    if (this.open || this.requestOpen(true)) {
      return
    }
    const group = event.currentTarget as HTMLElement
    const observer = new MutationObserver(() => {
      observer.disconnect()
      if (!this.open && !group.hasAttribute('hidden')) {
        group.setAttribute('hidden', 'until-found')
      }
    })
    observer.observe(group, { attributeFilter: ['hidden'] })
  }

  /** A press on the check mark checks the item and leaves a branch as it is. */
  private readonly handleCheckClick = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    this.select()
  }

  private readonly handleToggleClick = (event: MouseEvent): void => {
    /* Only where the row is a link, and then it has to stop: the row would
       navigate away from the branch the reader was trying to open. Without an
       `href` the whole row toggles, which is what a tree of folders wants, so
       there is nothing here to intercept. */
    event.preventDefault()
    event.stopPropagation()
    this.toggleOpen()
  }

  private readonly handleRowClick = (event: MouseEvent): void => {
    /* A press in the actions is the control's. Inside a link row, a press that
       landed on no control of its own would follow the link, so that one is
       stopped here; a press on a button is the button's, and left alone. */
    if (this.fromActions(event)) {
      if (this.href !== '' && !this.landedOnControl(event)) {
        event.preventDefault()
      }
      return
    }
    /* A press on the grip is the tree's, which picks the item up: it neither
       chooses the row nor follows its link. */
    if (fromGrip(event)) {
      event.preventDefault()
      return
    }
    /* A press that landed on a link is that link's, whichever branch of this
       runs, and the test has to be made on both sides. A row can hold a link in
       its `end` slot, and asked on one side only, pressing that link collapses
       the branch on the way out: one press, `open` false and the route
       changed. */
    const onLink = event.composedPath().some((node) => node instanceof HTMLAnchorElement)

    /* A branch that is also a link goes where it points, and its chevron is
       what opens it. A branch that is not toggles from anywhere in the row, and
       is chosen as well where it has a value and does not head its list, so a
       tree of folders can report the folder a reader picked. */
    if (this.disabled) {
      event.preventDefault()
      return
    }
    if (this.isBranch && this.href === '') {
      if (!onLink) {
        if (this.choosable) {
          this.select()
        }
        this.toggleOpen()
      }
      return
    }
    this.select()
    /* Following it here as well would follow it twice and, where a consumer's
       router is listening, route twice. */
    if (!onLink) {
      this.follow()
    }
  }

  /** Whether a press inside the actions landed on a control, which then acts on it instead of the row's link. */
  private landedOnControl(event: Event): boolean {
    const row = this.partNamed('row')
    for (const node of event.composedPath()) {
      if (node === row) {
        return false
      }
      if (
        node instanceof HTMLElement &&
        (node.matches('a[href], button, input, label, select, summary, textarea') ||
          node.getAttribute('role') === 'button')
      ) {
        return true
      }
    }
    return false
  }

  /**
   * The expand and collapse mark of a branch, as the `chevron` slot's
   * fallback, so an icon of your own replaces it by being slotted.
   */
  protected renderToggle(): TemplateResult {
    return html`<slot
      name="chevron"
      aria-hidden="true"
      @click=${this.href === '' ? nothing : this.handleToggleClick}
      ><svg part="toggle" fill="currentColor" viewBox=${caretDown.viewBox} aria-hidden="true">
        ${unsafeSVG(caretDown.content)}
      </svg></slot
    >`
  }

  /**
   * The check mark, in a tree with `selection-mode="multiple"`: the library's
   * own `Checkbox`, so the box is the one every form draws, and `inert`.
   *
   * **Inert, because the row is the control.** The row is a `treeitem` that
   * says checked, unchecked or mixed in a multiselectable tree, and a tree is
   * one tab stop moved by the arrow keys. A live checkbox in it would be a
   * second control read inside every row and a tab stop of its own. `inert`
   * takes the box out of focus, out of the accessibility tree and out of
   * hit testing, so it only draws. In a shadow root it joins no form either.
   *
   * **The press lands on the span around it.** An inert element is not a
   * target, so a press on the box goes to the span under it, which checks the
   * row, as a press on the box always has.
   */
  private renderCheckbox(): TemplateResult | typeof nothing {
    if (!this.checkable) {
      return nothing
    }
    const mixed = this.checked === 'mixed'
    const checkbox = this.tag('checkbox')
    return html`<span
      part="checkbox${mixed ? ' checkbox-mixed' : this.checked ? ' checkbox-checked' : ''}"
      aria-hidden="true"
      @click=${this.handleCheckClick}
      ><${checkbox}
        part="check"
        exportparts="box: check-box, control: check-control, feedback: check-feedback,
          field: check-field, hint: check-hint, label: check-label, mark: check-mark,
          mark-checked: check-mark-checked, mark-dash: check-mark-dash,
          mark-indeterminate: check-mark-indeterminate"
        inert
        .checked=${this.checked === true}
        .indeterminate=${mixed}
      ></${checkbox}></span
    >`
  }

  /** Everything inside the row, which is the same whichever element it is. */
  private renderRow(): TemplateResult {
    return html`${this.isBranch ? this.renderToggle() : nothing}${this.renderCheckbox()}
      <slot name="start"></slot>
      <span part="label" id="label"><slot></slot></span>
      <slot name="end"></slot>
      <slot
        name="actions"
        part="actions"
        ?inert=${!this.actionsShown}
        @slotchange=${() => this.requestUpdate()}
      ></slot>${
        this.grip && !this.disabled
          ? html`<span part="grip" aria-hidden="true"
              ><svg part="grip-mark" fill="currentColor" viewBox=${dotsSixVertical.viewBox}>
                ${unsafeSVG(dotsSixVertical.content)}
              </svg></span
            >`
          : nothing
      }`
  }

  /**
   * Mirrors the chosen state where a stylesheet can select on it.
   *
   * **A custom state, never a reflected `selected` attribute.** The parent
   * writes this: a listbox choosing a row, a tab strip moving the tab, a radio
   * group answering for its set. Reflected, that puts the element's own
   * bookkeeping onto markup a consumer wrote and a consumer's server never sent,
   * which React reconciles and reports as a mismatch, and which a serialized
   * element pasted back declares as a choice nobody made. `ElementInternals`
   * holds it instead, where it is not in the DOM at all.
   *
   * Reading `selected` is unaffected and so is writing it: the attribute still
   * seeds the property, which is what `<helix-headless-tree-item selected>` in
   * a consumer's markup means. What stops is the write back.
   */
  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('selected', this.selected)
    this.toggleState('checked', this.checkable && this.checked === true)
    this.toggleState('mixed', this.checkable && this.checked === 'mixed')
    this.toggleState('loading', this.open && this.lazy)
    this.toggleState('dragging', this.move === 'dragging')
    this.toggleState('drop-after', this.move === 'drop-after')
    this.toggleState('drop-before', this.move === 'drop-before')
    this.toggleState('actions-shown', this.actionsShown)
    if (this.childrenKnown) {
      this.branch = this.knownChildren.some((child) => child.slot === 'children')
    }
  }

  /** Asks for a lazy branch's children when it opens. */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('open') && this.open && this.lazy) {
      this.dispatchEvent(new HelixLoadEvent())
    }
  }

  protected override render(): TemplateResult {
    /* Where the semantics sit, which `href` decides.
     *
     * A link row carries them itself and the wrapper drops to `none`, because
     * an anchor cannot contain the group: the group holds more anchors and
     * nesting them is invalid markup that no assistive technology reads the way
     * it looks. So the row becomes the `treeitem` and the group becomes its
     * sibling, which is the navigation flavor of the pattern.
     *
     * Without one, nothing changes: the wrapper is the `treeitem` and holds the
     * group, which is what an `<li>` holding a `<ul>` is. */
    const linked = this.href !== ''
    /* The indent falls back to one, because a row has to be drawn somewhere and
       the outermost column is where an uncounted row belongs. */
    const level = this.level ?? 1
    /* **`aria-level` does not, because a depth is a claim and `1` is the wrong
       one.** The tree counts a row's ancestors to assign `level`, and a server
       has no tree to walk: it served `aria-level="1"` on all fourteen rows of a
       three-deep example, so a screen reader was told a flat list where the
       markup holds a nested one. Absent is "unknown", which is the answer this
       library reaches for everywhere else and the one `Data Table`'s own server
       spec argues for `aria-colcount` in the same words: a reader told nothing
       falls back to the structure, and the structure is right here, each nested
       row sitting inside its parent's `group` in the flattened tree. A reader
       told `1` has been overruled with something false.

       `TreeRoot.syncItems` writes the depth through `whenHydrated`, so the
       render after hydration is what fills this in. */
    const depth = this.level ?? nothing
    /* Its place among its siblings, by the same argument: counted by the tree,
       absent until it has. */
    const position = this.position ?? nothing
    const size = this.setSize ?? nothing
    const expanded = this.isBranch ? (this.open ? 'true' : 'false') : nothing
    /* Checked rather than selected in a tree of check marks, which is the tree
       pattern's checkbox reading: a reader hears "checked", "not checked" or
       "partially checked". */
    const chosen = this.checkable ? undefined : this.selected ? 'true' : 'false'
    const checked = this.checkable
      ? this.checked === 'mixed'
        ? 'mixed'
        : String(this.checked)
      : undefined
    const busy = this.open && this.lazy ? 'true' : nothing
    const off = this.disabled ? 'true' : nothing
    /* **A render the tree has not reached holds the stop open.** `focusable` is
       the tree's word and the tree reads its rows to say it, so on a server no
       row has it and a bare `'-1'` served a tree the keyboard could not enter
       at all. Untold, every row is a stop, which is what a document with no
       script does anyway, there being no arrow keys to move a single stop with
       until one arrives. `childrenKnown` is the test `FilterInput.Chip` uses in
       the same words, a server and the render that has to be its, so a browser
       draws what it drew before. */
    const tabIndex = this.focusable || !this.childrenKnown ? '0' : '-1'
    /* **A row with actions is named by its label.** A `treeitem` takes its name
       from what it holds, so a menu button in the row was read into it: "Report
       More actions". Only then, so a row without actions keeps reading its
       marks as it always has. */
    const named = this.knownChildren.some((child) => child.slot === 'actions') ? 'label' : nothing

    return html`<div
        part="item"
        role=${linked ? 'none' : 'treeitem'}
        aria-expanded=${linked ? nothing : expanded}
        aria-selected=${linked ? nothing : (chosen ?? nothing)}
        aria-checked=${linked ? nothing : (checked ?? nothing)}
        aria-disabled=${linked ? nothing : off}
        aria-busy=${linked ? nothing : busy}
        aria-level=${linked ? nothing : depth}
        aria-posinset=${linked ? nothing : position}
        aria-setsize=${linked ? nothing : size}
        aria-labelledby=${linked ? nothing : named}
        tabindex=${linked ? nothing : tabIndex}
      >
        ${
          linked
            ? html`<a
                part="row"
                role="treeitem"
                href=${this.disabled ? nothing : this.href}
                target=${this.target || nothing}
                rel=${this.rel || nothing}
                aria-expanded=${expanded}
                aria-selected=${chosen ?? nothing}
                aria-checked=${checked ?? nothing}
                aria-disabled=${off}
                aria-busy=${busy}
                aria-level=${depth}
                aria-posinset=${position}
                aria-setsize=${size}
                aria-labelledby=${named}
                tabindex=${tabIndex}
                style="--tree-level: ${level}"
                @click=${this.handleRowClick}
                @pointerenter=${this.handleRowEnter}
                @pointerleave=${this.handleRowLeave}
              >${this.renderRow()}</a>`
            : html`<div
                part="row"
                style="--tree-level: ${level}"
                @click=${this.handleRowClick}
                @pointerenter=${this.handleRowEnter}
                @pointerleave=${this.handleRowLeave}
              >${this.renderRow()}</div>`
        }
        <!-- Inside the treeitem, not beside it. As a sibling, the row's
             \`aria-expanded\` describes a group the row does not own and the
             branch reports children it has no relationship to. The pattern is
             \`treeitem\` containing \`group\`, which is also what an \`<li>\`
             holding a \`<ul>\` is. -->
        <div
          part="group"
          role=${this.open ? 'group' : nothing}
          hidden=${this.open ? nothing : 'until-found'}
          @beforematch=${this.handleBeforeMatch}
        >
          <slot name="children"></slot>
        </div>
      </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-tree-item': HelixHeadlessTreeItem
  }
}
