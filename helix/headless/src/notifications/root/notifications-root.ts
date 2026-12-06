import {
  assignSlots,
  ChildrenController,
  customElement,
  DelayController,
  deepContains,
  focusableElements,
  formatWords,
  HelixElement,
  HelixLoadMoreEvent,
  hostAria,
  internalsOf,
  LayoutMotionController,
  MixinCollection,
  markRegion,
  numberConverter,
  rovingStop,
  UpgradeController,
  whenHydrated,
  words,
} from '@fusion.dev/helix-core'
import { feedStep } from '@fusion.dev/helix-core/notifications'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { HelixBeforeReadEvent, HelixReadEvent } from '../events/index.js'
import type { HelixHeadlessNotificationGroup } from '../group/notification-group.js'
import type { HelixHeadlessNotification } from '../notification/notification.js'

/**
 * @summary A feed of notifications, each marked read or unread.
 *
 * @description
 * Notifications are slotted children. Each one is your own markup, with an
 * avatar, a link, or a button in it. Feeds usually hold tens of items, so
 * writing them out lets an item hold anything.
 *
 * The list does not virtualize. Windowing needs the list to own the data, and
 * here you own it, so N notifications are N elements. For a feed of thousands,
 * use a data table with a custom cell.
 *
 * Read state is reported to you. Marking read goes from the root to the item
 * and from the item to you, so a canceled `helix-before-read` changes nothing,
 * and if you own `read`, nothing changes until you set it. `helix-read` follows
 * each change that stood. `unread` is derived from
 * the items and written to an attribute, so a stylesheet and a badge can both
 * use it without counting.
 *
 * **The feed is one `Tab` stop for its rows.** It is an APG feed: the list is
 * a `feed`, busy while `loading` is set, and each row is an `article` that
 * takes focus itself and is read by its label. `ArrowDown` and `ArrowUp` move to the next and the
 * previous row, `Home` and `End` to the first and the last, and `PageDown` and
 * `PageUp` move a row on or back from anywhere inside one, as in the APG feed
 * pattern. The controls inside a row stay in the `Tab` order.
 *
 * **Keyboard.**
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Up | On a row, moves to the next or the previous row. |
 * | Home, End | On a row, moves to the first or the last row. |
 * | Page Down, Page Up | From anywhere in a row, moves to the next or the previous row. |
 * | Control+End | From anywhere in the feed, moves to the first control after it on the page. |
 * | Control+Home | From anywhere in the feed, moves to the nearest control before it on the page. |
 * | Tab | Moves through the controls in a row, and on out of the feed. |
 *
 * **A notification that arrives says so.** Unread rows added above the rows
 * there were are counted in the live region,
 * "1 new notification", in `arrived-label`.
 *
 * **`load-more` adds a button after the list** that sends `helix-load-more`,
 * for a feed that holds one page of a longer list. Append the next page in
 * your listener. While the feed is loading the button stays, so focus stays on
 * it, and it is `aria-disabled` and sends nothing.
 *
 * **`error-text` says a page could not be fetched**, such as "Could not load
 * notifications": it shows under the rows there are, in the `error` part, in
 * place of the empty and loading lines, and a screen reader hears it. Clear it
 * when you ask again.
 *
 * @since 0.1.0
 * @status stable
 * @category feedback
 * @aliases Notification feed, Inbox, Activity
 * @use A record of events you can return to and mark read.
 * @instead toast - A message that leaves on its own.
 * @anatomy header
 * @anatomy mark-all?
 * @anatomy notification
 * @practice Set `loading` while the next page is on its way, and take `load-more` off once there is none. - Rows that arrive while `loading` is set are not announced as new.
 * @practice Set `total` when the feed holds one page of a longer list. - Each row then says its place in the whole list.
 * @documentation https://fusion.dev/design/components/notifications
 *
 * @slot - The notifications.
 * @slot empty - Replaces the words of `empty-text` in the `empty` part, such as a picture and a line of your own. The live region still says `empty-text`.
 * @slot error - Content shown after `error-text` in the `error` part, such as a button that tries again.
 * @slot footer - Below the list, for a link to everything.
 * @slot header - Above the list, for a title and the mark-all control.
 * @slot loading - Replaces the words of `loading-text` in the `loading` part, such as a loader. The live region still says `loading-text`.
 *
 * @event {HelixBeforeReadEvent} helix-before-read - Fired by an item when it is about to be marked read or unread, and by the feed before everything is marked read. Cancelable.
 * @event {HelixDismissEvent} helix-dismiss - Fired when the user dismisses a row. The row dispatches it, and you can listen for it on the feed. Cancelable: cancel it to keep the row.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired when a reader presses the `load-more` button, asking for the next page of the feed.
 * @event {HelixReadEvent} helix-read - Fired by an item after it is marked read or unread, and by the feed after everything is marked read.
 *
 * @csspart empty - Shown when there is nothing in the feed.
 * @csspart error - Shown while `error-text` is set, under any rows there are, in place of the empty and loading lines.
 * @csspart footer - The region below the list.
 * @csspart header - The region above the list.
 * @csspart list - The list itself, a `feed` whose rows are its articles.
 * @csspart live - A copy of the empty, loading and error messages, in a live region that screen readers announce when they change. Visually hidden in the styled tier.
 * @csspart loading - Shown while the feed is loading.
 * @csspart mark-all - The control that marks everything read.
 * @csspart more - The button after the list that asks for more, while `load-more` is set. It is `aria-disabled` while the feed is loading.
 *
 * @cssproperty --notifications-move-duration - How long a row or a group takes to slide to its new place when one before it arrives or goes, or to fade in. Unset, nothing moves.
 * @cssproperty --notifications-move-easing - The curve a row slides and fades in along.
 *
 * @cssstate empty - While the feed holds no notification and is not loading, and `error-text` is not set. Never on the server, which cannot count the rows.
 * @cssstate error - While `error-text` is set.
 * @cssstate loading - While `loading` is set.
 * @cssstate media - While a notification in the list holds something in its media slot, so every row keeps that column.
 * @cssstate unread - While any notification in the feed is unread.
 */
@customElement('helix-headless-notifications')
export class HelixHeadlessNotifications extends MixinCollection(HelixElement) {
  /**
   * Nothing is assigned by name, so the items land in a list and the rest does not.
   *
   * `role="listitem"` under anything but a `list` is a list item belonging to
   * nothing, and the items are ordinary children a consumer writes with no
   * `slot`. Manual assignment is the only way to wrap them without editing the
   * consumer's markup, which is a change a React consumer's hydration reports
   * and does not patch up.
   */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixElement.shadowRootOptions,
    slotAssignment: 'manual',
  }

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-notifications': { markAllLabel: 'Alle als gelesen markieren' } })`.
   * A notification's own words are under `helix-notification`.
   */
  static words = 'helix-notifications'

  /**
   * What the feed says when unread notifications arrive, with `{count}` the
   * number of them. Empty it to say nothing.
   */
  @words
  @property({ attribute: 'arrived-label' })
  arrivedLabel = '{count, plural, one {# new notification} other {# new notifications}}'

  /**
   * What the feed says when a page of it could not be loaded, such as after a
   * request to a server fails. Empty, null or no attribute is no error, so
   * removing the attribute clears it.
   *
   * Set, it shows under the rows there are, in place of `empty-text` and
   * `loading-text`, and a screen reader hears it. Clear it when you ask again.
   */
  @property({ attribute: 'error-text' })
  errorText: string | null = ''

  /** The region's name where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Notifications'

  /**
   * The feed's name, read by screen readers.
   */
  @property()
  label = ''

  /**
   * The old name of `error-text`, read only where a page sets it.
   *
   * @deprecated Use `error-text`. Removed in the next release.
   */
  @property({ attribute: 'load-error' })
  loadError?: string | null

  /**
   * Whether to draw a button after the list that asks for the next page, by
   * sending `helix-load-more`. Take it off once there is nothing more.
   */
  @property({ attribute: 'load-more', type: Boolean })
  loadMore = false

  /**
   * The text of the `load-more` button.
   */
  @words
  @property({ attribute: 'load-more-label' })
  loadMoreLabel = 'Load more'

  /**
   * Whether to draw a control that marks everything read.
   */
  @property({ attribute: 'mark-all', type: Boolean })
  markAll = false

  /**
   * Label for the mark-all control.
   */
  @words
  @property({ attribute: 'mark-all-label' })
  markAllLabel = 'Mark all as read'

  /**
   * How many notifications there are in all, where the feed holds only some of
   * them, read as each row's `aria-setsize`. `-1` says the count is unknown.
   *
   * Unset, the browser counts the rows it can see, which is right for a feed
   * that holds everything.
   */
  @property({ converter: numberConverter('total', undefined) })
  total?: number

  /**
   * How many items are unread, counted from the items themselves.
   *
   * Read-only because it is derived: a count the consumer could set is a second
   * source of truth for something the items already know.
   *
   * `:state(unread)` says whether any are, for a stylesheet. Nothing writes the
   * count to an attribute: the host belongs to the consumer's markup, and an
   * attribute written on upgrade is a mismatch in React's hydration report.
   */
  get unread(): number {
    return this.items.filter((item) => !item.read).length
  }

  /**
   * The notifications in the feed, in the order they are written.
   *
   * **Through a group as well as beside one**, because a feed may be cut into
   * named piles and the rows inside them are still the feed's rows: `unread`
   * counts them and `markEveryoneRead` moves them. A group that renders only its
   * first row while folded is still holding the rest, and a badge that dropped
   * to what was on screen would fall every time somebody folded something.
   *
   * One level, not a walk. A group inside a group is not a thing this family
   * has, and a recursive read here would invent one.
   *
   * `?? []` is the server. Lit's element shim carries attributes and not a tree,
   * so `children` is undefined there, and this getter is reached from `unread`
   * during the first update.
   */
  get items(): HelixHeadlessNotification[] {
    const isItem = (child: Element): child is HelixHeadlessNotification =>
      'isNotification' in child && (child as HelixHeadlessNotification).isNotification === true
    return this.knownChildren.flatMap((child) => {
      if (isItem(child)) {
        return [child]
      }
      const grouped = 'isNotificationGroup' in child ? [...(child.children ?? [])] : []
      return grouped.filter(isItem)
    })
  }

  /**
   * The content assigned to the list slot: the rows and the groups, in the
   * order they are written.
   *
   * Not `items`, which reaches through a group to the rows inside it. Assigning
   * those would lift them out of the group that is arranging them and hand the
   * feed a flat list again.
   */
  get rows(): Element[] {
    return this.knownChildren.filter(
      (child) =>
        ('isNotification' in child && child.isNotification === true) ||
        'isNotificationGroup' in child,
    )
  }

  /**
   * Slides the rows and groups to their places when one arrives or goes, and
   * fades in a row that arrives, as `List` does, timed from
   * `--notifications-move-duration` and `--notifications-move-easing`.
   */
  protected readonly motion = new LayoutMotionController(this, {
    items: () => this.rows.filter((row): row is HTMLElement => row instanceof HTMLElement),
    leaving: () => this.partNamed('list'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--notifications-move-duration'),
        easing: style.getPropertyValue('--notifications-move-easing'),
      }
    },
  })

  /**
   * The groups written into the feed, in the order they are written.
   *
   * Only the ones that can fold answer to `foldEveryGroup`, but this is every
   * group: a consumer counting their sections should not have to know which of
   * them happen to be collapsible.
   */
  get groups(): HelixHeadlessNotificationGroup[] {
    return this.knownChildren.filter(
      (child): child is HelixHeadlessNotificationGroup => 'isNotificationGroup' in child,
    )
  }

  /**
   * Collapses every collapsible group, and returns how many changed.
   *
   * **A command, not a second place the state lives.** A group owns whether it
   * is folded; this asks all of them at once. The alternative, a property on the
   * feed that groups read, gives two answers to one question the moment a reader
   * unfolds one of them, and then neither is wrong and neither is right.
   *
   * **Through each group's own request**, so one refusal refuses one group: a
   * `helix-before-open` or `helix-before-close` prevented on a group leaves that
   * group where it was and the rest still move. `markEveryoneRead` takes the
   * same route for the same reason.
   *
   * **And unlike that one, this announces nothing of its own.** Marking read is
   * usually a round trip, so a feed-level `helix-before-read` lets a consumer
   * refuse the whole operation before any of it starts. Folding is not: it is where the
   * reader is looking, it reaches no server, and an event nobody can meaningfully
   * refuse is a channel that exists to be ignored.
   *
   * A group that is not `collapsible` is left alone rather than counted as
   * refusing, because it was never asked.
   */
  foldEveryGroup(folded = true): number {
    let moved = 0
    for (const group of this.groups) {
      if (!group.collapsible || group.open !== folded) {
        continue
      }
      if (group.requestOpen(!folded)) {
        moved += 1
      }
    }
    return moved
  }

  /**
   * Marks every unread item read, and returns how many changed.
   *
   * **Through each item's own request rather than by writing its property**,
   * which is what makes one refusal refuse one item: a consumer who owns some
   * items and not others gets the right answer for each, and a server that
   * rejects one does not silently mark the rest.
   */
  markEveryoneRead(): number {
    if (!this.dispatchEvent(new HelixBeforeReadEvent({ read: true }))) {
      return 0
    }
    let moved = 0
    for (const item of this.items) {
      if (!item.read && item.markRead(true)) {
        moved += 1
      }
    }
    this.requestUpdate()
    this.dispatchEvent(new HelixReadEvent({ read: true }))
    return moved
  }

  /** Items arrive from the light DOM, which changes no property here. */
  private readonly handleSlotChange = (): void => {
    this.assign()
    this.requestUpdate()
  }

  /**
   * Hears a row arrive after the render. The list slot is assigned by hand, so
   * a new row is in no slot and sends no `slotchange`: without this it was
   * drawn nowhere and an emptied feed kept saying it was empty. A row added to
   * a group is the group's to hear, and the group asks the feed to count again.
   */
  protected readonly childWatch = new ChildrenController(this, this.handleSlotChange)

  /**
   * Hears a row upgrade after it arrived. A row is known by its marker, which
   * an element that has not upgraded lacks, so the row was assigned nowhere.
   */
  protected readonly upgradeWatch = new UpgradeController(this, this.handleSlotChange)

  /**
   * An item's own read event, heard on the way past, so the count follows.
   *
   * `unread` is derived from the items and nothing about an item changing tells
   * Lit to look again. Not stopped: the event is the consumer's to hear, and
   * this element is a bystander that happens to need to redraw.
   */
  /* The notification rather than the request, so the count is read after
     the item has applied the change and the badge never trails by one. */
  private readonly handleRead = (): void => {
    this.requestUpdate()
  }

  private assign(): void {
    const root = this.renderRoot
    const list = root?.querySelector?.<HTMLSlotElement>('slot[name="items"]')
    if (!list?.assign) {
      return
    }
    /* Hydrating a server's root, which routes by name: each row is sent to
       the list, and the header, the footer and the two status lines already
       name theirs. */
    if (this.assignsByName) {
      for (const row of this.rows) {
        this.route(row, 'items')
      }
      return
    }
    /* Each row to the list and every other child to the slot it names, though
       never to the list, through core's `assignSlots`, which leaves a slot
       alone that already holds what it would be given. */
    const rows = this.rows
    assignSlots(root, this.children, (child) =>
      rows.includes(child) ? 'items' : child.getAttribute('slot') === 'items' ? '' : undefined,
    )
  }

  /** The row `Tab` stops on, once a reader has been to one. */
  private stopRow: HelixHeadlessNotification | undefined

  /**
   * The rows a reader can reach with the keys: every row in the feed, in order,
   * less the ones a folded group renders nowhere.
   */
  private get reachable(): HelixHeadlessNotification[] {
    return this.items.filter((row) => !('assignedSlot' in row) || row.assignedSlot !== null)
  }

  /** The row whose own box is the element focus is on, if it is one. */
  private rowFocused(target: EventTarget | undefined): HelixHeadlessNotification | undefined {
    return this.reachable.find((row) => rowBox(row) === target)
  }

  /** A row taking focus becomes the feed's stop, so `Tab` comes back to it. */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    const row = this.rowFocused(event.composedPath()[0])
    if (row && row !== this.stopRow) {
      this.stopRow = row
      this.rove()
    }
  }

  /**
   * Moves between rows.
   *
   * The arrows and `Home` and `End` only from a row's own box, so a control in
   * a row keeps its keys. `PageDown` and `PageUp` from anywhere in a row, which
   * is how the APG feed pattern moves on from inside an article.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.metaKey) {
      return
    }
    if (event.ctrlKey) {
      this.leave(event)
      return
    }
    const rows = this.reachable
    const from = event.composedPath()[0]
    const own = this.rowFocused(from)
    const inside = own ?? rows.find((row) => from instanceof Node && deepContains(row, from))
    if (!inside) {
      return
    }
    const to = feedStep(event.key, rows.indexOf(inside), rows.length, own !== undefined)
    if (to === undefined) {
      return
    }
    event.preventDefault()
    const next = rows[to]
    if (next) {
      this.stopRow = next
      this.rove()
      rowBox(next)?.focus()
    }
  }

  /**
   * `Control+End` and `Control+Home`, which leave the feed for the first
   * control after it or the nearest one before it, as the APG feed pattern
   * does. A feed of many rows is otherwise a long walk to get past.
   */
  private leave(event: KeyboardEvent): void {
    if (event.key !== 'End' && event.key !== 'Home') {
      return
    }
    const after = event.key === 'End'
    const outside = focusableElements(document.body).filter(
      (one) =>
        one.tabIndex >= 0 &&
        !deepContains(this, one) &&
        (this.compareDocumentPosition(one) &
          (after ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING)) !==
          0,
    )
    const next = after ? outside[0] : outside.at(-1)
    if (next) {
      event.preventDefault()
      next.focus()
    }
  }

  /**
   * Tells each row whether it is the stop, and where it sits in the feed.
   *
   * Through each row's own properties, written once it has hydrated, so a
   * server's markup stays the server's: every row is a stop until this runs.
   */
  private rove(): void {
    const rows = this.reachable
    const stop = rovingStop(rows, this.stopRow)
    /* Among every row, through a group as well: `total` counts notifications,
       and a group is a pile of them, not one more. */
    const items = this.items
    for (const row of items) {
      const position = items.indexOf(row) + 1
      whenHydrated(row, () => {
        row.stop = row === stop
        row.position = this.total === undefined ? 0 : position
        row.setSize = this.total ?? 0
      })
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('helix-read', this.handleRead)
    this.addEventListener('focusin', this.handleFocusIn)
    this.addEventListener('keydown', this.handleKeydown)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('helix-read', this.handleRead)
    this.removeEventListener('focusin', this.handleFocusIn)
    this.removeEventListener('keydown', this.handleKeydown)
  }

  /** The rows the feed has met, so a row that arrives later is told apart. */
  private seen: WeakSet<Element> | undefined

  /** Empties the arrival a moment after it is said, so the next one is news. */
  private readonly hush = new DelayController(this, { renders: false })

  /**
   * Counts the unread rows that arrived above the rows there were, and says
   * how many. Rows that fill an empty feed are a page, which says nothing. The rows there are at the first update are
   * the feed's to begin with, and say nothing.
   */
  private noteArrivals(): void {
    if (!this.childrenKnown) {
      return
    }
    const items = this.items
    const seen = this.seen
    if (!seen) {
      this.seen = new WeakSet(items)
      return
    }
    const firstKnown = items.findIndex((item) => seen.has(item))
    const fresh = items.filter((item, at) => !seen.has(item) && at < firstKnown && !item.read)
    for (const item of items) {
      seen.add(item)
    }
    if (fresh.length === 0 || this.loading || this.arrivedLabel === '') {
      return
    }
    this.announced = formatWords(this, 'arrivedLabel', { count: fresh.length })
    this.hush.start(1000, () => {
      this.announced = ''
      this.requestUpdate()
    })
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.noteArrivals()
    hostAria(internalsOf(this), { label: this.label || this.fallbackLabel, role: 'region' })
    const failed = this.failed
    this.toggleState('error', failed)
    this.toggleState('loading', this.loading)
    this.toggleState(
      'empty',
      !this.loading && !failed && this.childrenKnown && this.items.length === 0,
    )
  }

  /**
   * The error, the empty or the loading line. The empty and loading lines are
   * each around a slot of the same name whose fallback is the words, so a page
   * can put its own in. The error line keeps its words and puts the `error`
   * slot after them, as Table does, so a button that tries again never stands
   * alone with no reason for it. The error shows under the rows there are,
   * since a page that failed is news even to a feed that holds some.
   */
  protected override renderStatus(hasContent: boolean): TemplateResult | typeof nothing {
    if (this.failed) {
      return html`<p part="error">${this.loadError || this.errorText}<slot name="error"></slot></p>`
    }
    if (!this.loading && hasContent) {
      return nothing
    }
    return this.loading
      ? html`<p part="loading"><slot name="loading">${this.loadingText}</slot></p>`
      : html`<p part="empty"><slot name="empty">${this.emptyText}</slot></p>`
  }

  /**
   * The error before the shared words, which it wins over.
   *
   * **One region whose words change**, as the shared one is. The error was a
   * second template, so setting it put a new region in the tree with its
   * words already in it, which a reader may not hear.
   */
  protected override renderLive(hasContent: boolean): TemplateResult {
    const said = this.failed
      ? this.loadError || this.errorText
      : this.loading
        ? this.loadingText
        : hasContent
          ? this.announced
          : this.emptyText
    return html`<span part="live" role="status">${said}</span>`
  }

  /** Whether `error-text` holds words, which a removed attribute does not. */
  private get failed(): boolean {
    return Boolean(this.loadError || this.errorText)
  }

  /**
   * Says whether anything in the feed has media, so every item can hold the
   * column open whether or not it has one of its own.
   *
   * **A fact no item can answer for itself**, which is why it is here. An item
   * knows about its own media slot and nothing about its neighbors, so a feed
   * where some rows have an avatar and some do not draws two different left
   * edges for its text: measured on a four item feed, the rows without media
   * started their text 32 pixels to the left of the rows with it. The styled
   * tier turns this into a width; this tier ships no stylesheet and is
   * unaffected.
   *
   * **What is asked of each row is its light DOM, not the row.** A notification
   * publishes no property for this, and asking one would make the answer depend
   * on the row having drawn itself; a `[slot="media"]` child is there from the
   * moment the markup is parsed. The rows themselves come from `items`, which
   * does need them upgraded, and that is the honest limit rather than a claim
   * this had made the other way: a row that upgrades late is counted on the next
   * update, which `UpgradeController` asks for when its definition arrives.
   */
  private markMedia(): void {
    this.toggleState(
      'media',
      this.items.some((item) => item.querySelector(':scope > [slot="media"]') !== null),
    )
  }

  /**
   * Says on each region whether anything is in it.
   *
   * **A stylesheet cannot ask this, and the obvious selector fails twice over.**
   * `[part="header"]:not(:has(> slot:has(*)))`: `:has()` may not be nested
   * inside `:has()`, so the selector fails to parse and the whole rule is
   * discarded; and a slot's assigned nodes are not its DOM children, so
   * `slot:has(*)` reports whether the slot has *fallback* rather than whether a
   * consumer filled it, and would have been false either way. Both verified in a
   * browser: `insertRule` throws a `SyntaxError` on the first, and an assigned
   * element still leaves `slot.matches(':has(*)')` false.
   *
   * `slotFilled` is what the rest of the library already asks with. It is said
   * on the region inside this shadow root rather than on the host, because an
   * attribute written onto the host is a change to markup the consumer rendered,
   * which React reports on hydration and does not patch up.
   */
  private markEmpty(): void {
    /* `hidden` beside the `data-empty` mirror: `data-empty` is the hook a sheet
       selects on, and this tier ships none, so an empty region left in the box
       tree would be a gap a consumer cannot close without knowing to look for
       it. Both stay, since `[hidden]` is a UA rule and a sheet setting `display`
       on these parts outranks it. */
    /* The header is not empty while this element is drawing its own control into
       it. */
    markRegion(this.renderRoot, 'header', ['header'], { occupied: '[part="mark-all"]' })
    markRegion(this.renderRoot, 'footer', ['footer'])
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    /* Before `markEmpty`, which reads what is assigned: on a feed with no items
       nothing else ever schedules a second update, so a header asked about
       before its slot was filled stays hidden for the life of the element. The
       empty feed is the one state where the header is the only thing on screen. */
    this.assign()
    this.markEmpty()
    this.markMedia()
    this.rove()
    /* After the render, since `unread` reads the items. A custom state, because
       an attribute on the host is one React's server HTML never had. */
    this.toggleState('unread', this.unread > 0)
  }

  protected override render(): TemplateResult {
    /* Not empty where nobody can know yet: a server, and the render that has to
       be the server's. */
    const hasItems = this.items.length > 0 || !this.childrenKnown
    return html`<div part="header">
        <slot name="header"></slot>
        ${
          this.markAll && this.unread > 0
            ? html`<button part="mark-all" type="button" @click=${this.handleMarkAll}>
              ${this.markAllLabel}
            </button>`
            : nothing
        }
      </div>
      <div
        part="list"
        role="feed"
        aria-busy=${this.loading ? 'true' : nothing}
        aria-label=${this.label || nothing}
      >
        <slot name="items" @slotchange=${this.handleSlotChange}></slot>
        ${this.renderStatus(hasItems)}
      </div>
      ${this.renderLive(hasItems)}
      ${
        this.loadMore
          ? html`<button
              part="more"
              type="button"
              aria-disabled=${this.loading ? 'true' : nothing}
              @click=${this.askForMore}
            >
              ${this.loadMoreLabel}
            </button>`
          : nothing
      }
      <div part="footer"><slot name="footer"></slot></div>`
  }

  /**
   * Asks for the next page, for the `load-more` button, unless a page is
   * already on its way.
   *
   * The button stays while the feed is loading, marked `aria-disabled`, so
   * focus stays on it: removed, it took focus with it to the body.
   */
  private readonly askForMore = (): void => {
    if (!this.loading) {
      this.dispatchEvent(new HelixLoadMoreEvent())
    }
  }

  /**
   * Marks everything read, and keeps focus in the feed.
   *
   * The button shows only while something is unread, so the press that
   * succeeds removes the button it was made on. Focus moves to the first row's
   * control, or the first control left in the feed.
   */
  private readonly handleMarkAll = (event: Event): void => {
    const button = event.currentTarget as HTMLElement
    const focused = this.shadowRoot?.activeElement === button
    this.markEveryoneRead()
    if (!focused) {
      return
    }
    void this.updateComplete.then(() => {
      if (button.isConnected) {
        return
      }
      const target =
        this.items
          .map(
            (row) =>
              row.shadowRoot?.querySelector<HTMLElement>('[part="dismiss"]') ??
              focusableElements(row)[0],
          )
          .find((one) => one !== undefined) ?? focusableElements(this)[0]
      target?.focus()
    })
  }
}

/** The box a row takes focus on. */
const rowBox = (row: HelixHeadlessNotification): HTMLElement | null =>
  row.shadowRoot?.querySelector<HTMLElement>('[part="item"]') ?? null

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-notifications': HelixHeadlessNotifications
  }
}
