import {
  auditDescription,
  auditName,
  commaList,
  customElement,
  deepActiveElement,
  drawStatus,
  focusItemOf,
  formatWords,
  HelixElement,
  HelixLoadMoreEvent,
  hostAria,
  inlineStep,
  inRowOrder,
  internalsOf,
  isHeldPress,
  KeyboardNavigationController,
  LayoutMotionController,
  type NavigableItem,
  numberConverter,
  placeKey,
  pressedOwnControl,
  ReorderController,
  type ReorderMove,
  requestReorder,
  requestValue,
  rovingStop,
  StatusController,
  scrollingAncestor,
  scrollRoom,
  selectsAll,
  typeaheadByWords,
  UpgradeController,
  whenHydrated,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { HelixActionEvent } from '../events/index.js'
import { HelixHeadlessListItem } from '../item/list-item.js'
import { numbering } from '../numbering.js'
import {
  choiceValue,
  type ListSelectionBehavior,
  type ListSelectionMode,
  pageReach,
  rowStop,
} from '../selection.js'

/**
 * @summary A set of rows, announced as a list.
 *
 * @description
 * Sets `role="list"` on the host, so a screen reader counts the rows and
 * announces each one's position, such as "1 of 7".
 *
 * **`selection-mode` makes the list interactive**, in the way of a grid list:
 * a grid of rows that is one tab stop. `single` selects one row at a time and
 * `multiple` any number, and `value` holds the selected rows' values,
 * separated by commas. A change asks with `helix-before-change` and tells
 * with `change`. `none` selects nothing, so a press acts on the row. A
 * `disabled` row is passed over. With `disabled-behavior="selection"`, a
 * `disabled` row cannot be selected, and is reached and acted on as any row
 * is, as React Aria's GridList has it. Each row is named by its label and described
 * by its description, so the words of the controls in `end` are not read as
 * part of its name.
 *
 * `selection-behavior` says what a press does to the rows already selected.
 * `toggle`, the default, adds or takes out the row. `replace` selects the row
 * alone, as a file list does, and the arrow keys carry the selection with
 * them. Control or Command with a press then adds or takes out one row.
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Up | Moves to the next or the previous row. Under `replace`, selects it. |
 * | Home, End | Moves to the first or the last row. Under `replace`, selects it. |
 * | Page Down, Page Up | Moves a box's height of rows, so the row at one edge lands at the other. Under `replace`, selects the row it lands on. |
 * | A letter or a word | Moves to the next row whose words start with what you typed. |
 * | Left, Right | Moves between the row and the controls in its `end` slot. |
 * | Space | Selects the row, or lets it go. |
 * | Shift with Down, Up, Home, End, Page Down, Page Up or Space | Selects every row from the last one pressed, in `multiple`, in place of the rows the last such key selected. |
 * | Control or Command with Down, Up, Home, End, Page Down or Page Up | Moves without selecting, under `replace`. |
 * | Control or Command with A | Selects every row, in `multiple`. |
 * | Escape | Lets go of every selected row, asking first, and keeps the key from the dialog or menu around the list. With nothing selected, the key goes on to them. |
 * | Enter | Acts on the row: follows its link, or sends `helix-action` from it. |
 *
 * A press with Shift selects every row from the last one pressed, and a press
 * with Control or Command adds or takes out one row under `replace`. A Shift
 * range takes the place of the last one, as React Aria's does: moving back
 * toward the row the range runs from lets go of the rows it passed, and rows
 * selected before the range began stay selected.
 *
 * Give a control in `end` of an interactive list `tabindex="-1"` to leave it
 * to the arrow keys and out of the tab order.
 *
 * **`kind="description"` is for a list whose rows are pressed, selected, or
 * reordered**, such as settings whose rows each open a page, with the
 * setting's name over its current value. A static list of terms and their
 * meanings is a Description List, whose items are a real `<dt>` and `<dd>`. A
 * development build warns once, with the runtime kind `static-description`,
 * where a list at `description` has no `selection-mode`, no `reorderable`, and
 * no row with an `href`.
 *
 * **`reorderable` lets you move rows.** Each row gets a grip after its `end`
 * slot, named by `move-label`. Drag a grip to move its row, and the list
 * scrolls near an edge. Or press a grip with Space, Enter, or a click to pick
 * up its row, move it with the arrow keys, and press the grip again to drop
 * it. A click on another row drops it there, and Escape puts it back. The list
 * says each step in its `live` region. A drop sends `helix-before-reorder`,
 * which you can refuse, and then `helix-reorder`, whose `keys` hold every
 * row's value in the new order.
 *
 * | Key, on a held row's grip | What it does |
 * |---|---|
 * | Down, Up | Moves the row one place. |
 * | Home, End | Moves the row to the top or the bottom. |
 * | Space, Enter | Drops the row. |
 * | Escape | Puts the row back where it was. |
 *
 * **Rows slide to their places.** When you sort, add, remove or hide rows,
 * each one moves from where it was drawn to where it is now, and a row you
 * add fades in. The list times it from `--list-move-duration` and
 * `--list-move-easing`, which the styled tier sets from the duration and
 * easing tokens. Here neither is set, so nothing moves until you set them.
 * Under reduced motion nothing moves, whatever they say.
 *
 * `start` and `reversed` number an ordered list as `<ol>` does. The list
 * writes where the numbers start and which way they run as `--list-first` and
 * `--list-step` on its slot, which the styled tier counts from. Reversed with
 * no `start` counts down from the number of rows, which a server cannot know,
 * so served markup counts from one until the list runs.
 *
 * **An empty list.** A list with no rows and none loading shows a row that
 * says "Nothing to show", the words every collection uses. Set `empty-text`,
 * or put your own content in the `empty` slot, to say more, such as "No files
 * yet" and a link to add one. An empty `empty-text` shows no row. The list
 * takes the `empty` state while it has no rows, whatever it shows.
 *
 * **Loading more.** `load-more` sends `helix-load-more` once the end of the
 * list comes within a screen of view, in the box that scrolls it or the page,
 * once for each number of rows: add rows and it can send it again. While
 * `loading` is set, the list is busy, and a row after the last says "Loading"
 * (`loading-text`, or your own content in the `loading` slot).
 *
 * An interactive list with no name is reported once in a development build,
 * since a screen reader announces it as a grid and nothing more. Name it with
 * `label` or `aria-label`.
 *
 * @since 0.1.0
 * @status stable
 * @category data
 * @aliases Rows, Menu
 * @use Rows with a label each, such as recent files or the members of a team.
 * @instead menu - Commands that open from a trigger and run when you choose them.
 * @instead listbox - Options you choose from as a form's value.
 * @instead data-table - Rows with several fields you compare in columns.
 * @anatomy item
 * @anatomy start?
 * @anatomy description?
 * @practice Leave `selection-mode` unset for a list you read, and set it for one you choose from or act on. - The rows of an interactive list are grid rows, which hold controls as a list box option cannot.
 * @practice {reordering} In a `reorderable` list, put your rows in the order a reorder reports. - The list moves no element of yours, so your framework keeps the order it rendered.
 * @practice Set `loading` while you fetch the rows `load-more` asks for. - The list asks for nothing more until `loading` clears.
 * @documentation https://fusion.dev/design/components/list
 *
 * @slot - The rows.
 * @slot empty - Content for the row shown while the list has no rows and none are loading. Falls back to `empty-text`.
 * @slot error - Content shown after `error-text` while it is set, such as a button that tries again.
 * @slot loading - Content for the row after the last while `loading` is set. Falls back to `loading-text`.
 *
 * @event {Event} change - Fired once a press has changed which rows are selected.
 * @event {HelixActionEvent} helix-action - Sent from a row when the reader acts on it: Enter, or a press in a list that selects nothing. Read the row from `target`. A row with `href` follows its link instead.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before a press changes which rows are selected, with the `value` it would leave. Cancelable.
 * @event {HelixBeforeReorderEvent} helix-before-reorder - Fired when a row is dropped at a new place, in a `reorderable` list, with every row's value in the new order. Cancelable: cancel it to keep the row where it is.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired, in a list with `load-more`, when the end of the list comes within a screen of view, once for each number of rows.
 * @event {HelixReorderEvent} helix-reorder - Fired after `helix-before-reorder` when nobody canceled it. Move your rows to the order in `keys`.
 *
 * @csspart drag-preview - A copy of the row a pointer drags, which follows the pointer in the top layer until the row is let go, in a `reorderable` list. Hidden from assistive technology.
 * @csspart empty - The row shown while the list has no rows and none are loading, where `empty-text` or the `empty` slot gives it content. A grid row with one cell in a list that selects.
 * @csspart error - The row after the last while `error-text` is set, in place of the empty and loading rows: the words, then the `error` slot. A grid row with one cell in a list that selects.
 * @csspart live - The region that says each step of a move to screen readers, in a `reorderable` list. Drawn from the first move. Visually hidden in the styled tier.
 * @csspart loading - The row after the last while `loading` is set. A grid row with one cell in a list that selects.
 *
 * @cssproperty --list-first - The number of the first row, written where `start` or `reversed` moves it.
 * @cssproperty --list-move-duration - How long a row takes to slide to its new place, or to fade in. Unset, nothing moves.
 * @cssproperty --list-move-easing - The curve a row slides and fades in along.
 * @cssproperty --list-step - What each row adds to the number before it: `1`, or `-1` where `reversed`.
 *
 * @cssstate empty - While the list has no rows.
 * @cssstate error - While `error-text` is set.
 * @cssstate loading - While `loading` is set.
 */
@customElement('helix-headless-list')
export class HelixHeadlessList extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-list': { moveLabel: '{name} verschieben' } })`.
   */
  static words = 'helix-list'

  /**
   * What screen readers hear when a held row is put back, or a move is
   * refused, in a `reorderable` list.
   */
  @words
  @property({ attribute: 'canceled-label' })
  canceledLabel = 'Canceled'

  /**
   * What `disabled` takes from a row, in a list that selects: `all`, which
   * passes over the row, or `selection`, which keeps the row out of the
   * selection and lets the keys reach it and Enter or a press act on it, as
   * React Aria's GridList takes `disabledBehavior`.
   *
   * Absent is `all`.
   */
  @property({ attribute: 'disabled-behavior' })
  disabledBehavior?: 'all' | 'selection' | undefined

  /** What screen readers hear when a row is dropped, in a `reorderable` list. */
  @words
  @property({ attribute: 'dropped-label' })
  droppedLabel = 'Dropped'

  /**
   * The old name of `empty-text`, read only where a page sets it.
   *
   * @deprecated Use `empty-text`. Removed in the next release.
   */
  @property({ attribute: 'empty-label' })
  emptyLabel?: string

  /**
   * The text of the row shown while the list has no rows, where the `empty`
   * slot is empty. An empty string shows no row.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'Nothing to show'

  /**
   * The words shown after the rows when they did not load, such as "The files
   * did not load". Set it when a fetch fails, and clear it once you try again.
   * Empty, the default, shows nothing.
   *
   * While it is set, a row after the last shows it, followed by your own
   * content in the `error` slot, such as a button that tries again, in place of
   * the empty and loading rows, and screen readers hear it. Table, Listbox, and
   * every chart take the same property and slot.
   */
  @property({ attribute: 'error-text' })
  errorText = ''

  /**
   * The kind of list, which follows from the content.
   *
   * On the headless tier because it is meaning rather than decoration, the same
   * argument `severity` makes on `Callout`. A numbered list is numbered because
   * the order carries information; a bulleted one is bulleted because the items
   * are a set and the order does not. That distinction is the reader's, and it
   * has to survive with the stylesheet turned off.
   *
   * - `default` is a run of rows and takes no marker. It is what a list of
   *   settings or files is: neither ordered nor a set to be counted.
   * - `ordered` numbers them, for steps.
   * - `unordered` bullets them, for a set.
   * - `description` pairs each row's label with its supporting text as a term
   *   and what the term means, in a list whose rows are pressed, selected, or
   *   reordered. A static list of terms and their meanings is a Description
   *   List.
   *
   * **`description` reuses the row's existing slots.** A term and its
   * description is exactly the label and the supporting text `List.Item`
   * already has, so the kind changes how the pair is drawn and nothing about
   * what a consumer writes. A separate `List.Term` element would be a second
   * row shape for one attribute's sake.
   */
  @property({ reflect: true })
  kind?: 'default' | 'description' | 'ordered' | 'unordered'

  /**
   * The list's name, read by screen readers.
   */
  @property()
  label = ''

  /**
   * Marks the list as busy fetching more rows, and draws a row after the last
   * that says so. The list asks for no more while it is set.
   */
  @property({ type: Boolean })
  loading = false

  /**
   * The old name of `loading-text`, read only where a page sets it.
   *
   * @deprecated Use `loading-text`. Removed in the next release.
   */
  @property({ attribute: 'loading-label' })
  loadingLabel?: string

  /**
   * The text of the row drawn while `loading` is set, where the `loading` slot
   * is empty. "Loading", the word every collection uses, since the same row
   * stands alone in a list that has no rows yet.
   */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading'

  /**
   * Sends `helix-load-more` once the end of the list comes within a screen of
   * view, so you can add the next rows as a reader nears them.
   *
   * It is sent once for each number of rows. After a load that failed, fetch
   * the rows again yourself, from a button in the `error` slot say. Clearing
   * `error-text` asks for nothing.
   */
  @property({ attribute: 'load-more', type: Boolean })
  loadMore = false

  /**
   * What screen readers hear each time an arrow key moves a held row, in a
   * `reorderable` list. `{name}` is the row's words, `{position}` the place it
   * would go, counting from 1, and `{count}` the number of rows.
   */
  @words
  @property({ attribute: 'moved-label' })
  movedLabel = '{name} moved to position {position} of {count}'

  /**
   * The name of each row's grip, in a `reorderable` list. `{name}` is
   * replaced with the row's words.
   */
  @words
  @property({ attribute: 'move-label' })
  moveLabel = 'Move {name}'

  /**
   * What screen readers hear when a key or a click picks up a row, in a
   * `reorderable` list. `{name}` is the row's words.
   */
  @words
  @property({ attribute: 'picked-up-label' })
  pickedUpLabel = 'Picked up {name}'

  /**
   * Lets you move rows by dragging a grip, or with the keys. The list moves no
   * row itself: you move your data on `helix-reorder`.
   */
  @property({ type: Boolean })
  reorderable = false

  /**
   * Numbers an ordered list downward, so the count falls row by row and ends at
   * its last row, as `<ol reversed>` does.
   */
  @property({ type: Boolean })
  reversed = false

  /**
   * What a press does to the rows already selected, in a list that selects:
   * `toggle` adds or takes out the row, and `replace` selects it alone and
   * lets the arrow keys carry the selection.
   */
  @property({ attribute: 'selection-behavior' })
  selectionBehavior: ListSelectionBehavior = 'toggle'

  /** Whether the row is out of reach of the keys and of actions, past selection. */
  private blocked(row: HelixHeadlessListItem): boolean {
    return row.disabled && this.disabledBehavior !== 'selection'
  }

  /** The rows a key can land on that can also be selected. */
  private get selectable(): HelixHeadlessListItem[] {
    return this.reachable.filter((row) => !row.disabled)
  }

  /**
   * Makes the list interactive: `single` selects one row, `multiple` any
   * number, and `none` moves and acts without selecting. Unset is a list a
   * reader reads, with no tab stop of its own.
   */
  @property({ attribute: 'selection-mode' })
  selectionMode?: ListSelectionMode

  /**
   * The number of an ordered list's first row, as `<ol start>` is. Unset counts
   * from one, or down from the number of rows where `reversed`.
   */
  @property({ converter: numberConverter('start', undefined) })
  start?: number

  /**
   * The markers an ordered list draws. It takes the five values of `<ol type>`.
   *
   * Reflected, because this is one of the things a stylesheet selects on, each
   * value mapping to a `list-style-type`. The platform's spellings rather than
   * the CSS ones, so `<helix-headless-list kind="ordered" type="i">` is what a
   * consumer would have written on an `<ol>`.
   *
   * `type` is only `list-style-type`. `start` and `reversed` move the count
   * itself.
   */
  @property({ reflect: true })
  type?: '1' | 'a' | 'A' | 'i' | 'I'

  /**
   * The selected rows' values, separated by commas with no spaces, such as `a,c`, in a list that selects.
   *
   * A press or a key writes it in row order, as Data Table does, whatever
   * order the rows were chosen in. Set it to start with rows selected. A row's value is its `value`, or its
   * words where it has none.
   */
  @property()
  value = ''

  /** The row the reader was last on, which keeps the tab stop. */
  private last: HelixHeadlessListItem | undefined

  /** The rows in order on the last `sync`, so a removed row's place is known. */
  private placed: HelixHeadlessListItem[] = []

  /** The value of the row a Shift range runs from: the last row pressed. */
  private anchor: string | undefined

  /**
   * The value of the row the last Shift range reached, whose rows from the
   * anchor the next range lets go of: the anchor where it was set since.
   */
  private reached: string | undefined

  /**
   * Shift and Control or Command on the key that is moving focus, read when
   * focus arrives on a row and cleared once the key has been answered.
   */
  private moving: { extend: boolean; toggle: boolean } | undefined

  /**
   * Up, Down, Home, End and typed letters, moving focus and choosing nothing,
   * from the focused row and without wrapping. Left and Right are the row's.
   */
  protected readonly keys = new KeyboardNavigationController(this, {
    items: () => this.reachable.map((row) => this.navigable(row)),
    origin: 'focus',
    reserved: () => ['ArrowLeft', 'ArrowRight'],
    selects: () => false,
    typeahead: typeaheadByWords(),
    wrap: false,
  })

  /** The region that says each step of a move. */
  private readonly status = new StatusController(this)

  /** The value of a row just moved, whose grip takes focus back once the page has moved it. */
  private moved: string | undefined

  /**
   * Moving rows by their grips, in a `reorderable` list. The rows are the
   * page's, so a drop asks the page to move them.
   */
  private readonly reorder = new ReorderController(this, {
    axis: 'block',
    box: (key) => this.rowFor(key)?.getBoundingClientRect(),
    drop: (move) => this.requestMove(move),
    enabled: () => this.reorderable,
    grip: (event) => {
      const row = this.rowOf(event)
      const element = row?.gripElement
      return row && element && event.composedPath().includes(element)
        ? { element, key: this.valueFor(row) }
        : undefined
    },
    item: (event) => {
      const row = this.rowOf(event)
      return row ? this.valueFor(row) : undefined
    },
    keys: () => this.rows.map((row) => this.valueFor(row)),
    name: (key) => this.rowFor(key)?.words || key,
    preview: (key) => this.rowFor(key),
    say: (said) => this.status.say(said),
    scroller: () => {
      const first = this.rows[0]
      return first ? scrollingAncestor(first, { axis: 'y', overflowing: true }) : null
    },
  })

  /** Sliding each row to its new place when the page sorts, adds, removes or hides rows. */
  protected readonly motion = new LayoutMotionController(this, {
    items: () => this.rows,
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--list-move-duration'),
        easing: style.getPropertyValue('--list-move-easing'),
      }
    },
  })

  /** Whether the list is a grid a reader moves through. */
  private get interactive(): boolean {
    return this.selectionMode !== undefined
  }

  /** The rows the list holds, in order. */
  get rows(): HelixHeadlessListItem[] {
    return this.knownChildren.filter(
      (child): child is HelixHeadlessListItem => child instanceof HelixHeadlessListItem,
    )
  }

  /** The rows a key can land on, in an interactive list. */
  private get reachable(): HelixHeadlessListItem[] {
    return this.interactive ? this.rows.filter((row) => !this.blocked(row)) : []
  }

  /** A row as the keyboard controller sees it: an item it moves focus to and never chooses. */
  private navigable(row: HelixHeadlessListItem): NavigableItem {
    return focusItemOf(row, {
      disabled: this.blocked(row),
      focus: () => row.focusItem(),
      words: row.words,
    })
  }

  /** What a row stands for in `value`: its own `value`, or its words. */
  private valueFor(row: HelixHeadlessListItem): string {
    return row.value || row.words
  }

  /** The row that stands for a value. */
  private rowFor(key: string): HelixHeadlessListItem | undefined {
    return this.rows.find((row) => this.valueFor(row) === key)
  }

  /**
   * Asks the page to move a row: `helix-before-reorder`, which can refuse it,
   * then `helix-reorder`. Reports whether it stood.
   */
  private requestMove({ from, key, to }: ReorderMove): boolean {
    const old = this.rows.map((row) => this.valueFor(row))
    const keys = placeKey(old, old, key, to)
    const stood = requestReorder(this, {
      from,
      key,
      keys,
      kind: 'item',
      to: keys.indexOf(key),
      value: keys.join(','),
    })
    this.moved = stood ? key : undefined
    this.rowsChanged = false
    return stood
  }

  /**
   * Tells every row whether it has a grip and where it stands in a move. Through
   * `whenHydrated`, as `sync` is.
   */
  private syncMoves(): void {
    const held = this.reorder.held
    const mark = this.reorder.mark
    for (const row of this.rows) {
      const key = this.valueFor(row)
      whenHydrated(row, () => {
        /* A disabled row stays where it is, and the others move past it. */
        row.grip =
          this.reorderable && !row.disabled
            ? formatWords(this, 'moveLabel', { name: row.words || key })
            : undefined
        row.move =
          held?.key === key
            ? 'dragging'
            : mark?.key === key
              ? (`drop-${mark.edge}` as const)
              : undefined
      })
    }
  }

  /**
   * Gives focus back to the grip of a row the page has just moved, where moving
   * the row took focus to the body.
   *
   * The page moves its rows when it likes, in the same task or a render later,
   * so this waits for the rows to change. Focus that went anywhere but the body
   * is where you put it, and is left there.
   */
  private refocus(): void {
    const row = this.moved === undefined ? undefined : this.rowFor(this.moved)
    if (!row || !this.rowsChanged) {
      return
    }
    const active = deepActiveElement()
    if (active === null || active === document.body) {
      row.gripElement?.focus()
    }
    this.moved = undefined
  }

  /** Whether the rows changed since the last move asked for one, for `refocus`. */
  private rowsChanged = false

  /**
   * Tells every row its place: whether it holds the one tab stop and whether
   * it is selected, or that it is a plain row. Through `whenHydrated`, so a
   * row a server rendered draws its served markup first.
   */
  private sync(): void {
    const mode = this.selectionMode
    const chosen = new Set(commaList(this.value))
    const rows = this.rows
    if (mode) {
      this.followRemoved(rows)
    }
    this.placed = rows
    const holder = mode
      ? rovingStop(rows, this.last, {
          disabled: (row) => this.blocked(row),
          selected: (row) => chosen.has(this.valueFor(row)),
        })
      : undefined
    for (const row of rows) {
      whenHydrated(row, () => {
        row.focusable = mode ? row === holder : undefined
        row.selectionOnly = this.disabledBehavior === 'selection'
        row.selected =
          mode === undefined || mode === 'none' ? undefined : chosen.has(this.valueFor(row))
      })
    }
  }

  /**
   * Moves the tab stop off a row the page removed, to the next row a key can
   * reach or, at the end, the one before it, and moves focus there where
   * removing the row dropped it to the body.
   *
   * **Focus went to the body**, and the arrow keys did nothing until the
   * reader tabbed back into the list. React Aria's GridList moves focus to a
   * neighbor the same way. Focus anywhere but the body is where you put it,
   * and is left there.
   */
  private followRemoved(rows: HelixHeadlessListItem[]): void {
    const last = this.last
    const at = last ? this.placed.indexOf(last) : -1
    if (!last || at < 0 || rows.includes(last)) {
      return
    }
    const present = new Set(rows)
    const reachable = (row: HelixHeadlessListItem): boolean =>
      present.has(row) && !this.blocked(row)
    const next =
      this.placed.slice(at + 1).find(reachable) ??
      this.placed.slice(0, at).reverse().find(reachable)
    this.last = next
    const active = deepActiveElement()
    if (next && (active === null || active === document.body)) {
      whenHydrated(next, () => next.focusItem())
    }
  }

  /** The row a press or a key came from, read off the event's path. */
  private rowOf(event: Event): HelixHeadlessListItem | undefined {
    return event
      .composedPath()
      .find(
        (node): node is HelixHeadlessListItem =>
          node instanceof HelixHeadlessListItem && node.parentElement === this,
      )
  }

  /**
   * Selects what a press or a key leaves, asking first. `helix-before-change`
   * carries the `value` it would leave, and `change` follows once it has moved.
   *
   * In row order, as Data Table and Table write theirs, whatever order the
   * rows were chosen in: a press on the fourth row and then the first is
   * `a,d`.
   */
  private choose(next: string | null): void {
    if (next === null) {
      return
    }
    const ordered = inRowOrder(
      commaList(next),
      this.rows.map((row) => this.valueFor(row)),
    ).join(',')
    requestValue(this, ordered, (value) => {
      this.value = value
    })
  }

  /** What `choiceValue` needs of this list for a row. */
  private choice(row: HelixHeadlessListItem, extend: boolean, toggle: boolean, arrived: boolean) {
    return {
      anchor: this.anchor,
      arrived,
      behavior: this.selectionBehavior,
      extend,
      mode: this.selectionMode ?? 'none',
      pressed: this.valueFor(row),
      reached: this.reached,
      rows: this.rows.map((one) => this.valueFor(one)),
      shown: this.selectable.map((one) => this.valueFor(one)),
      toggle,
      value: this.value,
    }
  }

  /**
   * Selects the row, or lets it go, by `selection-behavior`: Shift selects
   * the rows from the last one pressed in place of the last range, and Control
   * or Command toggles one row under `replace`. Without Shift, the row is
   * where the next range runs from.
   */
  protected press(row: HelixHeadlessListItem, extend = false, toggle = false): void {
    const mode = this.selectionMode
    if (mode === undefined || mode === 'none' || row.disabled) {
      return
    }
    const next = choiceValue(this.choice(row, extend, toggle, false))
    this.reach(row, extend)
    this.choose(next)
  }

  /**
   * Moves where the next range runs from and reaches, before the change is
   * asked for. Without Shift, the row is both. With Shift, in `multiple`, the
   * range reaches the row and runs from it where no row has the anchor, as
   * React Aria's `extendSelection` keeps its anchor and moves its current key.
   */
  private reach(row: HelixHeadlessListItem, extend: boolean): void {
    const value = this.valueFor(row)
    if (!extend) {
      this.anchor = value
      this.reached = value
    } else if (this.selectionMode === 'multiple') {
      const known = this.rows.some((one) => this.valueFor(one) === this.anchor)
      this.anchor = known ? this.anchor : value
      this.reached = value
    }
  }

  /**
   * A key moved focus onto the row: under `replace` it is selected alone, and
   * with Shift the rows from the anchor are taken in, from `from` where
   * nothing was pressed yet.
   */
  private arrive(row: HelixHeadlessListItem, from: HelixHeadlessListItem | undefined): void {
    const moving = this.moving
    if (
      !moving ||
      this.selectionMode === undefined ||
      this.selectionMode === 'none' ||
      row.disabled
    ) {
      return
    }
    if (moving.extend && this.anchor === undefined && from) {
      this.anchor = this.valueFor(from)
    }
    const next = choiceValue(this.choice(row, moving.extend, moving.toggle, true))
    if (moving.extend || next !== null) {
      this.reach(row, moving.extend)
    }
    this.choose(next)
  }

  /**
   * Page Down or Page Up from the row: focus moves a box's height of rows, the
   * list's own where it scrolls and the window's where it does not, and lands
   * the way an arrow does, so `replace` and Shift choose as they do there.
   */
  private page(row: HelixHeadlessListItem, step: -1 | 1): void {
    const rows = this.reachable
    const edges = rows.map((one) => {
      const box = one.getBoundingClientRect()
      return { bottom: box.bottom, top: box.top }
    })
    const target = rows[pageReach(edges, rows.indexOf(row), scrollRoom(this), step)]
    if (target && target !== row) {
      target.focusItem()
    }
  }

  /** Acts on the row: follows its link, or says it was acted on. */
  protected act(row: HelixHeadlessListItem): void {
    if (this.blocked(row)) {
      return
    }
    if (row.href !== '') {
      row.follow()
      return
    }
    row.dispatchEvent(new HelixActionEvent())
  }

  /** Left and Right inside a row: the cell, then each control in `end`, and back. */
  private moveInRow(row: HelixHeadlessListItem, event: KeyboardEvent): void {
    const step = inlineStep(this, event.key)
    const cell = row.cell
    if (step === 0 || !cell) {
      return
    }
    const stops = [cell, ...row.controls]
    /* The innermost stop on the path: a control in `end` sits inside the cell,
       so the cell is on a control's path too. */
    const on = event.composedPath().find((node) => stops.includes(node as HTMLElement))
    const at = Math.max(0, stops.indexOf(on as HTMLElement))
    event.preventDefault()
    stops[rowStop(stops.length, at, step)]?.focus()
  }

  /**
   * Notes the modifiers of a key before the keyboard controller moves focus
   * with it, which happens first, in the same dispatch.
   */
  private readonly handleKeyCapture = (event: KeyboardEvent): void => {
    this.moving = { extend: event.shiftKey, toggle: event.ctrlKey || event.metaKey }
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    const row = this.interactive ? this.rowOf(event) : undefined
    if (row && !this.blocked(row) && !event.altKey && /^Page(Down|Up)$/.test(event.key)) {
      /* Before the modifiers are spent, so the row focus lands on reads them. */
      event.preventDefault()
      this.page(row, event.key === 'PageDown' ? 1 : -1)
    }
    /* Focus has arrived wherever this key sent it, so what it carried is spent. */
    this.moving = undefined
    if (!row || this.blocked(row) || event.altKey) {
      return
    }
    const toggle = event.ctrlKey || event.metaKey
    if (!toggle && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      this.moveInRow(row, event)
      return
    }
    /* Only from the cell: Space and Enter on a control in the row are that
       control's. */
    if (event.composedPath()[0] !== row.cell) {
      return
    }
    if (selectsAll(event) && this.selectionMode === 'multiple') {
      event.preventDefault()
      const every = this.selectable.map((one) => this.valueFor(one)).join(',')
      this.choose(every === this.value ? null : every)
    } else if (event.key === 'Escape' && this.value !== '' && this.selectionMode !== 'none') {
      /* React Aria's GridList clears on Escape too, and keeps the key from
         closing what holds the list only where there was something to clear. */
      event.preventDefault()
      event.stopPropagation()
      this.choose('')
    } else if (isHeldPress(event)) {
      event.preventDefault()
    } else if (event.key === 'Enter' && !toggle) {
      event.preventDefault()
      this.act(row)
    } else if (event.key === ' ' && !event.defaultPrevented) {
      /* A Space the typeahead took as part of a word is not a press. */
      event.preventDefault()
      this.press(row, event.shiftKey, toggle)
    }
  }

  /* A press on the row selects it, or acts on it in a list that selects
     nothing, except on its link or a control in it, which are presses on
     something else. */
  private readonly handleClick = (event: MouseEvent): void => {
    const row = this.interactive ? this.rowOf(event) : undefined
    if (!row) {
      return
    }
    /* What was pressed inside the row, before its cell, or before the row
       itself where a slotted control's path does not pass the cell. */
    const cell = row.cell
    if (pressedOwnControl(event, cell && event.composedPath().includes(cell) ? cell : row)) {
      return
    }
    /* A row out of the selection alone is acted on, as in a list that
       selects nothing. `act` passes over a row that is out of reach. */
    if (this.selectionMode === 'none' || row.disabled) {
      this.act(row)
    } else {
      this.press(row, event.shiftKey, event.ctrlKey || event.metaKey)
    }
  }

  /* Wherever the reader lands, by key or by pointer, holds the stop next. */
  private readonly handleFocusin = (event: FocusEvent): void => {
    const row = this.interactive ? this.rowOf(event) : undefined
    if (row && row !== this.last) {
      const from = this.last
      this.last = row
      if (event.composedPath()[0] === row.cell) {
        this.arrive(row, from)
      }
      this.sync()
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('keydown', this.handleKeyCapture, true)
    this.addEventListener('keydown', this.handleKeydown)
    this.addEventListener('click', this.handleClick)
    this.addEventListener('focusin', this.handleFocusin)
    /* Moved in the page, a `load-more` list watches its end again. Its shadow
       root keeps the end it drew, so nothing has to render first. */
    if (this.hasUpdated) {
      this.watchEnd()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.endWatcher?.disconnect()
    this.endWatcher = undefined
    this.watchedEnd = undefined
    this.removeEventListener('keydown', this.handleKeyCapture, true)
    this.removeEventListener('keydown', this.handleKeydown)
    this.removeEventListener('click', this.handleClick)
    this.removeEventListener('focusin', this.handleFocusin)
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (this.interactive || changed.get('selectionMode') !== undefined) {
      this.sync()
    }
    if (this.interactive) {
      /* A grid with no name is announced as a grid and nothing more, so a
         reader cannot tell what its rows are. Development builds only. */
      auditName(
        this,
        () => null,
        'list',
        () => this.label !== '',
      )
    }
    if (this.childrenKnown) {
      this.toggleState('empty', this.rows.length === 0)
      if (this.kind === 'description') {
        /* A static list of terms is a Description List's job. Development
           builds only. */
        auditDescription(
          this,
          this.interactive || this.reorderable || this.rows.some((row) => row.href !== ''),
        )
      }
    }
    this.toggleState('loading', this.loading)
    this.watchEnd()
    /* Rows that arrived without moving the end out of reach, or a fetch that
       finished, change nothing the observer sees, so the list asks again here. */
    if (this.endInView) {
      this.askForMore()
    }
    if (this.reorderable || changed.get('reorderable') !== undefined) {
      this.syncMoves()
      this.refocus()
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    hostAria(internalsOf(this), { label: this.label, role: this.interactive ? 'grid' : 'list' })
    internalsOf(this).ariaBusy = this.loading ? 'true' : null
    /* The error is news you act on, so the live region says it as it
       appears, as Table's does. */
    if (changed.has('errorText') && this.errorText !== '') {
      this.status.say(this.errorText)
    }
    this.toggleState('error', this.errorText !== '')
    internalsOf(this).ariaMultiSelectable = this.selectionMode === 'multiple' ? 'true' : null
    /* `role="list"` at every kind, including `description`. A description list
       has its own native role, but this renders divs rather than `<dl>`, and
       claiming `term`/`definition` without the owning `list` those roles
       require is worse than a plain list: an invented role that resolves to
       nothing tells a reader less than an honest generic one. The pairing is
       carried by the markup being a label and its supporting text, which is
       what it already was. */
  }

  /**
   * Where the numbers start and which way they run, as custom properties on
   * the slot the rows inherit from, or nothing where they count up from one.
   */
  private get numbers(): string | typeof nothing {
    const counted = numbering(
      this.start,
      this.reversed,
      this.childrenKnown
        ? this.knownChildren.filter((child) => !child.hasAttribute('slot')).length
        : undefined,
    )
    return counted ? `--list-first: ${counted.first}; --list-step: ${counted.step}` : nothing
  }

  protected override render(): TemplateResult {
    /* A row arriving or leaving changes who holds the stop and how many rows
       a reversed list counts down from. */
    return html`<slot style=${this.numbers} @slotchange=${this.handleSlotChange}></slot>${this.errorText === '' ? html`${this.drawLoading()}${this.drawEmpty()}` : this.drawError()}${this.loadMore ? html`<span data-end aria-hidden="true"></span>` : nothing}${drawStatus(this.status)}${this.reorder.drawDragPreview()}`
  }

  /**
   * The row shown while the list has no rows: a list item, or a grid row with
   * one cell in a list that selects. Drawn only once the children are known,
   * so a server and a hydrating render never claim an empty list, and hidden
   * while it has neither `empty-text` nor content in the `empty` slot.
   */
  private drawEmpty(): TemplateResult | typeof nothing {
    if (!this.childrenKnown || this.rows.length > 0 || this.loading) {
      return nothing
    }
    const shown =
      (this.emptyLabel ?? this.emptyText) !== '' ||
      this.querySelector(':scope > [slot="empty"]') !== null
    const content = html`<slot name="empty" @slotchange=${this.handleEmptyChange}>${this.emptyLabel ?? this.emptyText}</slot>`
    return this.interactive
      ? html`<div part="empty" role="row" ?hidden=${!shown}><div role="gridcell">${content}</div></div>`
      : html`<div part="empty" role="listitem" ?hidden=${!shown}>${content}</div>`
  }

  /**
   * The row after the last while `error-text` is set: the words and then the
   * `error` slot, so a button that tries again never stands alone with no
   * reason for it. A list item, or a grid row with one cell in a list that
   * selects, carrying no value, so a key never lands on it.
   */
  private drawError(): TemplateResult {
    const content = html`${this.errorText}<slot name="error"></slot>`
    return this.interactive
      ? html`<div part="error" role="row"><div role="gridcell">${content}</div></div>`
      : html`<div part="error" role="listitem">${content}</div>`
  }

  /**
   * The row after the last while `loading` is set: a list item, or a grid row
   * with one cell in a list that selects. It is not one of the rows, so it
   * carries no value and a key never lands on it.
   */
  private drawLoading(): TemplateResult | typeof nothing {
    if (!this.loading) {
      return nothing
    }
    const content = html`<slot name="loading">${this.loadingLabel ?? this.loadingText}</slot>`
    return this.interactive
      ? html`<div part="loading" role="row"><div role="gridcell">${content}</div></div>`
      : html`<div part="loading" role="listitem">${content}</div>`
  }

  /** Watches the end of a `load-more` list coming near the box that scrolls it. */
  private endWatcher: IntersectionObserver | undefined

  /** The end being watched, so a new one is watched again. */
  private watchedEnd: Element | undefined

  /** Whether the end of the list was in reach when last measured. */
  private endInView = false

  /** The number of rows `helix-load-more` was last sent for. */
  private askedAt: number | undefined

  /**
   * Starts or stops watching the end of the list. The box it is measured
   * against is the one that scrolls the list, or the page, and a screen of
   * room is added below it, so the next rows are asked for before a reader
   * reaches the last.
   */
  private watchEnd(): void {
    const end = this.loadMore ? this.renderRoot.querySelector('[data-end]') : null
    if (end === this.watchedEnd) {
      return
    }
    this.endWatcher?.disconnect()
    this.endWatcher = undefined
    this.endInView = false
    this.watchedEnd = end ?? undefined
    if (!end || typeof IntersectionObserver === 'undefined') {
      return
    }
    this.endWatcher = new IntersectionObserver(
      (entries) => {
        this.endInView = entries.some((entry) => entry.isIntersecting)
        if (this.endInView) {
          this.askForMore()
        }
      },
      { root: scrollingAncestor(this, { axis: 'y' }), rootMargin: '0px 0px 100% 0px' },
    )
    this.endWatcher.observe(end)
  }

  /** Sends `helix-load-more`, once for each number of rows, and never while loading. */
  private askForMore(): void {
    const count = this.rows.length
    if (!this.loadMore || this.loading || this.askedAt === count) {
      return
    }
    this.askedAt = count
    this.dispatchEvent(new HelixLoadMoreEvent())
  }

  /* Content arriving in or leaving the `empty` slot shows or hides the row. */
  private readonly handleEmptyChange = (): void => {
    this.requestUpdate()
  }

  private readonly handleSlotChange = (): void => {
    this.rowsChanged = true
    this.requestUpdate()
  }

  /** Reads an item again once it upgrades, so it takes the role the list gives its rows. */
  protected readonly upgradeWatch = new UpgradeController(this, this.handleSlotChange)
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-list': HelixHeadlessList
  }
}
