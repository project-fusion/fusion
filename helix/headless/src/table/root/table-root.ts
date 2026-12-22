import {
  AriaForwardController,
  anchorAt,
  assignSlots,
  auditName,
  commaList,
  customElement,
  cycle,
  type DataRow,
  everyState,
  followLink,
  format,
  formatWords,
  type HelixBeforeCheckEvent,
  HelixBeforeSelectEvent,
  HelixBeforeSortEvent,
  HelixElement,
  HelixExpandEvent,
  HelixLoadMoreEvent,
  HelixSelectEvent,
  HelixSortEvent,
  inRowOrder,
  LayoutMotionController,
  MixinCollection,
  numberConverter,
  onAndroid,
  parse,
  ReorderController,
  rangeAdd,
  reflectElements,
  requestChange,
  scrollingAncestor,
  sort,
  toggleEvery,
  treeArrow,
  VIRTUAL_RULE,
  VirtualizeController,
  whenHydrated,
  words,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
/* `static-html`'s `html`, because the checkbox's tag is interpolated. */
import { html } from 'lit/static-html.js'
import { HelixBeforeExpandEvent } from '../events/index.js'
import '../../checkbox/index.js'
import { edgeOf, type HelixHeadlessTableColumn } from '../column/table-column.js'
import { type GridCell, type LeadColumn, TableGridController } from '../grid-controller.js'
import type { HelixHeadlessTableRow } from '../row/table-row.js'
import { tracksOf } from '../tracks.js'

/** A row as the table reads it: the consumer's element, a table row where it is one. */
type Row = Element & Partial<HelixHeadlessTableRow>

/**
 * The most characters a column may hold at its widest and still never wrap.
 *
 * Set from what tables actually hold: `--helix-color-background` is 24
 * characters and `@fusion.dev/helix-headless` is 26, and both are values a
 * reader copies whole. Above this a column is carrying a sentence, and
 * wrapping is the only thing it can do.
 */
const SHORT = 32

/**
 * The least room a column of sentences is given before the table scrolls.
 *
 * **Never `0`.** A zero floor lets a track vanish: measured at a 900 pixel
 * viewport, a `max-content` name column asking for 250 starved two columns of
 * sentences to exactly `0px` and wrapped their text to forty-eight lines. A
 * floor turns that into an overflow, which the table's own box scrolls.
 */
const FLOOR = '14ch'

/**
 * How many rows are read to size the columns.
 *
 * Enough for the text a table holds to show its shape, and a ceiling on the
 * work a render does for a table of thousands of rows.
 */
const SAMPLE = 200

/** An element's text as a reader sees it, with the markup's indentation folded away. */
const textOf = (element: Element | undefined): string =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim()

const lengthOf = (element: Element | undefined): number => textOf(element).length

/** A cell's text as a number, with the commas that group its digits taken out. */
const numberOf = (value: string): number => Number(value.replaceAll(',', ''))

/** The slots a child names for itself, which hold content other than rows. */
const STATUS = new Set(['empty', 'error', 'loading'])
const NAMED = new Set([...STATUS, 'heading'])

/** How tall a row is taken to be, in pixels, until it is drawn and measured. */
const ESTIMATE = 40

/**
 * @summary A table of data, laid out on a grid.
 *
 * @description
 * Lays out the rows on a CSS grid, so every column lines up across rows and
 * each row stays a real element that can be styled, hidden, or made
 * interactive. A `<table>` layout aligns columns but limits almost everything
 * else.
 *
 * A grid of elements has no table structure for assistive technology, so the
 * roles are set explicitly: `table`, `row`, `cell`, `columnheader`, and
 * `rowheader` for a `header` cell in a row of values. Rows are
 * `display: contents`, so their cells become items of the one grid.
 *
 * **Sorting.** A column with `sortable` and a `field` draws its heading as a
 * button that sorts the rows by the text of its cells, numbers by their value.
 * Your markup is not reordered: the table draws the rows in the sorted order.
 *
 * 1. Each press cycles the column through ascending, descending, and the
 *    order the rows were written in, which keeps a server's own ranking
 *    reachable.
 * 2. `helix-before-sort` asks first, with `field:direction`, or empty for the written
 *    order. Refuse it to keep the order, or to sort the rows yourself and set
 *    `sort`.
 * 3. `helix-sort` follows once the order stands, and `sort` holds it.
 * 4. The heading carries `aria-sort`, and a screen reader hears `sorted-label`
 *    ("Sorted by Name, ascending") or `unsorted-label` from a polite region.
 *
 * Tab reaches each sort button, and Enter or Space presses it.
 *
 * The `heading` slot names the table: slot a heading or a line of text into
 * it, and the table is named by its words. An `aria-label` or `aria-labelledby` on the
 * host wins over it.
 * A table with no name is reported once in a development build.
 *
 * **Selecting.** `selectable` adds a column of checkboxes.
 *
 * 1. Each row is known by its `value`, or by its place among the rows where it
 *    has none, and `selected` holds the chosen keys, comma separated, the same
 *    shape `DataTable` uses. `default-selected` is where it starts.
 * 2. A row's checkbox is named by `select-row-label` ("Select {row}") with the
 *    words of the row's first cell. The checkbox in the heading selects every
 *    row, and shows a dash while only some are chosen.
 * 3. `helix-before-select` asks first, with every key the change would leave.
 *    Refuse it to keep the selection. `helix-select` follows once it stands.
 * 4. A chosen row takes `:state(selected)`, and a screen reader hears
 *    `selected-label` ("2 selected") from a polite region.
 *
 * Tab reaches each checkbox, and Space ticks it. To act on one row, put a
 * link or a button in a cell, or give the row an `href`.
 *
 * `selection-mode="single"` selects one row at a time: ticking a row lets go
 * of the one before, the heading holds no checkbox, and Shift and Control with
 * A take in nothing more. `selection-behavior="replace"` makes a press on a
 * row, anywhere but its own controls, select it alone, as a file list does,
 * and in a `grid` table the arrow keys carry the selection with them. Control
 * or Command with a press adds or takes out the row, and with an arrow moves
 * without selecting. Shift with a press takes in the rows from the one last
 * chosen.
 *
 * **Nesting rows.** A row with `parent` sits under the row of that key, as
 * a file sits in a folder. The table then draws a column of disclosure
 * buttons, under a heading named by `expand-column-label`: a row with rows
 * under it has a button named by `expand-row-label` ("Expand {row}") that
 * says with `aria-expanded` whether it is open, and the rows under a shut row
 * are not drawn. `expanded` holds the open rows' keys, comma separated, and
 * `default-expanded` is where it starts. A press asks with
 * `helix-before-expand` and tells with `helix-expand`, both from the row, so
 * you can refuse it or load the rows on the way. A sort orders the rows
 * under each row among themselves, and in a `grid` table the table is a
 * `treegrid` whose rows say their depth.
 *
 * **Moving rows.** `reorderable` adds a column of grips before the checkboxes,
 * under a heading named by `row-grips-label`.
 *
 * 1. Each row is known by its `value`, or by its place among the rows where it
 *    has none, as for selecting.
 * 2. A grip is a button named by `move-row-label` ("Move {row}") with the
 *    words of the row's first cell. Drag it to move its row, and the page
 *    scrolls near an edge. Or press it with Space, Enter, or a click to pick
 *    the row up, move it with Up, Down, Home, and End, and press it again to
 *    drop it. A click on another row drops it there, and Escape puts it back.
 * 3. `helix-before-reorder` asks first, and `helix-reorder` follows with
 *    `keys`, every row's key in the new order. Focus goes back to the moved
 *    row's grip once you have moved it.
 * 4. Each step is said in the table's live region, in words you can change:
 *    `picked-up-label`, `moved-label`, `dropped-label`, and `canceled-label`.
 *    The grips do nothing while a sort is set.
 *
 * **A grid.** `grid` makes the table one tab stop that the arrow keys move
 * through cell by cell, the headings included, as React Aria's table is. The
 * table is then a `grid` and each value a `gridcell`.
 *
 * | Key | What it does |
 * |---|---|
 * | Right, Left | Moves one cell along the row. Left moves on, on a right-to-left page. |
 * | Down, Up | Moves one row, the headings included. |
 * | Home, End | Moves to the first or the last cell of the row. |
 * | Control with Home or End | Moves to the first or the last cell of the table. |
 * | Page Down, Page Up | Moves by the rows that fit in view. |
 * | Enter, F2 | Moves into the cell's links and controls. Escape or F2 moves back to the cell, and Tab moves between the controls of one cell. |
 * | Enter on a cell of a row with `href` | Follows the row's link. |
 * | Enter, Space on a sortable heading | Sorts by the column. |
 * | Space on a row, Enter or Space on its checkbox cell | Selects the row, in a `selectable` table. |
 * | Enter or Space on a disclosure cell | Shows or hides the rows under the row, in a table whose rows nest. |
 * | Right on a disclosure cell | Shows the rows under a shut row, and otherwise moves one cell along the row. Left does, on a right-to-left page. |
 * | Left on a disclosure cell | Hides the rows under an open row, and moves to the row this one sits under from any other. |
 * | Enter or Space on a grip cell | Picks the row up, or drops it, in a `reorderable` table. Up, Down, Home, and End move a row picked up, and Escape puts it back. |
 * | Down, Up, Page Down, Page Up under `selection-behavior="replace"` | Selects the row it moves to alone. Control or Command with the key moves without selecting. |
 * | Shift with Down or Up | Selects the rows it moves across, in a `selectable` table. |
 * | Shift with Space | Selects every row from the one last chosen, in a `selectable` table. |
 * | Control or Command with A | Selects every row, in a `selectable` table. |
 * | A letter or a word | Moves to the next row whose first cell starts with what you typed. |
 * | Tab | Leaves the table. |
 *
 * **Long tables.** `windowed` draws only the rows in view, as Data Table's
 * does, and the box of the table scrolls under headings that stick. The
 * table still says how many rows it has with `aria-rowcount`, and each row
 * its place with `aria-rowindex`. The keys reach every row, drawn or not, and
 * the row holding focus stays drawn when it scrolls away. Nested rows,
 * sorting, and selecting work as they do in a table that draws every row.
 *
 * **Loading more.** `load-more` sends `helix-load-more` once the end of the
 * table comes within a screen of view, in the box that scrolls it or the
 * page, or in the table's own box when it is `windowed`, once for each
 * number of rows: add rows and it can send it again. Set
 * `loading` while you fetch, and the table asks for nothing until it clears.
 *
 * When the rows did not load, set `error-text`, such as "The orders did not
 * load", and put a button that tries again in the `error` slot. The line shows
 * the words and then the button, after the rows in place of the empty and
 * loading lines, the live region says it, and the table takes the `error`
 * state. Clear it once you try again.
 *
 * **Rows slide to their places.** When the table sorts, or you add, remove or
 * reorder rows, each one moves from where it was drawn to where it is now, its
 * cells together, and a row you add fades in. The table times it from
 * `--table-move-duration` and `--table-move-easing`, which the styled tier
 * sets from the duration and easing tokens. Here neither is set, so nothing
 * moves until you set them. Under reduced motion nothing moves, whatever they
 * say.
 *
 * The other CSS custom properties listed for this component are written by it
 * and read by the stylesheet that draws it. Do not set them. Each holds a
 * number the component computes and CSS cannot, so the stylesheet can draw the
 * table without measuring anything.
 *
 * @since 0.1.0
 * @status stable
 * @category data
 * @aliases DataTable, Grid table
 * @use A short table you write out by hand, with each row in the markup.
 * @instead data-table - Rows you pass as an array, with filtering and paging.
 * @instead description-list - One record's fields, each label beside its value.
 * @anatomy column
 * @anatomy row
 * @anatomy cell
 * @practice {reordering} Give each row a `value` in a `reorderable` table. - A row without one is known by its place, so its key changes as it moves.
 * @practice Put your rows in the order a reorder reports. - The table moves no element of yours.
 * @practice Set `grid` only where each cell may take focus. - A grid table gives every cell a `tabindex`, so focus can rest on it.
 * @documentation https://fusion.dev/design/components/table
 *
 * @slot - The table's rows.
 * @slot columns - The columns, as `TableColumn` elements. The table moves each column here itself, so markup that runs in a browser leaves it out; a server-rendered page writes `slot="columns"` on each column so the headings sit in place before the table upgrades.
 * @slot empty - Content shown when there are no rows and none are loading, such as a picture and a link. Falls back to `empty-text`, which the live region still says.
 * @slot error - Content shown after `error-text` while it is set, such as a button that tries again.
 * @slot heading - Words that name the table, shown above it, such as a heading.
 * @slot loading - Content shown while the rows load, such as a spinner. Falls back to `loading-text`, which the live region still says.
 *
 * @event {HelixBeforeExpandEvent} helix-before-expand - Fired from a row when its disclosure button is pressed, with every key that would be open in `detail.value`, separated by commas. Cancelable: cancel it to keep the row as it is.
 * @event {HelixBeforeReorderEvent} helix-before-reorder - Fired when a row is dropped at a new place, in a `reorderable` table, with every row's key in the new order. Cancelable: cancel it to keep the row where it is.
 * @event {HelixBeforeSelectEvent} helix-before-select - The selection is about to change. The event carries every selected key, separated by commas. Cancelable: cancel it to keep the current selection.
 * @event {HelixBeforeSortEvent} helix-before-sort - A different sort order was requested, as `field:direction`, or empty for the order the rows were written in. Cancelable: cancel it to keep the current order.
 * @event {HelixExpandEvent} helix-expand - Fired from a row once the rows under it are shown or hidden, with every open key in `detail.value`, separated by commas, which `expanded` also holds.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired, in a table with `load-more`, when the end of the table comes within a screen of view, once for each number of rows.
 * @event {HelixReorderEvent} helix-reorder - Fired after `helix-before-reorder` when nobody canceled it. Move your rows to the order in `keys`.
 * @event {HelixSelectEvent} helix-select - Fired after the selection changes, with every selected key, separated by commas.
 * @event {HelixSortEvent} helix-sort - Fired after the sort order changes, with the new order.
 *
 * @csspart after - The space that stands in for the rows below the window. Only while `windowed`.
 * @csspart before - The space that stands in for the rows above the window. Only while `windowed`.
 * @csspart checkbox - The checkbox in the heading that selects every row, in a `selectable` table.
 * @csspart checkbox-box - The box drawn for the checkbox's input.
 * @csspart checkbox-control - The checkbox's input.
 * @csspart checkbox-feedback - Forwarded from the checkbox. Not shown in the table.
 * @csspart checkbox-field - The row that holds the checkbox's box.
 * @csspart checkbox-hint - Forwarded from the checkbox. Not shown in the table.
 * @csspart checkbox-label - Forwarded from the checkbox. The label is read by screen readers only.
 * @csspart checkbox-mark - The check mark, or the dash while some rows are selected.
 * @csspart checkbox-mark-checked - Added to `checkbox-mark` while its box is checked.
 * @csspart checkbox-mark-dash - Added to `checkbox-mark` while it draws the dash, which it keeps until its box is checked.
 * @csspart checkbox-mark-indeterminate - Added to `checkbox-mark` while only some rows are selected.
 * @csspart drag-preview - A copy of the row a pointer drags by its grip, which follows the pointer in the top layer until the row is let go, in a `reorderable` table. Hidden from assistive technology.
 * @csspart empty - The text shown when there are no rows.
 * @csspart error - The line shown after the rows while `error-text` is set, in place of the empty and loading text.
 * @csspart expand-head - The heading over the disclosure buttons, in a table whose rows nest.
 * @csspart grid-end - An empty box after the rows, in a `grid` table. Tab focuses it on its way out of the table, so the key leaves from the end.
 * @csspart grid-start - An empty box before the rows, in a `grid` table. Shift with Tab focuses it on its way out of the table.
 * @csspart grip-head - The heading over the row grips, in a `reorderable` table.
 * @csspart head - The row that holds the column headings. It has `display: contents`, so it takes no space of its own.
 * @csspart live - A live region that repeats the empty and loading text, and says each step of a move, so screen readers announce it when it changes. Visually hidden in the styled tier.
 * @csspart loading - The text shown while the rows are loading.
 * @csspart select-all - The heading that holds the checkbox that selects every row.
 * @csspart skeleton-cell - A placeholder cell in a row a loading table keeps room for, one under each column. Hidden from screen readers.
 * @csspart skeleton-row - A placeholder row a loading table with no rows draws for each row `loading-rows` keeps room for, in place of the loading text. Hidden from screen readers, which hear the live region.
 * @csspart table - The grid.
 *
 * @cssproperty --table-move-duration - How long a row takes to slide to its new place, or to fade in. Unset, nothing moves.
 * @cssproperty --table-move-easing - The curve a row slides and fades in along.
 * @cssproperty --table-template - The column track list the table works out from its columns. The component writes it inline on the element that reads it, so setting it has no effect. Set `columns` to change the tracks.
 *
 * @cssstate empty - While there are no rows and none are loading.
 * @cssstate error - While `error-text` is set.
 * @cssstate loading - While `loading` is set, as the rows are on their way.
 * @cssstate scroll-focused - The table itself has keyboard focus, which it takes while its columns run past its box, so the arrow keys can scroll them.
 */
@customElement('helix-headless-table')
export class HelixHeadlessTable extends MixinCollection(HelixElement) {
  protected static override markRules = [VIRTUAL_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-table': { selectAllLabel: 'Alle Zeilen auswählen' } })`.
   */
  static words = 'helix-table'

  /** The empty and loading lines are the `empty` and `loading` slots. */
  protected override statusSlots = true

  /**
   * The word for an ascending sort, in a `sorted-label` that writes `{order}`.
   *
   * @deprecated Write the whole sentence for each order in `sorted-label`, with
   * `{direction, select, ascending {...} descending {...} other {...}}`.
   * Removed in the next major version.
   */
  @words
  @property({ attribute: 'ascending-label' })
  ascendingLabel = 'ascending'

  /**
   * What screen readers hear when a held row is put back, or a move is
   * refused, in a `reorderable` table.
   */
  @words
  @property({ attribute: 'canceled-label' })
  canceledLabel = 'Canceled'

  /**
   * The column widths as one track list, written once on the table.
   *
   * With `TableColumn` children, each track sizes the column in its place, a
   * hidden column counted, so hiding one takes its track with it and the rest
   * keep theirs. The columns decide how many tracks there are and this list
   * only how wide: a track past the last column is dropped, and a column past
   * the last track shares what is left. With no columns declared it is the
   * whole track list. Tracks count as the grid counts them, so `minmax(0, 1fr)`
   * is one and `repeat(2, 8rem)` is two, and one the grid would refuse leaves
   * its column at the default rather than taking the table down to one column.
   *
   * **A column's own `width` wins over its track here.** The width is written
   * on the column it sizes, which is the more particular statement, and it is
   * where a resize lands: a reader dragging a column's edge writes `width`, so
   * were this list to win, the drag would move the separator and leave the
   * track where the list put it. This is the table's default for its columns,
   * and each column may say otherwise.
   *
   * **It is also the only track list a server can send.** The shim has no tree
   * to walk, so a render there knows of no columns and this attribute is the
   * whole answer: a table given one lays its grid out in the first paint, and a
   * table sized only by its columns takes, until it upgrades, a track for each
   * column at the width a column with no `width` takes (`helix.css`).
   *
   * Data Table takes the same list, for the same reason: a data table that
   * serves its first page as rows is laid out by it before it upgrades.
   */
  @property()
  columns = ''

  /**
   * The keys of the rows whose rows are shown at the start, separated by
   * commas. Used until `expanded` is set.
   */
  @property({ attribute: 'default-expanded' })
  defaultExpanded = ''

  /**
   * The keys selected at the start, separated by commas. Used until `selected`
   * is set.
   */
  @property({ attribute: 'default-selected' })
  defaultSelected = ''

  /**
   * The starting sort order, used until `sort` is set.
   */
  @property({ attribute: 'default-sort' })
  defaultSort = ''

  /**
   * The word for a descending sort, in a `sorted-label` that writes `{order}`.
   *
   * @deprecated Write the whole sentence for each order in `sorted-label`, with
   * `{direction, select, ascending {...} descending {...} other {...}}`.
   * Removed in the next major version.
   */
  @words
  @property({ attribute: 'descending-label' })
  descendingLabel = 'descending'

  /** What screen readers hear when a held row is dropped, in a `reorderable` table. */
  @words
  @property({ attribute: 'dropped-label' })
  droppedLabel = 'Dropped'

  /**
   * The text shown and announced when the rows could not load. Set it when a
   * fetch fails, and clear it once you try again. Empty, the default, shows
   * nothing.
   *
   * While it is set, a line after the rows shows it, followed by your own
   * content in the `error` slot, in place of the empty and loading lines, and
   * the live region says it.
   */
  @property({ attribute: 'error-text' })
  errorText = ''

  /** The name of the heading over the disclosure buttons. */
  @words
  @property({ attribute: 'expand-column-label' })
  expandColumnLabel = 'Expand'

  /**
   * The keys of the rows whose rows are shown, separated by commas, in a table
   * whose rows nest. A press on a row's disclosure button asks first, and
   * `default-expanded` seeds what this element then owns.
   */
  @property()
  get expanded(): string {
    return this.expandedState ?? this.defaultExpanded
  }

  set expanded(next: string) {
    const previous = this.expanded
    this.expandedState = next
    this.requestUpdate('expanded', previous)
  }

  /** The name of a row's disclosure button. `{row}` is the words of the row's first cell. */
  @words
  @property({ attribute: 'expand-row-label' })
  expandRowLabel = 'Expand {row}'

  /**
   * The table's name where neither `label` nor an `aria-label` or
   * `aria-labelledby` on the host gives it one.
   */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Table'

  /**
   * Makes the table a grid: one tab stop, and the arrow keys, Home, End and the
   * Page keys move focus between its cells, the headings included. Enter moves
   * into a cell's controls, and Tab leaves the table.
   *
   * Off by default, where the table is a static `table` and Tab reaches each
   * link and control in it. On, the table writes a `tabindex` onto each of its
   * cells, which is the one way a cell of your markup can take focus.
   */
  @property({ type: Boolean })
  grid = false

  /**
   * Accessible name for the table.
   *
   * An `aria-label` or `aria-labelledby` on the host names the table too, and
   * wins over this.
   */
  @property()
  label = ''

  /**
   * How many rows' height a loading table with no rows keeps, so the page
   * under it holds still when they arrive. Unset, 0, the loading line is one
   * line tall.
   *
   * **Set it when you know about how many rows come back.** A loading table
   * stood 100 pixels tall, its headings and the loading line, and 208 once
   * four rows arrived, so everything under it moved 108 pixels down the
   * moment the data came. Only while `loading` is set and there are no rows:
   * a table that reloads keeps the rows it has, dimmed, and needs no room.
   */
  @property({ attribute: 'loading-rows', converter: numberConverter('loading-rows', 0, 'rows') })
  loadingRows = 0

  /**
   * Sends `helix-load-more` once the end of the table comes within a screen
   * of view, so you can add the next rows as a reader nears them.
   *
   * It is sent once for each number of rows. After a load that failed, clear
   * `error-text` to have it sent again when a reader comes back to the end.
   * To try again at once, fetch the rows yourself.
   */
  @property({ attribute: 'load-more', type: Boolean })
  loadMore = false

  /**
   * What screen readers hear each time a key moves a held row, in a
   * `reorderable` table. `{name}` is the row's words, `{position}` the place it
   * would go, counting from 1, and `{count}` the number of rows.
   */
  @words
  @property({ attribute: 'moved-label' })
  movedLabel = '{name} moved to position {position} of {count}'

  /**
   * The name of a row's grip, in a `reorderable` table. `{row}` is replaced
   * with the words of the row's first cell.
   */
  @words
  @property({ attribute: 'move-row-label' })
  moveRowLabel = 'Move {row}'

  /**
   * What screen readers hear when a key or a click picks up a row, in a
   * `reorderable` table. `{name}` is the row's words.
   */
  @words
  @property({ attribute: 'picked-up-label' })
  pickedUpLabel = 'Picked up {name}'

  /**
   * Adds a column of grips that move rows, by dragging or with the keys. The
   * table moves no row itself: you move your rows on `helix-reorder`.
   */
  @property({ type: Boolean })
  reorderable = false

  /** The name of the heading over the row grips, in a `reorderable` table. */
  @words
  @property({ attribute: 'row-grips-label' })
  rowGripsLabel = 'Move rows'

  /**
   * Adds a column of checkboxes for selecting rows. Each row is known by its
   * `value`, and by its place among the rows as written where it has none.
   */
  @property({ type: Boolean })
  selectable = false

  /** The name of the checkbox in the heading that selects every row. */
  @words
  @property({ attribute: 'select-all-label' })
  selectAllLabel = 'Select every row'

  /**
   * The name of the heading over the checkboxes under
   * `selection-mode="single"`, where it holds no checkbox of its own.
   */
  @words
  @property({ attribute: 'select-column-label' })
  selectColumnLabel = 'Select'

  /**
   * The keys of the selected rows, separated by commas.
   *
   * A reader's press fires `helix-before-select` first, and refusing it leaves the
   * selection as it was. `default-selected` seeds a selection this element
   * then owns.
   */
  @property()
  get selected(): string {
    return this.selectedState ?? this.defaultSelected
  }

  set selected(next: string) {
    const previous = this.selected
    this.selectedState = next
    this.requestUpdate('selected', previous)
  }

  /**
   * What screen readers hear when the chosen rows change. `{count}` is how many
   * rows are chosen, written in the locale, and a language that needs plural
   * forms writes them: `{count, plural, one {# wybrany} few {# wybrane} many
   * {# wybranych} other {# wybranego}}`.
   */
  @words
  @property({ attribute: 'selected-label' })
  selectedLabel = '{count} selected'

  /**
   * What a press on a row, or in a `grid` table a key that moves to one, does
   * to the rows already selected: `toggle`, the default, leaves them to the
   * checkboxes, and `replace` selects the row alone.
   */
  @property({ attribute: 'selection-behavior' })
  selectionBehavior: 'replace' | 'toggle' = 'toggle'

  /**
   * How many rows a `selectable` table selects: `multiple`, the default, or
   * `single`, one at a time.
   */
  @property({ attribute: 'selection-mode' })
  selectionMode?: 'multiple' | 'single'

  /**
   * The name of a row's checkbox. `{row}` is replaced with the words of the
   * row's first cell.
   */
  @words
  @property({ attribute: 'select-row-label' })
  selectRowLabel = 'Select {row}'

  /**
   * The sort order, as `field:direction`, where `field` is a sortable column's
   * `field`.
   *
   * The rows are compared by the text of their cells in that column, numbers by
   * their value. A reader's click on a sortable heading fires `helix-before-sort`
   * first, and refusing it leaves the order as it was. `default-sort` seeds an
   * order this element then owns.
   */
  @property()
  get sort(): string {
    return this.sortState ?? this.defaultSort
  }

  set sort(next: string) {
    const previous = this.sort
    this.sortState = next
    this.requestUpdate('sort', previous)
  }

  /**
   * What screen readers hear when the table is sorted. `{column}` is the
   * column's heading and `{direction}` is `ascending` or `descending`, so each
   * order has its whole sentence. `{order}` is the deprecated
   * `ascending-label` or `descending-label`.
   */
  @words
  @property({ attribute: 'sorted-label' })
  sortedLabel =
    '{direction, select, ascending {Sorted by {column}, ascending} descending {Sorted by {column}, descending} other {Sorted by {column}}}'

  /** What screen readers hear when the table stops being sorted. */
  @words
  @property({ attribute: 'unsorted-label' })
  unsortedLabel = 'Not sorted'

  /**
   * Draws only the rows in view, with empty space in place of the rest, as
   * Data Table's `windowed` does. The table's box then scrolls, at the
   * height `--table-block-size` gives it in the styled tier, and the
   * headings stick to its top.
   *
   * Off by default. Windowing costs a scroll listener, a measurement per row
   * drawn, and a height on the table, and a table of twenty rows should pay
   * none of them.
   */
  @property({ reflect: true, type: Boolean })
  windowed = false

  @state()
  private sortState: string | undefined = undefined

  @state()
  private selectedState: string | undefined = undefined

  @state()
  private expandedState: string | undefined = undefined

  /** Whether any row sits under another, which makes the table a tree. */
  private get nests(): boolean {
    return this.remember(
      'nests',
      () => this.childrenKnown && this.keyed.some(({ row }) => (row.parent ?? '') !== ''),
    )
  }

  /**
   * What the table read from its rows, kept until anything asks for an
   * update or the turn ends.
   *
   * **Read once rather than on every question.** A render, the assignment
   * and the keyboard each asked for the rows in order dozens of times, and
   * each answer walked every row: in Chromium a windowed table of 3,000 rows
   * took 89 milliseconds to move its window, 42 of them reading the keys.
   */
  private memo: { arranged?: Element[]; keyed?: { key: string; row: Row }[]; nests?: boolean } = {}

  private remember<K extends keyof HelixHeadlessTable['memo']>(
    key: K,
    compute: () => NonNullable<HelixHeadlessTable['memo'][K]>,
  ): NonNullable<HelixHeadlessTable['memo'][K]> {
    const memo = this.memo
    if (Object.keys(memo).length === 0) {
      queueMicrotask(() => {
        if (this.memo === memo) {
          this.memo = {}
        }
      })
    }
    memo[key] ??= compute()
    return memo[key] as NonNullable<HelixHeadlessTable['memo'][K]>
  }

  /** @internal Forgets what was read from the rows, then asks for an update as Lit does. */
  override requestUpdate(
    name?: PropertyKey,
    oldValue?: unknown,
    options?: Parameters<HelixElement['requestUpdate']>[2],
  ): void {
    this.memo = {}
    super.requestUpdate(name, oldValue, options)
  }

  /** The keys of the rows whose rows are shown. */
  private get open(): Set<string> {
    return new Set(commaList(this.expanded))
  }

  /**
   * Shows or hides the rows under the row of `key`, asking first from the row,
   * and saying so from it once it stands. Both carry every key that is open,
   * or would be, which is what `expanded` holds.
   */
  private toggleRow(key: string): void {
    const row = this.rowFor(key)
    if (!row) {
      return
    }
    const keys = this.open
    if (keys.has(key)) {
      keys.delete(key)
    } else {
      keys.add(key)
    }
    requestChange({
      apply: (value) => {
        const previous = this.expanded
        this.expandedState = value
        this.requestUpdate('expanded', previous)
        row.dispatchEvent(new HelixExpandEvent({ value }))
      },
      event: (value) => new HelixBeforeExpandEvent({ value }),
      host: row,
      next: inRowOrder(keys, this.everyKey).join(','),
    })
  }

  /** Whether the heading names the table, so taking it away clears only this element's own name. */
  private headed = false

  /**
   * Carries a host `aria-label` and `aria-labelledby` to the grid, which is
   * the element with the `table` role.
   *
   * A heading the table is named by is the consumer's markup, beside the
   * host, and an IDREF on the host named a generic wrapper while the table
   * itself kept its default name.
   */
  protected readonly aria = new AriaForwardController(this, {
    label: true,
    target: () => this.partNamed('table'),
  })

  /** The keyboard of a `grid` table, in `grid-controller.ts`. */
  private readonly gridKeys = new TableGridController(this, {
    activate: (place, event) => this.activate(place, event),
    arrive: (to, control) => {
      if (this.replaces && !control) {
        this.chooseOnly(to)
      }
    },
    columns: () => this.tableColumns.filter((column) => column.shown),
    disclose: (at, forward) => this.disclose(at, forward),
    drawn: () => (this.windowed ? new Set(this.drawnRows) : undefined),
    lead: () => this.lead,
    on: () => this.grid,
    part: (name) => this.partNamed(name),
    reveal: (row) => this.revealRow(row),
    rows: () => (this.childrenKnown ? this.arrangedRows : []),
    rowWords: () => this.arrangedRows.map((row) => textOf(row.children[0])),
    selectAll: () =>
      this.selectable &&
      !this.single &&
      this.requestSelected(new Set([...this.chosen, ...this.enabledKeys])),
    selectRange: (to, from) => this.selectRange(to, from),
  })

  /**
   * The slice of a long table that is drawn, under `windowed`. The rows are
   * the page's elements, so the window is which of them the body slot is
   * given: a row it is not given is not laid out and not in the
   * accessibility tree.
   */
  private readonly virtualize = new VirtualizeController(this, {
    container: () => (this.windowed ? this.partNamed('table') : null),
    count: () => this.arrangedCount,
    estimate: () => ESTIMATE,
    measured: () => this.windowed,
    rows: () => (this.windowed ? this.measuredRows() : []),
  })

  /** How many rows are drawn in order, read when the rows are assigned. */
  private arrangedCount = 0

  /** A `windowed` table has rows while it holds any, drawn or not. */
  protected override get hasRows(): boolean {
    return (this.windowed && this.arrangedCount > 0) || super.hasRows
  }

  /** The rows the body slot was last given, under `windowed`. */
  private drawnRows: Element[] = []

  /**
   * Sliding each row to its new place when the table sorts or the page changes
   * its rows. Looked for after each update, because the table draws its rows
   * in order by assigning them, and in the table's own box, which scrolls
   * sideways.
   */
  protected readonly motion = new LayoutMotionController(this, {
    items: () =>
      (this.windowed ? this.drawnRows : this.arrangedRows).filter(
        (row): row is HTMLElement => row instanceof HTMLElement,
      ),
    scroller: () => this,
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--table-move-duration'),
        easing: style.getPropertyValue('--table-move-easing'),
      }
    },
    watch: 'updates',
  })

  /**
   * The rows drawn now, each by its first cell, with its place among the
   * rows. A row is `display: contents` and has no box, and a cell is a grid
   * item stretched to its row, as Data Table measures its rows.
   */
  private measuredRows(): { element: HTMLElement; index: number }[] {
    const rows = this.arrangedRows
    const at = new Map(rows.map((row, index) => [row, index]))
    return this.drawnRows.flatMap((row) => {
      const cell = [...row.children].find(
        (child) => child.getAttribute('hidden') === null && child.getAttribute('slot') === null,
      )
      const index = at.get(row)
      return cell instanceof HTMLElement && index !== undefined ? [{ element: cell, index }] : []
    })
  }

  /** The row outside the window that stays drawn: the grid's stop, or the row holding focus. */
  private keptRow(rows: Element[]): number | undefined {
    const { first, last } = this.virtualize.window
    /* In a grid the stop, which focus is on or on its way to. */
    const active = (this.getRootNode() as Document | ShadowRoot).activeElement
    const focused = this.grid
      ? this.gridKeys.current().row
      : rows.findIndex((row) => active !== null && row.contains(active))
    return focused >= 0 && (focused < first || focused >= last) ? focused : undefined
  }

  /**
   * The rows to draw under `windowed`: the window, and the row kept for
   * focus beside it on its side.
   */
  private windowOf(rows: Element[]): Element[] {
    const { first, last } = this.virtualize.window
    const drawn = rows.slice(first, last)
    const kept = this.keptRow(rows)
    const row = kept === undefined ? undefined : rows[kept]
    if (kept !== undefined && row) {
      return kept < first ? [row, ...drawn] : [...drawn, row]
    }
    return drawn
  }

  /**
   * Scrolls drawn row `row` into view below the headings, and moves the
   * window to it, before a key focuses it.
   */
  private revealRow(row: number): void {
    if (!this.windowed) {
      return
    }
    const heading = this.gridKeys.cellAt({ column: 0, row: -1 })
    this.virtualize.reveal(row, heading?.getBoundingClientRect().height ?? 0)
    this.virtualize.measure()
  }

  /**
   * Moving rows by their grips, in a `reorderable` table. The rows are the
   * page's, so a drop asks the page to move them, and the grips do nothing
   * while a sort decides the order.
   */
  private readonly reorder = new ReorderController(this, {
    axis: 'block',
    /* A row has no box of its own, so its grip's stands for it. */
    box: (key) => this.gripOf(this.rowFor(key))?.getBoundingClientRect(),
    enabled: () => this.reorderable && !parse(this.sort),
    grip: (event) => {
      const path = event.composedPath()
      const found = this.keyed.find(({ row }) => path.includes(this.gripOf(row) as Element))
      const element = this.gripOf(found?.row)
      return found && element ? { element, key: found.key } : undefined
    },
    item: (event) => {
      const path = event.composedPath()
      return this.keyed.find(({ row }) => path.includes(row))?.key
    },
    keys: () => this.everyKey,
    kind: 'row',
    name: (key) => textOf(this.rowFor(key)?.children[0]) || key,
    preview: (key) => this.rowFor(key),
    refocus: (key) => this.gripOf(this.rowFor(key))?.focus(),
  })

  /** The columns drawn before the consumer's cells: the grips, then the checkboxes. */
  private get lead(): LeadColumn[] {
    return [
      ...(this.reorderable ? (['grip'] as const) : []),
      ...(this.selectable ? (['select'] as const) : []),
      ...(this.nests ? (['expand'] as const) : []),
    ]
  }

  /** The row that stands for a key. */
  private rowFor(key: string): Row | undefined {
    return this.keyed.find((one) => one.key === key)?.row
  }

  /**
   * What takes focus for a row's grip, in a `reorderable` table: the cell in a
   * grid, where every cell takes focus, and the button otherwise.
   */
  private gripOf(row: Row | undefined): HTMLElement | null | undefined {
    const cell = row?.shadowRoot?.querySelector<HTMLElement>('[part~="grip"]')
    return this.grid ? cell : cell?.querySelector('button')
  }

  /**
   * Asks for a different order, and reports whether the request stood.
   */
  private requestSort(next: string): boolean {
    return requestChange({
      apply: (value) => {
        const previous = this.sort
        this.sortState = value
        this.requestUpdate('sort', previous)
        this.dispatchEvent(new HelixSortEvent({ value }))
      },
      event: (value) => new HelixBeforeSortEvent({ value }),
      host: this,
      next,
    })
  }

  /**
   * Cycles the sort order of one column, as a click on its heading does.
   *
   * Ascending, descending, then the order the rows were written in.
   */
  toggleSort(field: string): boolean {
    return this.requestSort(format(cycle(parse(this.sort), field)))
  }

  /**
   * The rows in the order they are drawn: sorted by `sort`, and as written
   * where there is no sort.
   *
   * **Drawn in order by assignment.** A manually assigned slot draws its nodes
   * in the order they were assigned, so the rows move on screen and in the
   * accessibility tree while the consumer's markup stays as it was written,
   * which is what a framework holding those rows needs.
   */
  private get arrangedRows(): Element[] {
    return this.remember('arranged', () => this.arrange())
  }

  /** The rows in the order they are drawn, worked out again. */
  private arrange(): Element[] {
    const rows = this.slotted
    const spec = parse(this.sort)
    const declared = this.tableColumns
    const index = spec
      ? declared.findIndex((column) => column.canSort && column.field === spec.field)
      : -1
    let ordered = rows
    if (spec && index >= 0) {
      const records = rows.map((element) => ({ element, value: textOf(element.children[index]) }))
      /* A column of numbers compares as numbers, so `980` comes before `1,204`
         and a negative sorts below zero. A column with any word in it collates
         as text, digits by their value. */
      const numeric = records.every(({ value }) => value === '' || Number.isFinite(numberOf(value)))
      const order = numeric
        ? (row: DataRow): unknown => (row.value === '' ? '' : numberOf(row.value as string))
        : (row: DataRow): unknown => row.value
      const sorted = sort(records, spec, [
        { field: spec.field, order },
      ]) as unknown as typeof records
      ordered = sorted.map((record) => record.element)
    }
    return this.nests ? this.nested(ordered) : ordered
  }

  /**
   * The rows of a tree in the order they are drawn: each row followed by the
   * rows under it while it is open, at every depth, keeping the order `rows`
   * is in among the rows under one row. A row under a key no row has is drawn
   * at the top.
   */
  private nested(rows: Element[]): Element[] {
    const keys = new Map(this.keyed.map(({ key, row }) => [row as Element, key]))
    const present = new Set(keys.values())
    const under = new Map<string, Element[]>()
    for (const row of rows) {
      const parent = (row as Row).parent ?? ''
      const at = parent !== '' && present.has(parent) ? parent : ''
      under.set(at, [...(under.get(at) ?? []), row])
    }
    const open = this.open
    const drawn: Element[] = []
    const seen = new Set<Element>()
    const walk = (parent: string): void => {
      for (const row of under.get(parent) ?? []) {
        /* A row set under one of its own rows would walk for ever. */
        if (seen.has(row)) {
          continue
        }
        seen.add(row)
        drawn.push(row)
        const key = keys.get(row) ?? ''
        if (open.has(key)) {
          walk(key)
        }
      }
    }
    walk('')
    return drawn
  }

  /** How deep each row sits, from 1, and whether rows sit under it, by key. */
  private shape(): Map<string, { branch: boolean; level: number }> {
    const parents = new Map(this.keyed.map(({ key, row }) => [key, row.parent ?? '']))
    const shapes = new Map<string, { branch: boolean; level: number }>()
    for (const key of parents.keys()) {
      let level = 1
      let at = parents.get(key) ?? ''
      const passed = new Set([key])
      while (at !== '' && parents.has(at) && !passed.has(at)) {
        passed.add(at)
        level += 1
        at = parents.get(at) ?? ''
      }
      shapes.set(key, { branch: false, level })
    }
    for (const parent of parents.values()) {
      const shape = shapes.get(parent)
      if (shape) {
        shape.branch = true
      }
    }
    return shapes
  }

  /** The sort last heard, so a render that changed nothing says nothing. */
  private heardSort: string | undefined = undefined

  /**
   * What the table says after a sort, once, in the collection's live region.
   *
   * A reader on a heading's button is not told that `aria-sort` moved, so the
   * new order is said. Not on the first render, which is the table arriving.
   */
  private news(): string {
    const current = this.sort
    let said = this.announced
    if (this.hasUpdated && current !== this.heardSort) {
      const parsed = parse(current)
      const column = parsed
        ? this.tableColumns.find((one) => one.field === parsed.field)
        : undefined
      said = parsed
        ? this.sortSaid(
            column?.textContent?.trim() || parsed.field,
            parsed.direction === 'asc' ? 'ascending' : 'descending',
          )
        : this.unsortedLabel
    }
    this.heardSort = current
    const selected = this.selectable ? this.selected : ''
    if (this.hasUpdated && current === this.heardSortBefore && selected !== this.heardSelected) {
      said = formatWords(this, 'selectedLabel', { count: this.chosen.size })
    }
    this.heardSortBefore = current
    this.heardSelected = selected
    return said
  }

  /**
   * The sentence a sort is said in: `sorted-label` with the column, and the
   * order both as `{direction}` and as the deprecated `{order}` word.
   */
  private sortSaid(column: string, direction: 'ascending' | 'descending'): string {
    return formatWords(this, 'sortedLabel', {
      column,
      direction,
      order: direction === 'ascending' ? this.ascendingLabel : this.descendingLabel,
    })
  }

  /** The sort as the last render had it, so a selection said beside a sort waits. */
  private heardSortBefore: string | undefined = undefined

  /** The selection last heard, so a render that changed nothing says nothing. */
  private heardSelected: string | undefined = undefined

  /** The rows as written, each with the key `selected` lists it by. */
  private get keyed(): { key: string; row: Row }[] {
    return this.remember('keyed', () =>
      this.slotted.map((row, index) => ({
        key: (row as Row).value || String(index),
        row: row as Row,
      })),
    )
  }

  /** The keys selected now. */
  private get chosen(): Set<string> {
    return new Set(commaList(this.selected))
  }

  /** Asks for a different set of selected rows, and reports whether the request stood. */
  private requestSelected(keys: ReadonlySet<string>): boolean {
    return requestChange({
      apply: (value) => {
        const previous = this.selected
        this.selectedState = value
        this.requestUpdate('selected', previous)
        this.dispatchEvent(new HelixSelectEvent({ value }))
      },
      event: (value) => new HelixBeforeSelectEvent({ value }),
      host: this,
      /* In row order, as Data Table writes it, whatever order the rows were
         pressed in. */
      next: inRowOrder(
        keys,
        this.keyed.map(({ key }) => key),
      ).join(','),
    })
  }

  /**
   * A checkbox this table drew asked to change: a row's, or the one in the
   * heading. Refused, and asked of the selection instead, so a box shows only
   * what `selected` says. A checkbox a consumer put in a cell is theirs and is
   * left alone.
   */
  private readonly handleToggle = (event: HelixBeforeCheckEvent): void => {
    const origin = event.composedPath()[0]
    if (!(origin instanceof Element) || origin.getAttribute('part') !== 'checkbox') {
      return
    }
    const root = origin.getRootNode()
    if (root === this.renderRoot) {
      event.preventDefault()
      this.chooseAll()
      return
    }
    const found = this.keyed.find(({ row }) => row.shadowRoot === root)
    if (!found) {
      return
    }
    event.preventDefault()
    this.chooseRow(found.key, event.detail.checked)
  }

  /** Every row's key, in the order the rows are written. */
  private get everyKey(): string[] {
    return this.keyed.map(({ key }) => key)
  }

  /** The keys of the rows that can be chosen: every row that is not `disabled`. */
  private get enabledKeys(): string[] {
    return this.keyed.filter(({ row }) => !row.disabled).map(({ key }) => key)
  }

  /** Whether the row of that key is `disabled`. */
  private isDisabled(key: string): boolean {
    return this.keyed.find((one) => one.key === key)?.row.disabled === true
  }

  /**
   * The checkbox in the heading: every row that can be chosen, or none of
   * them where each already is. A `disabled` row keeps what it had.
   */
  private chooseAll(): void {
    if (this.single) {
      return
    }
    this.requestSelected(new Set(toggleEvery(this.chosen, this.enabledKeys)))
  }

  /** Whether the table selects one row at a time. */
  private get single(): boolean {
    return this.selectionMode === 'single'
  }

  /** Whether a press or a move on a row selects it alone. */
  private get replaces(): boolean {
    return this.selectable && this.selectionBehavior === 'replace'
  }

  /**
   * Selects the drawn row `at` alone, and makes it where a range runs from.
   * Asks nothing where it is already the only one selected.
   */
  private chooseOnly(at: number): void {
    const row = this.arrangedRows[at]
    const found = this.keyed.find((one) => one.row === row)
    if (!found || found.row.disabled) {
      return
    }
    this.anchorKey = found.key
    const now = this.chosen
    if (now.size === 1 && now.has(found.key)) {
      return
    }
    this.requestSelected(new Set([found.key]))
  }

  /**
   * A press on a row under `selection-behavior="replace"`: it selects the row
   * alone, Control or Command adds or takes out the row, and Shift takes in
   * the rows from the one last chosen. A press on the row's own controls, its
   * checkbox or its grip is theirs.
   */
  private readonly handleRowClick = (event: MouseEvent): void => {
    if (!this.replaces || event.defaultPrevented) {
      return
    }
    const path = event.composedPath()
    const at = this.arrangedRows.findIndex((row) => path.includes(row))
    const row = this.arrangedRows[at] as Row | undefined
    if (!row) {
      return
    }
    const control = path.find(
      (node) =>
        node instanceof Element &&
        (node.matches('a[href], button, input, select, textarea, label, [contenteditable]') ||
          /* The row's own cells, the checkbox, the grip and the disclosure.
             Not its slot, which a press on any of the page's cells passes. */
          (node.getRootNode() === row.shadowRoot && node.localName !== 'slot')),
    )
    if (control) {
      return
    }
    if (event.shiftKey && !this.single) {
      this.selectRange(at, at)
      return
    }
    const found = this.keyed.find((one) => one.row === row)
    if (found && (event.ctrlKey || event.metaKey)) {
      this.chooseRow(found.key, !this.chosen.has(found.key))
      return
    }
    this.chooseOnly(at)
  }

  /** The key of the row a Shift range runs from: the one last chosen. */
  private anchorKey: string | undefined = undefined

  /**
   * Selects every row from the one last chosen to the drawn row `to`, keeping
   * what was already selected. With no row to run from, the range is the row
   * the reader is on, `from`, and it becomes the one to run from. Says whether
   * the table selects at all.
   */
  private selectRange(to: number, from: number): boolean {
    if (!this.selectable) {
      return false
    }
    /* One row at a time takes in nothing more: the row it reached is the one. */
    if (this.single) {
      this.chooseOnly(to)
      return true
    }
    const keyOf = new Map(this.keyed.map(({ key, row }) => [row as Element, key]))
    const keys = this.arrangedRows.map((row) => keyOf.get(row) ?? '')
    const { anchor, anchorKey } = anchorAt(keys, this.anchorKey, from)
    this.anchorKey = anchorKey
    const now = this.chosen
    const next = rangeAdd([...now], keys, anchor, to)?.filter(
      (key) => now.has(key) || !this.isDisabled(key),
    )
    if (next && next.length > now.size) {
      this.requestSelected(new Set(next))
    }
    return true
  }

  /** One row's checkbox, ticked or not. It becomes the row a range runs from. */
  private chooseRow(key: string, on: boolean): void {
    if (this.isDisabled(key)) {
      return
    }
    this.anchorKey = key
    const keys = this.single ? new Set(this.chosen.has(key) ? [key] : []) : this.chosen
    if (on) {
      if (this.single) {
        keys.clear()
      }
      keys.add(key)
    } else {
      keys.delete(key)
    }
    this.requestSelected(keys)
  }

  /**
   * Right or Left on a disclosure cell, as on a tree's item and as Data
   * Table's row headers do: on to open a shut row, back to shut an open one.
   * Back on a row that is shut, or has no rows under it, moves to the row it
   * sits under. Anything else moves along the row.
   */
  private disclose(at: number, forward: boolean): boolean | number {
    const rows = this.arrangedRows
    const row = rows[at] as Row | undefined
    const found = this.keyed.find((one) => one.row === row)
    if (!(row && found)) {
      return false
    }
    const arrow = treeArrow(
      { branch: row.branch ?? false, open: this.open.has(found.key) },
      forward ? 1 : -1,
    )
    if (arrow === 'open' || arrow === 'close') {
      this.toggleRow(found.key)
      return true
    }
    const parent = arrow === 'parent' ? rows.indexOf(this.rowFor(row.parent ?? '') as Row) : -1
    return parent >= 0 ? parent : false
  }

  /**
   * Enter, Space or F2 on a cell of a `grid` table, and whether it did
   * anything. Left alone, Enter and F2 move into the cell's controls.
   */
  private activate(place: GridCell, event: KeyboardEvent): boolean {
    const leads = this.lead
    const lead = leads[place.column] === 'select'
    if (event.key === 'F2') {
      return false
    }
    if (place.row >= 0 && leads[place.column] === 'expand') {
      const row = this.arrangedRows[place.row] as Row | undefined
      const found = this.keyed.find((one) => one.row === row)
      if (found && row?.branch) {
        this.toggleRow(found.key)
        return true
      }
      return false
    }
    if (place.row === -1) {
      if (lead) {
        this.chooseAll()
        return true
      }
      const shown = this.tableColumns.filter((one) => one.shown)
      const column = shown[place.column - leads.length]
      if (column?.canSort) {
        this.toggleSort(column.field)
        return true
      }
      return false
    }
    const row = this.arrangedRows[place.row] as Row | undefined
    const found = this.keyed.find((one) => one.row === row)
    if (this.selectable && found && (event.key === ' ' || lead)) {
      /* Under `replace` Space selects the row alone, and Control or Command
         with it adds or takes out the row, as a press does. */
      if (this.replaces && !lead && !(event.ctrlKey || event.metaKey)) {
        this.chooseOnly(place.row)
      } else {
        this.chooseRow(found.key, !this.chosen.has(found.key))
      }
      return true
    }
    if (event.key === 'Enter' && row?.href && !row.disabled) {
      followLink(this.ownerDocument, { href: row.href, rel: row.rel, target: row.target }, event)
      return true
    }
    return false
  }

  /**
   * Tells each row whether it is selected and what its checkbox is called.
   *
   * Pushed down for the reason the sort is: the selection is the table's, and
   * the checkbox is drawn by the row.
   */
  private markSelected(): void {
    const keys = this.chosen
    const still = Boolean(parse(this.sort))
    const tree = this.nests
    const shapes = tree ? this.shape() : undefined
    const open = this.open
    /* The rows drawn, in a `windowed` table, each told its place. */
    const drawn = this.windowed ? new Set<Element>(this.drawnRows) : undefined
    const places = drawn
      ? new Map(this.arrangedRows.map((row, index) => [row, index + 2]))
      : undefined
    for (const { key, row } of this.keyed) {
      if (!row.isTableRow) {
        continue
      }
      /* **A row out of view still gets its cells**, so it is laid out whole
         the moment it is drawn: given them only then, a row arrived a cell
         short of the grid's width for a render, and the rows after it moved
         by as much under the reader. Its words wait until it is drawn. */
      if (drawn && !drawn.has(row)) {
        const shape = shapes?.get(key)
        whenHydrated(row, () => {
          row.selectable = this.selectable
          row.gripLabel = this.reorderable ? row.gripLabel || ' ' : ''
          row.level = shape?.level ?? 0
          row.branch = shape?.branch ?? false
          row.open = open.has(key)
        })
        continue
      }
      const place = places?.get(row) ?? 0
      const name = textOf(row.children[0]) || key
      const label = formatWords(this, 'selectRowLabel', { row: name })
      const grip = this.reorderable ? formatWords(this, 'moveRowLabel', { row: name }) : ''
      const move = this.reorder.moveOf(key)
      /* Not into a row still hydrating what a server sent: see `whenHydrated`.
         A server cannot tell a row it is in a selectable table, so it serves no
         checkbox cell, and one written into the hydrating render is a template
         where the server's markup has none, which Lit refuses. */
      const shape = shapes?.get(key)
      const expand = tree ? formatWords(this, 'expandRowLabel', { row: name }) : ''
      whenHydrated(row, () => {
        row.selectable = this.selectable
        row.selected = keys.has(key)
        row.selectLabel = label
        row.gripLabel = grip
        row.gripStill = still
        row.move = move
        row.level = shape?.level ?? 0
        row.branch = shape?.branch ?? false
        row.open = open.has(key)
        row.expandLabel = expand
        row.expandWith = tree ? () => this.toggleRow(key) : undefined
        row.rowIndex = place
      })
    }
  }

  /**
   * Names the table by its heading, where the host names it no other way.
   *
   * Through element reflection, because the heading is the consumer's markup
   * and the table is in this shadow root, which an id cannot reach across.
   */
  private nameByHeading(): void {
    const named = this.hasAttribute('aria-label') || this.hasAttribute('aria-labelledby')
    this.headed = reflectElements(
      this.partNamed('table'),
      'ariaLabelledByElements',
      named ? [] : this.headings,
      this.headed,
    )
  }

  /** What the heading slot is given. */
  private get headings(): Element[] {
    return [...(this.children ?? [])].filter((child) => child.getAttribute('slot') === 'heading')
  }

  /**
   * Tells each column which way it is ordered, if it is the one.
   *
   * The table owns the sort and the column carries `aria-sort`, the same
   * arrangement `DataTable` has.
   */
  private markSorted(): void {
    const current = parse(this.sort)
    const android = onAndroid()
    for (const column of this.tableColumns) {
      column.sorted =
        current && column.canSort && column.field === current.field
          ? current.direction === 'asc'
            ? 'ascending'
            : 'descending'
          : undefined
      /* TalkBack reads no `aria-sort`, so on Android the sorted column's button
         says it, as React Aria's column header does. */
      column.sortWords =
        android && column.sorted
          ? this.sortSaid(column.textContent?.trim() || column.field, column.sorted)
          : ''
    }
  }

  /**
   * A click on a sortable heading's button.
   *
   * Enter and Space arrive here too, as the click the button makes of them.
   * Only the button sorts: a click on a column's separator is a resize.
   */
  private readonly handleHeadClick = (event: Event): void => {
    const path = event.composedPath()
    if (!path.some((node) => node instanceof Element && node.getAttribute('part') === 'sort')) {
      return
    }
    const columns = this.tableColumns
    const column = path.find((node): node is HelixHeadlessTableColumn =>
      columns.includes(node as HelixHeadlessTableColumn),
    )
    if (column?.canSort) {
      this.toggleSort(column.field)
    }
  }

  /** The columns declared as children, in the order they are written. */
  get tableColumns(): HelixHeadlessTableColumn[] {
    /* Read during `render`, through `template`, so it answers what a render may
       know: nothing on a server, whose shim has no tree, and nothing while
       hydrating what one sent. */
    return this.knownChildren.filter(
      (child): child is HelixHeadlessTableColumn =>
        'isTableColumn' in child && child.isTableColumn === true,
    )
  }

  /**
   * The track list, from the columns if there are any.
   *
   * Read from the DOM rather than kept, so adding or removing a column needs
   * nothing else to be told. A hidden column takes no track: left in, the
   * header row had a heading fewer than the grid had tracks, the first cell
   * filled the gap, and every row after it began a column late. Falls back to
   * the `columns` string for a table that declares no columns, and to a single
   * track for one that declares neither.
   */
  private get template(): string {
    const tracks = this.tracks
    /* The grips and the checkboxes take what they need and no more, ahead of
       everything. */
    const lead = this.lead.map(() => 'max-content ').join('')
    return tracks ? lead + tracks : tracks
  }

  /** The tracks of the columns, before any checkbox column. */
  private get tracks(): string {
    const declared = this.tableColumns
    if (declared.length === 0) {
      return this.columns
    }
    const listed = tracksOf(this.columns, declared.length)
    const fitted = this.fitted(declared, listed)
    return declared
      .flatMap((column, index) =>
        column.shown
          ? [column.width ? column.track : listed[index] || fitted[index] || column.track]
          : [],
      )
      .join(' ')
  }

  /**
   * Tracks for the columns that set nothing, from how much text each holds.
   *
   * **A column of sentences wraps and a column of values does not.** Every
   * column left at `minmax(max-content, 1fr)` asks for its longest cell on one
   * line, which is right for `eu-central-1` and wrong for a description: the
   * table grows as wide as its longest sentence and scrolls, on a phone and on
   * a desktop alike. So once any column holds more than `SHORT` characters,
   * the short columns keep `max-content`, and each long one wraps above a
   * `FLOOR`, taking a share of the room in proportion to its text.
   *
   * A table with no long column keeps the default, so a table of values lays
   * out as it always has. A column's `width` and a track in `columns` are both
   * statements an author made, and each wins over this.
   *
   * Characters stand in for width. They only have to rank columns against each
   * other, and a count needs no layout, so it reads the same before paint as
   * after. Sampled, so a table of thousands of rows reads `SAMPLE` of them.
   */
  private fitted(declared: HelixHeadlessTableColumn[], listed: string[]): string[] {
    const open = declared.map((column, index) => column.shown && !column.width && !listed[index])
    if (!open.includes(true)) {
      return []
    }
    const widths = declared.map((column) => lengthOf(column))
    for (const row of this.slotted.slice(0, SAMPLE)) {
      for (const [at, width] of widths.entries()) {
        widths[at] = Math.max(width, lengthOf(row.children[at]))
      }
    }
    const long = widths.filter((width, at) => open[at] && width > SHORT)
    if (long.length === 0) {
      return []
    }
    /* Measured against the narrowest long column, so the numbers stay small
       and readable in the inspector: a column with twice the text of its
       neighbor asks for twice the room. */
    const narrowest = Math.min(...long)
    return widths.map((width, at) => {
      if (!open[at]) {
        return ''
      }
      return width > SHORT
        ? `minmax(${FLOOR}, ${Number((width / narrowest).toFixed(2))}fr)`
        : 'max-content'
    })
  }

  /* Columns arrive from the light DOM, which changes no property here, so
     nothing would schedule the render that reads them. */
  /** Asks for the render a hydration put off, which reads the rows. */
  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  private readonly handleSlotChange = (): void => {
    this.requestUpdate()
  }

  /**
   * Watches the light DOM for rows and columns arriving, leaving and moving.
   *
   * **A manually assigned slot does not announce them**, the same gap `Chat`
   * and `Carousel` watch for. Under `slotAssignment: 'manual'` only `assign`
   * changes an assignment, so a row appended after the first render reached no
   * slot and drew nowhere, and a column moved to another place lost its
   * assignment on the way out and never got it back: measured in Chromium, both
   * `assignedSlot` null a render later. A table whose definition loaded before
   * its markup was parsed drew no columns at all, having rendered before any
   * arrived.
   *
   * **The cells' text too, all the way down.** The columns that set no width
   * are sized from what their cells say, so a cell whose text changes can
   * change the track it sits in.
   */
  private watcher: MutationObserver | undefined = undefined

  /** Watches the table's size, for `markScroller`. */
  private sizes: ResizeObserver | undefined

  /**
   * Makes a table that scrolls a tab stop, and takes the stop away from one
   * that fits.
   *
   * **A reader on a keyboard scrolls the columns from the table itself.**
   * Chromium and Firefox make a box that scrolls focusable on their own, and
   * Safari does not, so there the arrow keys could not reach the columns past
   * the edge. The stop is on the element with the `table` role, which has the
   * name, and the arrows scroll the host around it. A `grid` table has a stop
   * of its own, and so has a table the page gave a `tabindex`.
   */
  private readonly markScroller = (): void => {
    const table = this.partNamed('table')
    if (!table) {
      return
    }
    const scrolls = (value: string): boolean => value === 'auto' || value === 'scroll'
    const overflows = [this, table].some((box) => {
      const style = getComputedStyle(box)
      return (
        (scrolls(style.overflowX) && box.scrollWidth > box.clientWidth + 1) ||
        (scrolls(style.overflowY) && box.scrollHeight > box.clientHeight + 1)
      )
    })
    if (overflows && !this.grid && !this.hasAttribute('tabindex')) {
      table.tabIndex = 0
    } else {
      table.removeAttribute('tabindex')
    }
  }

  /**
   * Says whether the table itself has focus, so the ring is drawn on the host:
   * the columns run past the box of the table, and a ring on it crossed them
   * once they were scrolled. Read again on a key, since a table focused by a
   * click matches `:focus-visible` from the first key, with no event for it.
   */
  private readonly markFocus = (event: Event): void => {
    const table = this.partNamed('table')
    this.toggleState(
      'scroll-focused',
      event.type !== 'focusout' &&
        this.shadowRoot?.activeElement === table &&
        table?.matches(':focus-visible') === true,
    )
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.watcher = new MutationObserver(() => this.requestUpdate())
    this.watcher.observe(this, { characterData: true, childList: true, subtree: true })
    /* Moved in the page, a `load-more` table watches its end again. */
    if (this.hasUpdated) {
      this.watchEnd()
    }
    this.addEventListener('focusin', this.markFocus)
    this.addEventListener('focusout', this.markFocus)
    this.addEventListener('keydown', this.markFocus)
    this.addEventListener('keyup', this.markFocus)
    this.addEventListener('click', this.handleHeadClick)
    this.addEventListener('click', this.handleRowClick)
    this.addEventListener('helix-before-check', this.handleToggle)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.sizes?.disconnect()
    this.sizes = undefined
    this.endWatcher?.disconnect()
    this.endWatcher = undefined
    this.watchedEnd = undefined
    this.watcher?.disconnect()
    this.watcher = undefined
    this.removeEventListener('focusin', this.markFocus)
    this.removeEventListener('focusout', this.markFocus)
    this.removeEventListener('keydown', this.markFocus)
    this.removeEventListener('keyup', this.markFocus)
    /* WebKit sends no `focusout` from a table taken out of the page. */
    this.toggleState('scroll-focused', false)
    this.removeEventListener('click', this.handleHeadClick)
    this.removeEventListener('click', this.handleRowClick)
    this.removeEventListener('helix-before-check', this.handleToggle)
  }

  /**
   * Nothing is assigned by name, so the columns can be put in a row.
   *
   * The table pattern is `table > row > columnheader`, and a header cell
   * landing directly under `role="table"` with no owning row is invalid: it is
   * a cell belonging to nothing. The columns are ordinary children the consumer
   * writes with no `slot`, so the only way to put a wrapper around them without
   * changing what a consumer writes is to assign them here.
   *
   * Manual rather than a `slot` attribute this element would set on the
   * consumer's own markup, which is the change a React consumer's hydration
   * reports and does not patch up. Assignment writes nothing at all.
   *
   * Safe against the server because Helix ships no declarative shadow DOM:
   * the shadow root exists only after upgrade, and the assignment below runs in
   * that same update. There is no window in which the shadow is present and the
   * assignment has not happened.
   */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixElement.shadowRootOptions,
    slotAssignment: 'manual',
  }

  /**
   * The rows: every child that is not a column, a heading, or the content of
   * the `empty` or `loading` slot, which is what the body slot is assigned.
   */
  protected override get slotted(): Element[] {
    const columns = new Set<Element>(this.tableColumns)
    return [...(this.children ?? [])].filter(
      (child) => !columns.has(child) && !NAMED.has(child.getAttribute('slot') ?? ''),
    )
  }

  private assign(): void {
    /* Hydrating a server's root, which routes by name: the columns say where
       they go and the rows need nothing, the unnamed slot being theirs. */
    if (this.assignsByName) {
      for (const column of this.tableColumns) {
        this.route(column, 'columns')
      }
      return
    }
    /* The rows in the order they are drawn, which is the order the default
       slot is given them in. */
    const columns = new Set<Element>(this.tableColumns)
    const headings = new Set<Element>(this.headings)
    const status = [...(this.children ?? [])].filter((child) =>
      STATUS.has(child.getAttribute('slot') ?? ''),
    )
    const arranged = this.arrangedRows
    this.arrangedCount = arranged.length
    const rows = this.windowed ? this.windowOf(arranged) : arranged
    this.drawnRows = this.windowed ? rows : []
    assignSlots(
      this.renderRoot as ParentNode | undefined,
      [...columns, ...headings, ...status, ...rows],
      (child) =>
        columns.has(child)
          ? 'columns'
          : headings.has(child)
            ? 'heading'
            : status.includes(child)
              ? (child.getAttribute('slot') ?? '')
              : '',
    )
  }

  /**
   * The rules handing each column's `text-align` to the cells under it. One sheet for
   * every row this table holds, rewritten in place, so a column changing its
   * edge reaches every row in one write.
   */
  private alignment: CSSStyleSheet | undefined = undefined

  /** What `alignment` was last written with, so a render that changed no edge writes nothing. */
  private aligned = ''

  /**
   * Tells every row which edge each of its cells lines up against.
   *
   * **A rule in each row's shadow root, keyed on position and written by this
   * table.** The cells are the consumer's markup, so nothing may be written onto
   * them, and each of the other ways fails somewhere a table goes:
   *
   * - This element's own sheet cannot reach them. `::slotted()` matches what is
   *   assigned here, which is the rows, and never a row's children.
   * - A property per column published here, `--table-align-2: end`, still needs
   *   a rule that knows which column a cell is in, and a fixed ladder of
   *   `:nth-child` rules in a static sheet is a ceiling on the column count.
   * - A custom state set on each cell by script is right only until a cell
   *   moves, and a cell moving inside a row changes no child list this element
   *   watches.
   *
   * `:nth-child` is matched by the browser against wherever a cell is now, so a
   * cell that moves takes its new column's edge with no script at all; a column
   * that moves rewrites the rules on the render the watcher asks for; and a
   * column hidden along with its cells keeps its place in both counts, since
   * `:nth-child` counts a hidden sibling the way `tableColumns` counts a hidden
   * column. The row is where they go because only the shadow root holding a
   * slot can style what is assigned to it.
   *
   * **A custom property and nothing else**, which is how this tier publishes a
   * fact: the edge is the author's declaration, and what lining up means, a
   * `justify-content` or a `text-align`, belongs to whoever draws the cell.
   * `initial` on every cell first, so a table nested in an aligned cell does not
   * take the outer column's edge for columns of its own that set none.
   */
  private alignCells(): void {
    if (typeof CSSStyleSheet === 'undefined' || !('replaceSync' in CSSStyleSheet.prototype)) {
      return
    }
    /* The attribute is a string anybody can write and this is a stylesheet, so
       only the three edges reach it. `edgeOf` is that guard, shared with
       `DataTable`, which puts the same attribute into the cells it
       draws. */
    const rules = this.tableColumns.flatMap((column, index) => {
      const edge = edgeOf(column.textAlign)
      return edge ? [`::slotted(:nth-child(${index + 1})) { --table-cell-align: ${edge}; }`] : []
    })
    const text = ['::slotted(*) { --table-cell-align: initial; }', ...rules].join('\n')
    this.alignment ??= new CSSStyleSheet()
    if (text !== this.aligned) {
      this.alignment.replaceSync(text)
      this.aligned = text
    }
    for (const row of this.slotted) {
      if ('isTableRow' in row) {
        ;(row as HelixHeadlessTableRow).alignCells(this.alignment)
      }
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.announced = this.news()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.toggleState('error', this.errorText !== '')
    this.toggleState('empty', !this.loading && !this.hasRows)
    this.toggleState('loading', this.loading)
    this.assign()
    this.alignCells()
    this.markSorted()
    this.markSelected()
    this.nameByHeading()
    /* A table with no name is read as "Table", which says nothing of what it
       holds. Development builds only. */
    auditName(
      this,
      () => null,
      'table',
      () => this.label !== '' || this.headings.length > 0,
    )
    if (this.childrenKnown) {
      this.gridKeys.mark()
      this.gridKeys.place()
    }
    /* The rows just given to the slot are measured in the pass that draws
       them, and a window they move asks for the next. */
    if (this.windowed) {
      this.virtualize.measure()
      this.virtualize.settle()
    }
    /* **An error taken down never asks by itself.** The page that took it down
       is often fetching already, and asking then sent a second request, or one
       after another without end where the server kept failing. */
    if (changed.get('errorText') && !this.errorText) {
      this.retries = true
      this.virtualize.askAgain()
      if (!this.windowed && !this.endInView) {
        this.leaveEnd()
      }
    }
    this.watchEnd()
    /* Observed afresh, which asks for one reading after this layout: wider
       columns can overflow a table whose own box stays the same size. Each
       heading too, which widens with a cell whose picture loads later. */
    const table = this.partNamed('table')
    if (table && typeof ResizeObserver !== 'undefined') {
      this.sizes ??= new ResizeObserver(this.markScroller)
      this.sizes.disconnect()
      this.sizes.observe(table)
      for (const column of this.tableColumns) {
        const heading = column.shadowRoot?.querySelector('[part~="column"]')
        if (heading) {
          this.sizes.observe(heading)
        }
      }
    }
  }

  /** Watches the end of a `load-more` table coming near the box that scrolls it. */
  private endWatcher: IntersectionObserver | undefined

  /** The end being watched, so a new one is watched again. */
  private watchedEnd: Element | undefined

  /** The number of rows `helix-load-more` was last sent for. */
  private askedAt: number | undefined

  /** Whether the same number of rows asks again once the reader has left the end. */
  private retries = false

  /**
   * Starts or stops watching the end of the table, against the box that
   * scrolls it, or the page, with a screen of room below it, so the next rows
   * are asked for before a reader reaches the last. List does the same.
   */
  private watchEnd(): void {
    /* A `windowed` table scrolls its own box, which the controller reads. */
    if (this.windowed) {
      this.nearEnd()
    }
    const end = this.loadMore && !this.windowed ? this.renderRoot.querySelector('[data-end]') : null
    if (end === this.watchedEnd) {
      if (this.endInView) {
        this.askForMore()
      }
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
        } else {
          this.leaveEnd()
        }
      },
      { root: scrollingAncestor(this, { axis: 'y' }), rootMargin: '0px 0px 100% 0px' },
    )
    this.endWatcher.observe(end)
  }

  /** Asks for more once a reader of a `windowed` table is within a screen of its end. */
  private readonly nearEnd = (): void => {
    /* Not while loading, when an answer would be spent on a request that is
       not sent, and the table never asked at that length again. */
    if (
      this.windowed &&
      this.loadMore &&
      !this.loading &&
      this.virtualize.endInSight(this.slotted.length)
    ) {
      this.askedAt = this.slotted.length
      this.dispatchEvent(new HelixLoadMoreEvent())
    }
  }

  /** Whether the end of the table was in reach when last measured. */
  private endInView = false

  /**
   * Lets the same number of rows ask again once the reader has left the end,
   * after an error was taken down. Not while loading, whose placeholder rows
   * can push the end out of reach on their own.
   */
  private leaveEnd(): void {
    if (this.retries && !this.loading && !this.errorText) {
      this.askedAt = undefined
      this.retries = false
    }
  }

  /** Sends `helix-load-more`, once for each number of rows, and never while loading. */
  private askForMore(): void {
    const count = this.slotted.length
    if (!this.loadMore || this.loading || this.askedAt === count) {
      return
    }
    this.askedAt = count
    this.dispatchEvent(new HelixLoadMoreEvent())
  }

  /** The heading over the row grips, named by `row-grips-label`. */
  private renderGripHead(): TemplateResult | typeof nothing {
    if (!this.reorderable) {
      return nothing
    }
    return html`<span
      part="grip-head"
      role="columnheader"
      aria-label=${this.rowGripsLabel}
      tabindex=${this.grid ? (this.gridKeys.isStop({ column: 0, row: -1 }) ? '0' : '-1') : nothing}
    ></span>`
  }

  /** The heading over the disclosure buttons, in a table whose rows nest. */
  private renderExpandHead(): TemplateResult | typeof nothing {
    if (!this.nests) {
      return nothing
    }
    return html`<span
      part="expand-head"
      role="columnheader"
      aria-label=${this.expandColumnLabel}
      tabindex=${this.grid ? (this.gridKeys.isStop({ column: this.lead.indexOf('expand'), row: -1 }) ? '0' : '-1') : nothing}
    ></span>`
  }

  /** The heading of the checkbox column, which selects every row. */
  private renderSelectAll(): TemplateResult | typeof nothing {
    if (!this.selectable) {
      return nothing
    }
    /* One row at a time has nothing to select every row of, so the heading
       holds no checkbox and is named for the column. */
    if (this.single) {
      return html`<span part="select-all" role="columnheader" aria-label=${this.selectColumnLabel}
        tabindex=${this.grid ? (this.gridKeys.isStop({ column: this.lead.indexOf('select'), row: -1 }) ? '0' : '-1') : nothing}
      ></span>`
    }
    /* None while the rows are not known, as on a server, so a render hydrating
       what one sent draws the box the server drew. Read from the rows there,
       the box's mixed state was primed as committed and never drawn. */
    const every = this.childrenKnown ? this.enabledKeys : []
    const { checked, indeterminate } = everyState(this.chosen, every)
    const checkbox = this.tag('checkbox')
    const grid = this.grid
    const column = this.lead.indexOf('select')
    return html`<span part="select-all" role="columnheader"
      tabindex=${grid ? (this.gridKeys.isStop({ column, row: -1 }) ? '0' : '-1') : nothing}
      ><${checkbox}
        part="checkbox"
        tabindex=${grid ? '-1' : nothing}
        exportparts="box: checkbox-box, control: checkbox-control, feedback: checkbox-feedback,
          field: checkbox-field, hint: checkbox-hint, label: checkbox-label, mark: checkbox-mark,
          mark-checked: checkbox-mark-checked, mark-dash: checkbox-mark-dash,
          mark-indeterminate: checkbox-mark-indeterminate"
        aria-label=${this.selectAllLabel}
        .checked=${checked}
        .indeterminate=${indeterminate}
      ></${checkbox}
    ></span>`
  }

  /**
   * The rows a loading table with no rows keeps room for, which the styled
   * tier reads as `--_table-loading-rows` on the `table` part: `loading-rows`
   * while loading with nothing to show, and none otherwise.
   */
  private get reservedRows(): number {
    return this.loading && !this.hasRows && this.errorText === ''
      ? Math.max(0, Math.floor(this.loadingRows) || 0)
      : 0
  }

  /**
   * **The rows a loading table keeps room for, drawn as rows**: as many as
   * `loading-rows` asks, a cell under each column, at the row pitch and in the
   * column widths the rows will take (round 22). Presentation only: the live
   * region says it is loading.
   */
  private renderSkeleton(
    rows: number,
    lead: number,
    columns: readonly HelixHeadlessTableColumn[],
  ): TemplateResult {
    /* A fixed sequence, so the bars vary down a column and across a row but a
       render draws the same table every time: the same rows, never random. */
    const widths = [72, 58, 84, 64, 78, 55, 68, 80]
    return html`${Array.from(
      { length: rows },
      (_, row) =>
        html`<div part="skeleton-row" aria-hidden="true">${Array.from(
          { length: lead },
          () => html`<span part="skeleton-cell" data-lead></span>`,
        )}${columns.map(
          (column, at) =>
            html`<span
              part="skeleton-cell"
              data-align=${column.textAlign ?? nothing}
              style=${`--_skeleton-width: ${widths[(row * 3 + at) % widths.length]}%`}
            ></span>`,
        )}</div>`,
    )}`
  }

  protected override render(): TemplateResult {
    const template = this.template
    const grid = this.grid
    /* Under `windowed`, the table says how many rows it has, and the room the
       rows not drawn would take stands before and after the ones that are. */
    const windowed = this.windowed && this.childrenKnown
    const count = windowed ? this.arrangedRows.length : 0
    const room = windowed ? this.virtualize.spacers(this.keptRow(this.arrangedRows)) : undefined
    /* The two ends a Tab leaves the grid by, each focused for a moment so the
       key goes on from there. Empty, so they take no room. */
    const start = grid ? html`<span part="grid-start" tabindex="-1"></span>` : nothing
    const end = grid ? html`<span part="grid-end" tabindex="-1"></span>` : nothing
    return html`<slot name="heading"></slot>${start}<div
      part="table"
      role=${grid ? (this.nests ? 'treegrid' : 'grid') : 'table'}
      aria-multiselectable=${grid && this.selectable ? (this.single ? 'false' : 'true') : nothing}
      aria-busy=${this.loading ? 'true' : nothing}
      aria-label=${this.label || this.fallbackLabel}
      aria-rowcount=${windowed ? count + 1 : nothing}
      style=${[
        template ? `--table-template: ${template}` : '',
        this.reservedRows > 0 ? `--_table-loading-rows: ${this.reservedRows}` : '',
      ]
        .filter(Boolean)
        .join('; ')}
      @scroll=${this.nearEnd}
    >
      <div part="head" role="row" aria-rowindex=${windowed ? 1 : nothing}>${this.renderGripHead()}${this.renderSelectAll()}${this.renderExpandHead()}<slot name="columns"></slot></div>
      ${room ? html`<div part="before" role="presentation" style="block-size: ${room.before}px"></div>` : nothing}
      <slot
        @slotchange=${(event: Event) => {
          this.countRows(event)
          this.handleSlotChange()
        }}
      ></slot>
      ${room ? html`<div part="after" role="presentation" style="block-size: ${room.after}px"></div>` : nothing}
      ${
        this.errorText === ''
          ? this.reservedRows > 0
            ? this.renderSkeleton(
                this.reservedRows,
                this.lead.length,
                this.tableColumns.filter((column) => column.shown),
              )
            : this.renderStatus(this.hasRows, grid ? 'gridcell' : 'cell')
          : html`<p part="error" role="row"><span role=${grid ? 'gridcell' : 'cell'}>${this.errorText}<slot name="error"></slot></span></p>`
      }
    </div>${end}${this.loadMore ? html`<span data-end aria-hidden="true"></span>` : nothing}${
      this.errorText === ''
        ? this.renderLive(this.hasRows)
        : html`<span part="live" role="status">${this.errorText}</span>`
    }${this.reorder.drawDragPreview()}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-table': HelixHeadlessTable
  }
}
