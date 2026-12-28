import {
  type Arranged,
  type Axis,
  anchorAt,
  arranged,
  assignSlot,
  auditChildren,
  auditColumns,
  auditServed,
  commaList,
  composing,
  controlsIn,
  countLabel,
  customElement,
  cycle,
  cycleAmong,
  type DataRow,
  deepActiveElement,
  deepContains,
  everyState,
  firstControl,
  flashChange,
  format,
  formatSorts,
  formatWords,
  gridMove,
  type HelixBeforeCheckEvent,
  HelixBeforeFilterEvent,
  HelixBeforeNavigateEvent,
  HelixBeforeReorderEvent,
  HelixBeforeSelectEvent,
  HelixBeforeSortEvent,
  HelixElement,
  HelixExpandEvent,
  HelixFilterEvent,
  HelixLoadMoreEvent,
  HelixNavigateEvent,
  HelixReorderEvent,
  HelixSelectEvent,
  HelixSortEvent,
  handedLocale,
  hostAria,
  inlineStep,
  inRowOrder,
  internalsOf,
  isHeldPress,
  LayoutMotionController,
  MIRROR_RULE,
  MixinCollection,
  markMatches,
  markRegion,
  numberConverter,
  onAndroid,
  pageRows,
  parseSorts,
  placeKey,
  ReorderController,
  type ReorderMove,
  rangeAdd,
  repeat,
  reportRuntime,
  requestChange,
  requestReorder,
  SCROLLER_RULE,
  SHUT_RULE,
  type Sort,
  scrollingAncestor,
  scrollRoom,
  selectsAll,
  Typeahead,
  takesFocus,
  toggleEvery,
  treeArrow,
  typesCharacter,
  untilRendered,
  VIRTUAL_RULE,
  VirtualizeController,
  valueAt,
  whenHydrated,
  window_,
  words,
  wordsLocale,
  writtenList,
} from '@fusion.dev/helix-core'
import { caretDown, caretRight, dotsSixVertical } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { live } from 'lit/directives/live.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
/* `static-html`'s `html`, because the pagination's tag is interpolated: a
   template naming a literal `helix-pagination` renders the styled element from
   the headless tier, and `lit`'s own `html` treats `${tag}` in tag position as
   text, which renders an element called `lit$…$` that lays out as nothing.
   Measured: the styled spec read `localName` as `lit$640177303$`. */
import { html } from 'lit/static-html.js'
import type { ColumnMenuDrawer, HelixHeadlessTableColumn } from '../../table/column/table-column.js'
import { edgeOf } from '../../table/edge.js'
import { droppedAt } from '../../table/fit.js'
import { tracksOf } from '../../table/tracks.js'
import '../../checkbox/index.js'
import '../../date-input/index.js'
import '../../divider/index.js'
import '../../input/index.js'
import '../../menu/index.js'
import '../../number-input/index.js'
import '../../option/index.js'
import { HelixHeadlessMenu } from '../../menu/root/menu-root.js'
import '../../pagination/index.js'
import '../../select/index.js'
import { HelixBeforeExpandEvent } from '../../table/events/index.js'
import { changedKeys, everyRow, rowsByKey, sameList } from '../changes.js'
import {
  checkEdit,
  type EditProblem,
  readEdit,
  rowFollower,
  sameValue,
  withValue,
} from '../edit.js'
import {
  type CellCommitDetail,
  HelixBeforeCellCommitEvent,
  HelixBeforeCellEditEvent,
  HelixBeforeColumnToggleEvent,
  HelixBeforeExportEvent,
  HelixBeforeFollowEvent,
  HelixBeforeViewChangeEvent,
  HelixCellCommitEvent,
  HelixCellEditEvent,
  HelixCellSelectEvent,
  HelixColumnToggleEvent,
  HelixExportEvent,
  HelixFollowEvent,
  HelixViewChangeEvent,
} from '../events/index.js'
import { EXPORT_TYPES, type ExportData, type ExportOptions, exportText } from '../export.js'
import {
  type Band,
  bandAt,
  bandsThrough,
  type DataTableGroup,
  type Grouped,
  groupRows,
} from '../group.js'
import { HeadingsController } from '../headings.js'
import { toggledOpen } from '../keys.js'
import { isDrawn, Summary } from '../summary.js'
import { type Grown, grow } from '../tree.js'
import {
  type ColumnType,
  type DataTableView,
  emptyView,
  type Facet,
  type FilterColumn,
  type FilterOperatorInfo,
  facetsOf,
  mergeView,
  operatorsFor,
  type PartialView,
  type PinEdge,
  passesAll,
  readPartialView,
  readView,
  sameView,
  textOf,
  type ViewFilter,
  viewJson,
} from '../view.js'

/** A promise that holds a cell's save, as `waitUntil` takes it. */
type CellCheck = Parameters<CellCommitDetail['waitUntil']>[0]

/** One edit not yet in `rows`. */
interface HeldEdit {
  /** Settles once a check under way is over, so a later edit of the same cell is written after it. */
  done?: Promise<unknown>
  state: 'saving' | 'unsaved'
  /** The edit of the same cell that this one was typed over, put back where this one is refused. */
  under?: HeldEdit | undefined
  value: unknown
}

const NONE: readonly number[] = []

/** How many of a list in order are below a number. */
const countBelow = (list: readonly number[], limit: number): number => {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((list[middle] as number) < limit) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

/** A corner of a range of cells, by what stays with the cell as rows come and go. */
interface CellPoint {
  column: HelixHeadlessTableColumn
  key: string
}

const samePoint = (one: CellPoint, other: CellPoint): boolean =>
  one.column === other.column && one.key === other.key

/** What a column holds, for its filters: its `type` where it has one, and text otherwise. */
const columnTypeOf = (column: HelixHeadlessTableColumn): ColumnType => column.type ?? 'text'

/**
 * @summary A table drawn from an array of rows, with sorting, filtering, and paging.
 *
 * @description
 * Declare the columns as `TableColumn` children and pass the rows as an array.
 * The schema stays readable in the HTML, and the rows can be windowed, which
 * ten thousand row elements cannot be.
 *
 * ```html
 * <helix-headless-data-table .rows=${rows} sort="name:asc" page-size="20">
 *   <helix-headless-table-column field="name" sortable>Name</helix-headless-table-column>
 *   <helix-headless-table-column field="size" text-align="end" sortable .cell=${bytes}>Size</helix-headless-table-column>
 * </helix-headless-data-table>
 * ```
 *
 * For a short table written out by hand, use `Table`, which takes rows as
 * markup.
 *
 * Sort and filter apply to the whole set, including the rows on other pages.
 *
 * **The served first page.** Write it in the table's sort and page size and
 * formatted as its columns draw them. The table shows your rows until `rows`
 * holds a row, then draws its own in their place and leaves yours in the page, unshown. A development build
 * warns when the two differ. In React, map the first page of the same array in
 * the same server component.
 *
 * `selectable` adds a column of checkboxes, keyed on `row-key`:
 *
 * - A row is selected by its key, so the selection survives a sort, a filter,
 *   and a page change.
 * - `selected` holds the chosen keys, comma separated, the same shape `Listbox`
 *   uses for a multiple choice. As with `sort`, writing it applies the
 *   selection, and `default-selected` holds what the markup declared.
 * - The checkbox in the heading selects every row in the result, across pages,
 *   and shows a dash while only some are chosen.
 * - Shift with a press on a checkbox selects every row between it and the row
 *   last chosen.
 * - `selection-behavior="replace"` makes a press or a move select the row
 *   alone, as a file list does. Control or Command with a press adds or takes
 *   out one row, and Shift with a press selects every row from the one last
 *   chosen.
 *
 * To act on a single row, such as opening it, put a link or a button in a cell.
 * `row-link` makes a press anywhere else on the row work that control.
 *
 * The base layer's `data-link`, `data-link-underline`, and `data-density`
 * reach a cell, as tokens and custom properties do. Name an element in a cell
 * with `part` to style it with `::part()`.
 *
 * `helix-before-follow` hands a press on a link in a cell to your router:
 *
 * ```js
 * table.addEventListener('helix-before-follow', (event) => {
 *   event.preventDefault()
 *   router.push(event.detail.href)
 * })
 * ```
 *
 * **Keyboard.** The grid is one tab stop, and the arrow keys move between its
 * cells, the headings included.
 *
 * | Key | What it does |
 * |---|---|
 * | Right, Left | Moves one cell along the row. Left moves on, on a right-to-left page. |
 * | Down, Up | Moves one row, the heading row and the `load-more` row included. |
 * | Home, End | Moves to the first or the last cell of the row. |
 * | Control with Home or End | Moves to the first or the last cell of the grid. |
 * | Page Down, Page Up | Moves by the rows that fit in view. |
 * | Enter, F2 | Moves into the cell's controls. Escape moves back to the cell, and Tab moves between the controls of one cell. |
 * | Enter, F2, or a character on an editable cell, or a double click, or a click, or a double click with `edit-on="double-click"` | Opens the cell for an edit. A character starts the field with what you typed. |
 * | Enter in an open cell | Saves and moves down a row. |
 * | Tab, Shift with Tab in an open cell | Saves and moves to the next or the previous cell. |
 * | Escape in an open cell | Puts the old value back and closes the cell. |
 * * | Space, Enter on an editable boolean cell | Toggles its checkbox in place. |
 * | Enter, Space on a sortable heading | Sorts by the column. |
 * | Shift with Enter or Space on a sortable heading | With `multiple-sort`, adds the column to the sort, turns it, and then takes it out. |
 * | Enter, Space on the `load-more` row | Sends `helix-load-more`. |
 * | Space on a row | Selects the row, in a `selectable` table. Under `selection-behavior="replace"`, selects it alone, and Control or Command with Space adds or takes out the row. |
 * | Down, Up, Page Down, Page Up under `selection-behavior="replace"` | Selects the row it moves to alone. Control or Command with the key moves without selecting. |
 * | Shift with Down or Up | Selects the rows it moves across, in a `selectable` table. |
 * | Shift with Space | Selects every row from the one last chosen, in a `selectable` table. |
 * | Shift with an arrow key, Home, End, Page Up or Page Down | With `selectable-cells`, selects the cells from the one it began on. |
 * | Control or Command with A | Selects every row in a `selectable` table, and every cell on the page with `selectable-cells`. |
 * | Escape | Clears the selected range of cells. |
 * | Control or Command with C | Copies the selected range of cells as TSV, or the selected rows as TSV under their headings, or the value in the cell with focus, a total included, where no row is selected. |
 * | Right on a row header in a tree grid | Opens a closed row, and moves one cell along an open one. |
 * | Left on a row header in a tree grid | Closes an open row, and moves to the parent of a closed one. |
 * | A letter or a word | Moves to the next row whose row header starts with what you typed. |
 *
 * `selected` and `expanded` hold their keys in the order of the rows, as do
 * `helix-before-select`, `helix-select` and `helix-expand`.
 *
 * Each row is named by its row header, the column marked `row-header`, or the
 * first column with a `field` where none is. A screen reader says it as a reader
 * moves between rows.
 *
 * **Rows that hold rows.** `child-field` names the field that holds a row's
 * child rows, and the grid becomes a tree grid. The row header column draws a
 * mark that a press opens and closes a row by, and `expanded` holds the keys of the open
 * rows, which `row-key` names. Right on a closed row's header opens it, Left on
 * an open one closes it, and Left on a child moves to its parent. A sort orders
 * the rows under each parent, and a search shows the rows that lead to each
 * match, open.
 *
 * **Rows with more to show.** `rowDetail` is given a row and returns what it
 * opens to: text, a form, a chart, or a table of its own. Each row that has a
 * detail leads with a button, and the detail opens under it, across every
 * column:
 *
 * ```js
 * table.rowDetail = (order) => order.note
 * ```
 *
 * Enter or Space on the button's cell opens it, and the arrow keys move through
 * an open detail as a row of its own. Enter on the detail goes to its first
 * control, and Escape comes back. Details are not exported, sorted, or
 * searched.
 *
 * **Grouped rows.** `group-by` names the field the rows are grouped by, and
 * `groupKey` works a group out from each row. Every group is led by a band, a
 * row across every column with the group's name and how many rows it holds,
 * and all the groups share one row of headings and one set of column tracks.
 * `groups` names the groups and puts them in order:
 *
 * ```js
 * table.groups = [
 *   { key: 'doing', label: 'In progress' },
 *   { key: 'todo', label: 'To do' },
 * ]
 * ```
 *
 * - A sort orders the rows within each group, and the groups keep their order.
 * - A search or a filter that leaves a group no rows hides its band.
 * - Each group is a `rowgroup` named by its band. The arrow keys move from the
 *   last row of one group to the first row of the next, past the band.
 * - The grips of `reorderable-rows` do nothing while the rows are grouped, as
 *   while a sort is set.
 * - A band counts its group's rows on every page, and a group that runs onto
 *   the next page has its band drawn again at the top of that page.
 * - A `windowed` table draws every row of its page while grouped.
 * - A tree grid is not grouped.
 *
 * **A summary row.** `summary` on a column adds it up: `sum`, `average`, `min`,
 * `max`, `count`, or a function of your own. The table draws the answer under
 * the column in a row after the last one, named by `summary-label`, and in the
 * band of each group while the rows are grouped.
 *
 * - It counts every row that passes the search and the filters, on every page,
 *   and an edit not yet saved as its cell shows it. The selection does not
 *   change it, and a sort does not move it.
 * - The row's name, or the group's, runs up to the first column with a summary.
 *   Where that is the first column, its answer follows the name.
 * - A column that is hidden, or dropped by `min-table-width`, takes its answer
 *   with it.
 * - The row stays at the bottom of a `windowed` table while the rows scroll, and
 *   the arrow keys reach it after the last row.
 * - In `mode="server"`, and while `load-more` is set, the table holds a part of
 *   the rows, so it adds nothing up. A function still draws, given the rows
 *   there are, and can return your server's answer for its `group`.
 * - A tree grid draws no summary row, since a parent often holds the sum of its
 *   children. An export and a copy hold the rows alone.
 *
 * `load-more` adds a row after the last one with a button that sends
 * `helix-load-more`. A `windowed` table also sends it by itself once a reader
 * scrolls within one screen of the end, once for each number of rows. Add the
 * next rows to `rows`, and set `loading` while they are on their way.
 *
 * When a fetch fails, set `error-text`, such as "The files did not load", and
 * put a button that tries again in the `error` slot. The line shows the words
 * and then the button, after the rows in place of the empty and loading lines,
 * the live region says it, and the table takes the `error` state. Clear it
 * once you try again.
 *
 * The controls inside the cells leave the tab order, so Tab moves past the
 * whole grid. A windowed table keeps the row holding focus drawn while the
 * rest scroll away.
 *
 * People can resize and reorder the columns. `resizable` on a column puts a
 * separator on its edge. `reorderable` on the table puts a grip on each heading
 * that has a `field`, moved by dragging or with the arrow keys. The new order
 * is written to `order` as a list of fields. Your markup is not rewritten: the
 * table assigns the headings to its header in that order.
 *
 * **`menu` on a column adds a menu to its heading.** A small button after the
 * sort chevrons opens it, and a press anywhere else on the heading still sorts.
 * The rows depend on the column:
 *
 * - Sort ascending and Sort descending, where the column is `sortable`.
 * - Move left and Move right, where the table is `reorderable`.
 * - Hide column, which is disabled on the last column showing.
 * - Show hidden columns, once the menu has hidden a column.
 *
 * Sorting and moving ask first with `helix-before-sort` and
 * `helix-before-reorder`, as a press on the heading or a drag of the grip does.
 * Hiding asks with `helix-before-column-toggle`, then sets `hidden` on the column
 * and fires `helix-column-toggle`. Your own column picker can call `hideColumn`
 * and `showColumn`. Show hidden columns restores only the columns that went
 * through them, so a column you hid with `hidden` stays hidden.
 *
 * In the grid, Alt+Down on a heading opens its menu, and F2 and Tab reach the
 * button.
 *
 * **`min-table-width` on a column drops it from a narrow table.** While the
 * table is narrower than that length, it leaves out the column's heading,
 * track and cells, and brings them back when it widens. The other columns
 * keep their widths and edges, `aria-colcount` counts the columns that show,
 * and the column keeps its place in `order` and in the sort. One column
 * always shows. `csv()` still writes every column that is not `hidden`, since
 * a file has no width.
 *
 * **`reorderable-rows` lets people move rows.** A column of grips leads each
 * row, named by `move-row-label`. Drag a grip to move its row, and the table
 * scrolls near an edge. Or press Space or Enter on a grip, or click it, to pick
 * up its row, move it with Down and Up, Home and End, and press Space or Enter
 * again to drop it. A click on another row drops it there, and Escape puts it
 * back. The table says each step in its `live` region. A drop sends
 * `helix-before-reorder`, which you can refuse, and then `helix-reorder` with
 * `kind` set to `row`, whose `keys` hold every key of `rows` in the new order.
 * **You move the rows**: set `rows` to the new order, and the table draws it.
 * Set `row-key`, so a row is known by its key once it has moved. The grips do
 * nothing while a `sort` is set, since the sort decides the order, and a tree
 * grid draws none.
 *
 * **Rows slide to their places.** When the table sorts, or `rows` changes,
 * each row it keeps moves from where it was drawn to where it is now, its
 * cells together, and a row it adds fades in. Set `row-key` so a row is known
 * across the change. The table times it from `--data-table-move-duration` and
 * `--data-table-move-easing`, which the styled tier sets from the duration and
 * easing tokens. Here neither is set, so nothing moves until you set them.
 * Under reduced motion nothing moves, whatever they say. A `windowed` table
 * draws only the rows in view, so a sort that brings in other rows fades them
 * in where they land.
 *
 * **`flash-changes` lights up what changed.** Set it with `row-key`, and a row
 * whose values differ when you set `rows` again, or a row that arrives in it,
 * takes a quiet wash that holds and fades, which core's `flashChange` draws
 * over each of its cells. A row with the same values does not, even as a new
 * object, and neither does a value a reader saves in a cell. A `rows` that
 * shares no key with the one before is new data, and nothing lights up. The
 * wash is `--data-table-flash-color`. Only the rows drawn light up, so a change
 * on another page or outside the window is not shown later.
 *
 * **Editable cells.** `editable` on a column lets a reader edit its cells,
 * and `rowEditable` decides row by row. The column's `type` picks the field:
 * text, a number, a date, or a select of an enum's values, and a boolean
 * toggles in place. A column's `editor` draws a field of your own. The value
 * is checked against `required`, `min`, `max`, `pattern` and `validate`, and a
 * refused value keeps the cell open with the message. `helix-before-cell-edit`
 * asks before a cell opens, `helix-before-cell-commit` before a value is saved,
 * and its `waitUntil` holds the save for a check on your server while the cell
 * shows that it is saving. Then the table writes a copy of the row into `rows`
 * and fires `helix-cell-commit`. `batch-edits` holds the saved cells as
 * unsaved changes, marked in their corners, until a bar under the grid saves
 * or discards them. Editing is not offered in a tree grid. Set `row-key`, so
 * an open cell and the unsaved changes stay with their row when you set `rows`
 * again. A row without one is found again only while its data is the same, and
 * a change whose row is not found is never written.
 *
 * **Export.** `exportRows` writes the rows as CSV, TSV or JSON, with a choice
 * of the selected, filtered or all rows, the visible or all columns, and the
 * values as shown or raw. `download` saves them as a file, and asks first with
 * `helix-before-export`, which a server can take. `TableExport` is a panel
 * that asks a reader each choice. XLSX is its own entry, so set `xlsx` to the
 * `toXlsx` it exports to offer it.
 *
 * `csv()` returns the result as text: every row that passes the filter, in the
 * order and the columns on screen. Saving the file is up to you.
 *
 * Size a column with its own `width`, or every column at once with `columns`,
 * a track list dealt out one track to a column in the order they are written,
 * as `Table` deals it. A column's `width` wins in its place. **A table that
 * serves its first page takes its widths from `columns`**: a server and a
 * stylesheet can read the table's own attributes and not its columns', so the
 * served rows are laid out at the widths the table draws.
 *
 * A page that writes columns imports both entries:
 *
 * ```js
 * import '@fusion.dev/helix/data-table'
 * import '@fusion.dev/helix/table'
 * ```
 *
 * In development, a data table holding a column nobody registered says so once
 * the page has loaded, with the line to add.
 *
 * @since 0.1.0
 * @status stable
 * @category data
 * @aliases Grid, Result table, Data grid
 * @use Rows you pass as an array, sorted, filtered, and paged across the whole set.
 * @instead table - A short table you write out by hand, one row of markup at a time.
 * @instead list - Rows with one label each, and no columns to read across.
 * @instead grid - A layout that places elements in rows and columns.
 * @anatomy head
 * @anatomy row
 * @anatomy cell
 * @anatomy pagination?
 * @practice Import Table beside Data Table. - A column is the Table family's `TableColumn`, which Data Table does not register.
 * @practice {serving-the-first-page} Write the first page as `TableRow` and `TableCell` elements under the columns. - A server does not pass the columns to the table, so on its own it serves the headings and no values.
 * @practice Style what a cell draws with `cellStyles`. - A cell renders in the table's shadow root, where tokens reach it and a class from your stylesheet does not.
 * @documentation https://fusion.dev/design/components/data-table
 *
 * @slot - The columns, as `TableColumn` elements, and the first page served as `TableRow` elements, which show until `rows` holds a row.
 * @slot empty - Content shown when there are no rows to show and none are loading, such as a picture and a link. Falls back to `empty-text`, which the live region still says.
 * @slot error - Content shown after `error-text` while it is set, such as a button that tries again.
 * @slot footer - Content below the grid. It replaces the built-in pagination.
 * @slot loading - Content shown while the rows load, such as a spinner. Falls back to `loading-text`, which the live region still says.
 * @slot selection - Content that takes the toolbar's place while rows are selected, such as a `SelectionBar` with what you can do to them.
 * @slot toolbar - Content above the grid, such as a search field or actions.
 *
 * @event {HelixBeforeCellCommitEvent} helix-before-cell-commit - A cell's new value is about to be saved. Cancelable: cancel it to keep the old value, or pass a check to `detail.waitUntil`.
 * @event {HelixBeforeCellEditEvent} helix-before-cell-edit - A cell is about to open for an edit. Cancelable: cancel it to keep the cell closed.
 * @event {HelixBeforeColumnToggleEvent} helix-before-column-toggle - A column is about to be hidden or shown, with its `field` and `hidden`. Cancelable: cancel it to keep the column as it is.
 * @event {HelixBeforeExpandEvent} helix-before-expand - A row is about to open or close. The event carries every key that would be open, separated by commas. Cancelable: cancel it to keep the row as it is.
 * @event {HelixBeforeExportEvent} helix-before-export - A file of the rows is about to be made, from Export or `download`, with the choices, the file's name, and the view. Cancelable: cancel it to make the file on your server.
 * @event {HelixBeforeFilterEvent} helix-before-filter - The search query is about to change. Cancelable: cancel it to keep the current query.
 * @event {HelixBeforeFollowEvent} helix-before-follow - A press on a link in a cell is about to load its page, in this tab and on this site. Cancelable: cancel it to keep the page, and hand `detail.href` to your router.
 * @event {HelixBeforeNavigateEvent} helix-before-navigate - Another page was requested. Cancelable: cancel it to stay on the current page.
 * @event {HelixBeforeReorderEvent} helix-before-reorder - A row or a column is about to move. For a row, with `reorderable-rows`, the event carries every row's key in the new order; for a column, `kind` is `column` and `value` holds every field in the new order. Cancelable: cancel it to keep the row or the column where it is.
 * @event {HelixBeforeSelectEvent} helix-before-select - The selection is about to change. The event carries every selected key, separated by commas. Cancelable: cancel it to keep the current selection.
 * @event {HelixBeforeSortEvent} helix-before-sort - A different sort order was requested. Cancelable: cancel it to keep the current order.
 * @event {HelixBeforeViewChangeEvent} helix-before-view-change - The view is about to change, with the whole view it would leave in `detail.view` and as JSON in `detail.value`. Sent before the event for the part that changes. Cancelable: cancel it to keep the view, and set `view`, `rows` and `total` from your server.
 * @event {HelixCellCommitEvent} helix-cell-commit - Fired after a cell's new value is saved into a copy of its row in `rows`.
 * @event {HelixCellEditEvent} helix-cell-edit - Fired after a cell opens for an edit.
 * @event {HelixCellSelectEvent} helix-cell-select - Fired after the selected range of cells changes, with the `fields` and the row `keys` it covers. Both are empty where the range is cleared.
 * @event {HelixColumnToggleEvent} helix-column-toggle - Fired after a column is hidden or shown, with its `field` and `hidden`.
 * @event {HelixExpandEvent} helix-expand - Fired after a row opens or closes, with every open row's key, separated by commas, which `expanded` also holds.
 * @event {HelixExportEvent} helix-export - Fired as the browser saves a file of the rows, with the same detail.
 * @event {HelixFilterEvent} helix-filter - Fired after the search query changes, with the new query.
 * @event {HelixFollowEvent} helix-follow - Fired as the browser loads the page a link in a cell names, with its path.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired when a reader asks for more rows, by the `load-more` row's button or by scrolling a `windowed` table near its end.
 * @event {HelixNavigateEvent} helix-navigate - Fired after the page changes, with the new page in `detail.page` and as a string in `detail.value`.
 * @event {HelixReorderEvent} helix-reorder - Fired after the columns move, with `kind` set to `column` and every field in the new order. For a row, with `kind` set to `row`, it follows `helix-before-reorder`, and you set `rows` to the order in `keys`.
 * @event {HelixSelectEvent} helix-select - Fired after the selection changes, with every selected key, separated by commas.
 * @event {HelixSortEvent} helix-sort - Fired after the sort order changes, with the new order.
 * @event {HelixViewChangeEvent} helix-view-change - Fired after the view changes, with the whole view in `detail.view` and as JSON in `detail.value`.
 *
 * @csspart after - The space that stands in for the rows below the window. Only while `windowed`.
 * @csspart band - The row that leads a group, with `group-by` or `groupKey`. Give it `display: contents` where the cells lay out on one grid, as the styled tier does.
 * @csspart band-cell - The band's one cell, which spans every column and names the group's `rowgroup`.
 * @csspart band-count - How many rows the group holds, in the words of `group-count-label`.
 * @csspart band-name - The group's name: its `label` in `groups`, or its key.
 * @csspart band-summary - A column's summary of the group, in its band, with `summary` on a column.
 * @csspart before - The space that stands in for the rows above the window. Only while `windowed`.
 * @csspart cell - One cell.
 * @csspart cell-boolean - Added to `cell` in an editable boolean column, which holds a checkbox that toggles in place.
 * @csspart cell-editable - Added to `cell` in a column a reader can edit.
 * @csspart cell-editing - Added to `cell` while it is open for an edit.
 * @csspart cell-field - Added to `cell` in an editable column that draws its field at rest, as every one does that has no `cell` or `editor` of its own.
 * @csspart cell-header - Added to `cell` for a cell of the row header column.
 * @csspart cell-invalid - Added to `cell` while its value breaks a rule, beside `cell-message`.
 * @csspart cell-message - The message for a value a rule refuses, inside the open cell. The field names it as its description.
 * @csspart cell-pinned-end - Added to `cell` in a column the view pins to the end of the row.
 * @csspart cell-pinned-start - Added to `cell` in a column the view pins to the start of the row.
 * @csspart cell-ranged - Added to `cell` in the selected range, with `selectable-cells`.
 * @csspart cell-saving - Added to `cell` while a check the page passed to `waitUntil` is under way.
 * @csspart cell-saving-mark - Says a cell is saving, inside it. Read by a screen reader, and drawn as a mark in the styled tier.
 * @csspart cell-selected - Added to `cell` in a selected row.
 * @csspart cell-unsaved - Added to `cell` while its change is held unsaved, under `batch-edits`.
 * @csspart checkbox - A row's checkbox, or the checkbox in the heading that selects every row.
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
 * @csspart detail - The row an open row's detail is drawn in, with `rowDetail`. It generates no box.
 * @csspart detail-cell - The cell across every column that holds the detail.
 * @csspart detail-last - Added to `detail` under the last row.
 * @csspart drag-preview - A copy of the row a pointer drags by its grip, which follows the pointer in the top layer until the row is let go, with `reorderable-rows`. A column's grip moves the column itself. Hidden from assistive technology.
 * @csspart editor - The field an open cell edits in: an `Input`, a `NumberInput`, a `DateInput`, or a `Select`, as the column's `type` picks.
 * @csspart editor-backdrop - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select opens as a popover.
 * @csspart editor-feedback - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-grip - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select opens as a popover.
 * @csspart editor-hint - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-indicator - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-label - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox - Forwarded from the select an enum cell opens in: its list.
 * @csspart editor-listbox-empty - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-error - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-feedback - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-filter-icon - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-filter-mark - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-hint - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-items - Forwarded from the select an enum cell opens in: the options in its list.
 * @csspart editor-listbox-label - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-live - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-loading - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-listbox-search - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-search-field - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-voice - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-voice-level - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-voice-level-canvas - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-voice-listening - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-voice-status - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-listbox-voice-where - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no search or voice.
 * @csspart editor-live - Forwarded from the select an enum cell opens in. Not shown in the cell, whose select has no label, hint, search, or voice.
 * @csspart editor-surface - Forwarded from the select an enum cell opens in: the panel its list opens in.
 * @csspart editor-trigger - Forwarded from the select an enum cell opens in: the button that opens its list.
 * @csspart editor-value - Forwarded from the select an enum cell opens in: the value it shows.
 * @csspart edits - The bar under the grid that saves or discards the unsaved changes, under `batch-edits`.
 * @csspart edits-count - Says how many changes are unsaved.
 * @csspart edits-discard - The button that drops every unsaved change.
 * @csspart edits-save - The button that saves every unsaved change.
 * @csspart empty - Shown when there are no rows, because none arrived or the filter matches none. While rows are loading, the `loading` part is shown in its place.
 * @csspart error - Shown after the rows while `error-text` is set, in place of the empty and loading lines.
 * @csspart expand - The cell that leads a row with the button that opens its detail.
 * @csspart expand-button - The button that opens and closes a row's detail.
 * @csspart expand-head - The heading over those buttons.
 * @csspart expand-mark - The caret on the button. It points along the line while the row is closed and down while it is open.
 * @csspart footer - The region below the grid.
 * @csspart grip-head - The heading over the row grips, with `reorderable-rows`.
 * @csspart group - One group of rows, its band first, with `group-by` or `groupKey`. Give it `display: contents` where the cells lay out on one grid, as the styled tier does.
 * @csspart head - The row that holds the column headings. It is `display: contents`, so it takes no space.
 * @csspart live - A copy of the empty and loading messages, which screen readers announce when they change. Visually hidden in the styled tier.
 * @csspart loading - Shown while the rows are loading.
 * @csspart menu-back - Forwarded from the column's menu, on the column. Not shown in the table, whose menu has no submenu.
 * @csspart menu-back-mark - Forwarded from the column's menu, on the column. Not shown in the table, whose menu has no submenu.
 * @csspart menu-backdrop - Forwarded from the column's menu, on the column. Not shown in the table, whose menu opens as a popover.
 * @csspart menu-divider - The line between groups of rows in a column's menu, on the column.
 * @csspart menu-divider-content - Forwarded from the divider, on the column. Not shown in the table.
 * @csspart menu-divider-line - The line inside `menu-divider`, on the column.
 * @csspart menu-empty - Forwarded from the column's menu, on the column. Not shown in the table, whose menu always has a row.
 * @csspart menu-entry - One row of a column's menu, on the column.
 * @csspart menu-entry-end - The trailing column of a row in a column's menu, on the column.
 * @csspart menu-entry-item - The row inside `menu-entry`, on the column.
 * @csspart menu-entry-mark - The check mark on the sort row that is current, on the column.
 * @csspart menu-entry-shortcut - Forwarded from the row, on the column. Not shown in the table.
 * @csspart menu-entry-shortcut-kbd - Forwarded from the row, on the column. Not shown in the table.
 * @csspart menu-entry-shortcut-key - Forwarded from the row, on the column. Not shown in the table.
 * @csspart menu-entry-shortcut-separator - Forwarded from the row, on the column. Not shown in the table.
 * @csspart menu-entry-start - The leading column of a row in a column's menu, on the column.
 * @csspart menu-entry-surface - Forwarded from the row, on the column. Not shown in the table.
 * @csspart menu-grip - Forwarded from the column's menu, on the column. Not shown in the table, whose menu opens as a popover.
 * @csspart menu-header - Forwarded from the column's menu, on the column. Not shown in the table, whose menu has no submenu.
 * @csspart menu-highlight - Forwarded from the menu: the wash on the row with focus, which glides from row to row.
 * @csspart menu-live - Forwarded from the column's menu, on the column. Not shown in the table, whose menu has no loading or empty text.
 * @csspart menu-loading - Forwarded from the column's menu, on the column. Not shown in the table.
 * @csspart menu-search-field - Forwarded from the column's menu, on the column. Not shown in the table.
 * @csspart menu-surface - The panel a column's menu opens in, on the column: `helix-table-column::part(menu-surface)`.
 * @csspart menu-title - Forwarded from the column's menu, on the column. Not shown in the table, whose menu has no submenu.
 * @csspart more - The row after the last one that holds the button for more rows, while `load-more` is set.
 * @csspart more-button - The button that asks for more rows.
 * @csspart more-cell - The cell of the `more` row, which spans every column.
 * @csspart pagination - The built-in pagination, when it is shown.
 * @csspart pagination-first - The pagination's button that goes to the first page, shown with `ends`.
 * @csspart pagination-gap - The pagination's marker for pages that are not shown.
 * @csspart pagination-indicator - The pagination's mark that moves to the page you are on.
 * @csspart pagination-item - One item in the pagination's list, holding a page or a gap.
 * @csspart pagination-last - The pagination's button that goes to the last page, shown with `ends`.
 * @csspart pagination-list - The pagination's list of pages.
 * @csspart pagination-live - The region that announces a page change. It is clipped out of sight and still read by screen readers.
 * @csspart pagination-mark - The icon on the first, previous, next, and last buttons.
 * @csspart pagination-next - The pagination's button that goes forward one page.
 * @csspart pagination-page - The pagination's button for one page.
 * @csspart pagination-page-current - Added to `pagination-page` for the current page.
 * @csspart pagination-previous - The pagination's button that goes back one page.
 * @csspart pagination-status - The pagination's text that says which page is shown, in `compact`.
 * @csspart row - One row of data.
 * @csspart row-dragging - Added to `row` while it is being moved.
 * @csspart row-drop-after - Added to `row` when the row being moved goes after it.
 * @csspart row-drop-before - Added to `row` when the row being moved goes before it.
 * @csspart row-grip - The cell that holds a row's grip, with `reorderable-rows`.
 * @csspart row-grip-button - The button that moves a row.
 * @csspart row-grip-mark - The icon on a row's grip.
 * @csspart row-last - Added to `row` on the page's last row, where nothing follows it: never under `windowed`, nor above the load-more row.
 * @csspart row-open - Added to `row` while its detail is open.
 * @csspart select - The cell that holds a row's checkbox.
 * @csspart select-all - The heading that holds the checkbox that selects every row.
 * @csspart select-selected - Added to `select` in a selected row.
 * @csspart skeleton-cell - A placeholder cell in a row a loading table keeps room for, one under each column. Hidden from screen readers.
 * @csspart skeleton-row - A placeholder row a loading table with no rows draws for each row it keeps room for, in place of the loading line. Hidden from screen readers, which hear the live region.
 * @csspart summary - The row after the last one that sums up the columns, with `summary` on a column. Give it `display: contents` where the cells lay out on one grid, as the styled tier does.
 * @csspart summary-cell - A column's summary of every row, in the `summary` row.
 * @csspart summary-label - The first cell of the `summary` row, which holds its name.
 * @csspart summary-value - A column's summary inside the cell that holds the name, where the first column has one.
 * @csspart table - The grid. While `windowed`, the box that scrolls, which needs only a block size on this tier.
 * @csspart toggle - The mark in a row header that a press opens and closes its row by, in a tree grid.
 * @csspart toggle-mark - The caret in `toggle`. It points along the line while the row is closed and down while it is open.
 * @csspart toggle-open - Added to `toggle` while its row is open.
 * @csspart toolbar - The region above the grid.
 *
 * @cssproperty --data-table-cell-align - The alignment of the cell's column: `start`, `center`, or `end`. Unset when the column sets none. The component writes it on each cell it draws, and the stylesheet reads it. `Table` sets `--table-cell-align` for the same purpose.
 * @cssproperty --data-table-cell-block-align - Where a cell's content sits from top to bottom in a row taller than it: `start`, `center` or `end`. `center` by default. Set it on the table, or on a row through `::part(row)`; a column's `vertical-align` writes it on each of that column's cells, and wins.
 * @cssproperty --data-table-flash-color - The wash a row takes when it changes, with `flash-changes`, at its strongest. Unset, `--helix-color-changed`, which is the info color at 14 percent in light mode and 22 in dark.
 * @cssproperty --data-table-heading-shift - How far down the headings are moved to stay at the top of the page, as a `translate`. The component writes it on `table` under `sticky-headings` where the table scrolls sideways.
 * @cssproperty --data-table-inline-size - How wide the `table` part is inside its padding, in pixels, which an open detail takes. The component writes it on `table` with `rowDetail`.
 * @cssproperty --data-table-level - How deep a row is in a tree grid, from 1. The component writes it on each row header cell, and the stylesheet indents by it.
 * @cssproperty --data-table-move-duration - How long a row takes to slide to its new place, or to fade in. Unset, nothing moves.
 * @cssproperty --data-table-move-easing - The curve a row slides and fades in along.
 * @cssproperty --data-table-pin-offset - How far a pinned column's cell stays from its end of the row, in pixels: the width of the pinned columns before it. The component writes it on each cell of a pinned column, and the stylesheet reads it.
 * @cssproperty --data-table-span - How many columns the name of a band or of the summary row runs across. The component writes it on that cell, with `summary` on a column, and the stylesheet reads it.
 * @cssproperty --data-table-template - The column track list, worked out from the columns. The component writes it inline on the element that reads it, so setting it has no effect. Set a column's `width` to change it.
 *
 * @cssstate empty - While there are no rows to show and none are loading.
 * @cssstate error - While `error-text` is set.
 * @cssstate grouped - While the rows are grouped, by `group-by` or `groupKey`.
 * @cssstate headings-shifted - While `sticky-headings` moves the headings by `--data-table-heading-shift`.
 * @cssstate headings-sticky - While `sticky-headings` leaves the headings to `position: sticky`.
 * @cssstate loading - While `loading` is set, as the rows are on their way.
 */
@customElement('helix-headless-data-table')
export class HelixHeadlessDataTable extends MixinCollection(HelixElement) {
  protected static override markRules = [SCROLLER_RULE, VIRTUAL_RULE, MIRROR_RULE, SHUT_RULE]

  /**
   * Nothing is assigned by name, so the columns can be put in a header row.
   *
   * `role="columnheader"` under `role="grid"` with no owning row is invalid,
   * and the columns are ordinary children a consumer writes with no `slot`.
   * Manual assignment is the only way to wrap them without editing the
   * consumer's markup, which is a change a React consumer's hydration reports
   * and does not patch up. The same arrangement `Table` arrived at, for the
   * same reason.
   */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixElement.shadowRootOptions,
    slotAssignment: 'manual',
  }

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-data-table': { nextLabel: 'Nächste Seite' } })`.
   */
  static words = 'helix-data-table'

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
   * Holds each saved cell as an unsaved change, marked in its corner, and
   * draws a bar under the grid that saves or discards every one at once.
   * Off, a cell saves as you leave it.
   */
  @property({ attribute: 'batch-edits', type: Boolean })
  batchEdits = false

  /**
   * What screen readers hear when a held row is put back, or a move is
   * refused, with `reorderable-rows`.
   */
  @words
  @property({ attribute: 'canceled-label' })
  canceledLabel = 'Canceled'

  /**
   * Style sheets for the markup a column's `cell` returns, which renders in this
   * shadow root, where your document's rules stop.
   *
   * ```js
   * const sheet = new CSSStyleSheet()
   * sheet.replaceSync('.name { font-family: var(--helix-font-mono); }')
   * table.cellStyles = [sheet]
   * ```
   */
  @property({ attribute: false })
  cellStyles: CSSStyleSheet[] = []

  /**
   * The field that holds a row's child rows, as an array. Set it, and `row-key`,
   * and the grid becomes a tree grid.
   *
   * Reflected, because the styled tier indents a tree grid's row headers by
   * it. No default, so a table that sets none writes nothing onto its host.
   */
  @property({ attribute: 'child-field', reflect: true })
  childField?: string

  /**
   * The column tracks, as a grid track list such as `2fr 1fr max-content`,
   * dealt out one track to a column in the order the columns are written. A
   * column's own `width` wins in its place, and a column it does not reach
   * takes the track a column with no `width` takes.
   *
   * **The one track list a server can send.** A server rendering this element
   * has no columns to read a `width` from, and neither has a stylesheet laying
   * out the rows a page served before the table upgrades, so a table sized here
   * lays those rows out at the widths it draws.
   */
  @property()
  columns = ''

  /**
   * The keys of the rows open at the start, separated by commas. Used until
   * `expanded` is set.
   */
  @property({ attribute: 'default-expanded' })
  defaultExpanded = ''

  /**
   * The starting search query, used until `filter` is set.
   */
  @property({ attribute: 'default-filter' })
  defaultFilter = ''

  /**
   * The starting column order, used until `order` is set.
   */
  @property({ attribute: 'default-order' })
  defaultOrder = ''

  /**
   * The starting page, used until `page` is set.
   */
  @property({ attribute: 'default-page', converter: numberConverter('default-page', 1) })
  defaultPage = 1

  /**
   * The starting page size, used until `pageSize` is set.
   */
  @property({ attribute: 'default-page-size', converter: numberConverter('default-page-size', 0) })
  defaultPageSize = 0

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
   * The starting view, as JSON, such as `{"sort":"due:asc","columns":{"hidden":["notes"]}}`.
   * The parts it names are put in force once, before the table first draws,
   * and `view` holds them after.
   */
  @property({ attribute: 'default-view' })
  defaultView = ''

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

  /** The words on the bar's button that discards the unsaved changes, with `batch-edits`. */
  @words
  @property({ attribute: 'discard-edits-label' })
  discardEditsLabel = 'Discard'

  /** What screen readers hear when a row is dropped, with `reorderable-rows`. */
  @words
  @property({ attribute: 'dropped-label' })
  droppedLabel = 'Dropped'

  /**
   * What opens an editable cell that draws no field at rest, because its
   * column sets `cell` or `editor`: `click`, where a single press opens it, or
   * `double-click`, a spreadsheet's way. Every other editable cell is its
   * field already, which a press reaches. Enter, F2, and typing open a cell
   * either way, and a boolean cell toggles on one press whatever this says.
   */
  @property({ attribute: 'edit-on' })
  editOn: 'click' | 'double-click' = 'click'

  /**
   * The text shown and announced when the rows could not load, such as "The
   * files did not load". Set it when a fetch fails, and clear it once you try
   * again. Empty, the default, shows nothing.
   *
   * While it is set, a line after the rows shows it, followed by your own
   * content in the `error` slot, in place of the empty and loading lines, and
   * the live region says it.
   */
  @property({ attribute: 'error-text' })
  errorText = ''

  /**
   * The estimated height of a row before it is drawn, in pixels.
   *
   * Only read while `windowed`, and a starting guess rather than a claim: a
   * cell that wraps makes its row taller than its neighbors, and the window
   * replaces this with what each row came to as it draws. It still has to be
   * close, because it is what the scrollbar is built from before anything has
   * been measured.
   */
  @property({ converter: numberConverter('estimate', 32, 'pixels') })
  estimate = 32

  /** The name of the column of buttons that open a row's detail. */
  @words
  @property({ attribute: 'expand-column-label' })
  expandColumnLabel = 'Expand'

  /**
   * The keys of the open rows, in a tree grid or with `rowDetail`, separated by
   * commas, the shape of `selected`. A reader's press asks with
   * `helix-before-expand`, writes it, and then sends `helix-expand`.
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

  /** The name of the button that opens a row's detail. `{row}` is the row's name. */
  @words
  @property({ attribute: 'expand-row-label' })
  expandRowLabel = 'Expand {row}'

  /**
   * The search query. A row is shown when the query matches any of its columns.
   *
   * One query rather than a predicate per column, which is what a reader means
   * by a search box above a table. It matches on each column's ordering value,
   * so search and sort cannot disagree about what a column holds.
   */
  @property()
  get filter(): string {
    return this.filterState ?? this.defaultFilter
  }

  set filter(next: string) {
    const previous = this.filter
    this.filterState = next
    this.requestUpdate('filter', previous)
  }

  /**
   * Lights up a row whose data changes, and a row that arrives in `rows` after
   * the table has drawn, so you see what live data or an agent changed. Wants
   * `row-key`, which is how a row is known across the change.
   */
  @property({ attribute: 'flash-changes', type: Boolean })
  flashChanges = false

  /**
   * The built-in pagination's name for a gap in its run of pages. `{page}` is
   * replaced with the page it jumps to.
   */
  @words
  @property({ attribute: 'gap-label' })
  gapLabel = 'Skip to page {page}'

  /**
   * The field the rows are grouped by, such as `status`. Each group is led by
   * a band with its name and its count, under one row of headings. `groupKey`
   * wins where it is set, and a tree grid is not grouped.
   */
  @property({ attribute: 'group-by' })
  groupBy = ''

  /**
   * What a group's band says after its name. `{count}` is how many rows the
   * group holds across every page, written in the locale.
   */
  @words
  @property({ attribute: 'group-count-label' })
  groupCountLabel = '{count, plural, one {# row} other {# rows}}'

  /**
   * Returns the group a row falls in, for a group worked out from the row,
   * such as a date's month. It wins over `group-by`. The value is read as
   * text, and a row with none falls in the group `ungrouped-label` names.
   */
  @property({ attribute: false })
  groupKey?: ((row: DataRow) => unknown) | undefined

  /**
   * The groups in the order shown, each with its `key` and the `label` its
   * band shows, such as `[{ key: 'doing', label: 'In progress' }]`. A group
   * not listed follows the listed ones, in the order its first row arrives,
   * and is named by its key. A group with no rows shows no band.
   */
  @property({ attribute: false })
  groups: readonly DataTableGroup[] = []

  /** The name of the row in a column's menu that hides the column. */
  @words
  @property({ attribute: 'hide-column-label' })
  hideColumnLabel = 'Hide column'

  /**
   * The grid's name, read by screen readers.
   */
  @property()
  label = ''

  /**
   * How many rows' height a loading table with no rows keeps, so the page
   * under it holds still when they arrive. Unset, 0, a paginated table keeps
   * a page, `page-size` rows, and any other keeps the loading line's one.
   *
   * **A page because a page is what comes back.** A loading table stood 100
   * pixels tall, its headings and the loading line, and 208 once four rows
   * arrived, so everything under it moved down the moment the data came.
   * Only while `loading` is set and there are no rows: a table that reloads
   * keeps the rows it has, dimmed, and needs no room.
   */
  @property({ attribute: 'loading-rows', converter: numberConverter('loading-rows', 0, 'rows') })
  loadingRows = 0

  /**
   * Draws a row after the last one with a button that asks for more rows.
   *
   * The button sends `helix-load-more`, and a `windowed` table sends it by
   * itself once a reader scrolls within one screen of the end. Turn it off
   * when there are no more rows to load.
   */
  @property({ attribute: 'load-more', type: Boolean })
  loadMore = false

  /** The words on the button in the `more` row. */
  @words
  @property({ attribute: 'load-more-label' })
  loadMoreLabel = 'Load more'

  /**
   * The locale the words, plural forms, and numbers are in, as a BCP 47 tag
   * such as `pl`. Empty reads the nearest `lang`, then the browser's
   * language. The built-in pagination speaks it too.
   */
  @property()
  locale = ''

  /** The message for an edited cell over its column's `max`. `{max}` is the largest value. */
  @words
  @property({ attribute: 'max-message' })
  maxMessage = 'Enter {max} or less.'

  /** The message for an edited cell under its column's `min`. `{min}` is the smallest value. */
  @words
  @property({ attribute: 'min-message' })
  minMessage = 'Enter {min} or more.'

  /**
   * Where filtering, sorting, and paging happen. `client` does them in the
   * table, and `server` leaves them to your code.
   *
   * `client` filters, sorts and pages `rows` itself. `server` applies none of
   * them: `rows` is the page, `total` is the size of the whole result, and the
   * three events are requests the consumer answers by fetching. Past some size
   * the client cannot hold the data, so this is not an optimization, it is the
   * only mode that works, and it is here from the start because adding it later
   * inverts the data flow.
   */
  @property()
  mode: 'client' | 'server' = 'client'

  /**
   * What screen readers hear each time a key moves a held row, with
   * `reorderable-rows`. `{name}` is the row's name, `{position}` the place it
   * would go, counting from 1, and `{count}` the number of rows on the page.
   */
  @words
  @property({ attribute: 'moved-label' })
  movedLabel = '{name} moved to position {position} of {count}'

  /** The name of the row in a column's menu that moves the column left. */
  @words
  @property({ attribute: 'move-left-label' })
  moveLeftLabel = 'Move left'

  /** The name of the row in a column's menu that moves the column right. */
  @words
  @property({ attribute: 'move-right-label' })
  moveRightLabel = 'Move right'

  /**
   * The name of a row's grip, with `reorderable-rows`. `{row}` is replaced with
   * the row's name.
   */
  @words
  @property({ attribute: 'move-row-label' })
  moveRowLabel = 'Move {row}'

  /**
   * Whether a reader can sort by several columns. Shift with a press, or with
   * Enter or Space, adds a column to the ones the table sorts by, turns it, and
   * then takes it out. A plain press sorts by that column alone.
   *
   * The sort rows in a column's menu do the same without Shift, which a phone
   * does not have. `helix-before-sort` and `helix-sort` then carry a list, so a
   * server that sorts has to read one. `sort` takes a list with or without this.
   */
  @property({ attribute: 'multiple-sort', type: Boolean })
  multipleSort = false

  /** The built-in pagination's name for the button that moves forward a page. */
  @words
  @property({ attribute: 'next-label' })
  nextLabel = 'Next page'

  /** The message for an edited number cell that holds something other than a number. */
  @words
  @property({ attribute: 'number-message' })
  numberMessage = 'Enter a number.'

  /**
   * The column order, as field names separated by spaces.
   *
   * A reader's move fires `helix-before-reorder` first, and refusing it leaves the
   * columns where they were, which is how a consumer who stores the order takes
   * the decision. `default-order` seeds an order this element then owns. A field not named
   * keeps its place after the named ones, and a column with no field never
   * moves.
   */
  @property()
  get order(): string {
    return this.orderState ?? this.defaultOrder
  }

  set order(next: string) {
    const previous = this.order
    this.orderState = next
    this.requestUpdate('order', previous)
  }

  /**
   * The page shown, counting from 1.
   *
   * Clamped on the way out, so what this reports is the page it drew: a
   * bookmarked link to page 99 of a result that has since shrunk reads back as
   * the last page rather than as 99.
   */
  @property({ converter: numberConverter('page', undefined) })
  get page(): number {
    const asked = this.pageState ?? this.defaultPage
    return Math.min(this.pages, Math.max(1, Math.floor(asked) || 1))
  }

  set page(next: number) {
    const previous = this.page
    this.pageState = next
    this.requestUpdate('page', previous)
  }

  /**
   * The built-in pagination's name for one page. `{page}` and `{pages}` are
   * replaced with the page number and the page count.
   */
  @words
  @property({ attribute: 'page-label' })
  pageLabel = 'Page {page}'

  /**
   * The number of rows on a page. `0` shows every row, with no paging.
   *
   * **It announces nothing, and that is not an omission.** Nothing in this
   * element ever asks for a different page size: a size selector is
   * `PaginationSize`, which a consumer puts in the `footer` slot and answers
   * themselves. Routing this through `requestChange` would announce an event
   * the element never has cause to fire.
   */
  @property({ attribute: 'page-size', converter: numberConverter('page-size', undefined) })
  get pageSize(): number {
    return Math.max(0, Math.floor(this.pageSizeState ?? this.defaultPageSize) || 0)
  }

  set pageSize(next: number) {
    const previous = this.pageSize
    this.pageSizeState = next
    this.requestUpdate('pageSize', previous)
  }

  /**
   * Shows a pagination under the grid.
   *
   * On by default once a page size is set, because a paged table with no way to
   * change pages shows a reader the first twenty rows and no way to know there
   * are more. Off for a consumer supplying their own through the `footer` slot,
   * which is why the slot replaces this rather than sitting beside it.
   */
  @property({ type: Boolean })
  get paginated(): boolean {
    return this.paginatedState ?? this.pageSize > 0
  }

  set paginated(next: boolean) {
    const previous = this.paginated
    this.paginatedState = next
    this.requestUpdate('paginated', previous)
  }

  /** The name of the built-in pagination's navigation landmark. */
  @words
  @property({ attribute: 'pagination-label' })
  paginationLabel = 'Pagination'

  /** The message for an edited cell that does not match its column's `pattern`. */
  @words
  @property({ attribute: 'pattern-message' })
  patternMessage = 'Enter a value in the form this column takes.'

  /**
   * What screen readers hear when a key or a click picks up a row, with
   * `reorderable-rows`. `{name}` is the row's name.
   */
  @words
  @property({ attribute: 'picked-up-label' })
  pickedUpLabel = 'Picked up {name}'

  /** The built-in pagination's name for the button that moves back a page. */
  @words
  @property({ attribute: 'previous-label' })
  previousLabel = 'Previous page'

  /**
   * Lets users reorder the columns.
   *
   * Each heading with a `field` gets a grip, moved a place at a time with the
   * arrow keys once it has focus. A pointer drags the grip or the heading
   * itself along the header, and a press that does not travel still sorts.
   */
  @property({ type: Boolean })
  reorderable = false

  /**
   * Lets people move rows, by a grip that leads each row. The table moves no
   * row itself: set `rows` to the order `helix-reorder` carries.
   */
  @property({ attribute: 'reorderable-rows', type: Boolean })
  reorderableRows = false

  /** The message for an edited `required` cell left empty. */
  @words
  @property({ attribute: 'required-message' })
  requiredMessage = 'Enter a value.'

  /**
   * What screen readers hear when a search leaves one row, where
   * `results-label` should not say it. `{count}` is the count.
   *
   * @deprecated Write every form in `results-label`, as `{count, plural, one
   * {# result} other {# results}}`. Removed in the next major version.
   */
  @property({ attribute: 'result-label' })
  resultLabel?: string

  /**
   * What screen readers hear when a search or a filter narrows the rows.
   * `{count}` is how many rows are left and `{total}` how many there are,
   * written in the locale, and each language writes the forms it has:
   * `{count} z {total, plural, one {# wiersza} other {# wierszy}}`.
   */
  @words
  @property({ attribute: 'results-label' })
  resultsLabel = '{count} of {total, plural, one {# row} other {# rows}}'

  /**
   * Returns what a row opens to: anything Lit renders, or nothing for a row
   * with no more to show.
   *
   * Set, each row leads with a button named by `expand-row-label`, and an open
   * row draws its detail under it, across every column. `row-key` names the
   * rows, and `expanded` holds the keys of the open ones. A tree grid, with
   * `child-field`, opens its rows to their children and does not read this.
   */
  @property({ attribute: false })
  rowDetail?: (row: DataRow) => unknown

  /** The name of the heading over the row grips, with `reorderable-rows`. */
  @words
  @property({ attribute: 'row-grips-label' })
  rowGripsLabel = 'Move rows'

  /**
   * The field that identifies each row.
   *
   * **Needed before selection exists, not after.** Lit keys the rendered rows by
   * it, so a sort moves a row's element rather than rewriting every cell in
   * place, which is what keeps focus inside a cell and keeps a CSS transition
   * attached to the row it belongs to. Left unset the index is the key, which is
   * correct only while nothing reorders: it is why this defaults to something
   * that works and is worth setting anyway.
   *
   * **`row-key` and not `key`**, which is what it was called until selection
   * needed it from React: `key` is reserved there, and a JSX `key` never reaches
   * the element, so a React page could not tell the table which field a row is.
   */
  @property({ attribute: 'row-key' })
  rowKey = ''

  /**
   * Whether a press on a row works the first link or button in its cells.
   *
   * The control stays the target: Tab reaches it, and it keeps its own name and
   * its own middle click. This widens where a pointer may land. Ignored while
   * `selection-behavior="replace"`, where a press on a row selects it.
   */
  @property({ attribute: 'row-link', reflect: true, type: Boolean })
  rowLink?: boolean

  /**
   * Returns part names to add to a row, for a row that marks itself, such as
   * `blocked`, or every second row.
   *
   * A row generates no box, so a rule sets a custom property for its cells:
   * `helix-data-table::part(blocked) { --data-table-row-background-color: ... }`.
   * Choose names the table does not use.
   */
  @property({ attribute: false })
  rowParts?: (row: DataRow, index: number) => string

  /**
   * Every row of the result, in the order it arrived.
   *
   * A property and not an attribute: it is an array. Left alone this element
   * filters, sorts and pages it; in `server` mode it is the page the consumer
   * already fetched and none of the three is applied.
   *
   * **Read, never written.** Sorting produces a new array rather than reordering
   * this one, because a consumer's array may be the same object their own state
   * holds and reordering it under them is a mutation they did not ask for.
   */
  @property({ attribute: false })
  rows: readonly DataRow[] = []

  /**
   * Whether a row can be selected, in a `selectable` table. A row it answers
   * `false` for has no checkbox, and a click, Space, Shift and the box in the
   * heading pass it by: a row that has to be answered on its own, such as a
   * fact that contradicts another. Unset, every row can be.
   */
  @property({ attribute: false })
  rowSelectable?: (row: DataRow) => boolean

  /** The words on the bar's button that saves the unsaved changes, with `batch-edits`. */
  @words
  @property({ attribute: 'save-edits-label' })
  saveEditsLabel = 'Save'

  /** What a screen reader hears beside a cell that is saving. */
  @words
  @property({ attribute: 'saving-label' })
  savingLabel = 'Saving'

  /**
   * Adds a column of checkboxes for selecting rows.
   *
   * Wants `row-key`: a selection is a set of identities, and without one the rows
   * are known by their place in the result, which a sort changes.
   *
   * Reflected, because the styled tier lays the headings out by whether a
   * checkbox column leads them: set as a property, as React sets it, the
   * table's first heading took the inset a leading column already gives.
   */
  @property({ reflect: true, type: Boolean })
  selectable = false

  /**
   * Whether a reader can select a range of cells and copy it.
   *
   * Shift with an arrow key, a drag with a mouse, or Shift with a press selects
   * the cells between the two, and Control or Command with C copies them as
   * TSV, which a spreadsheet pastes into its own cells. A plain move or Escape
   * clears the range. It covers the rows on the page, and
   * `helix-cell-select` says which. A `selectable` table selects rows, and does
   * not read this.
   */
  @property({ attribute: 'selectable-cells', type: Boolean })
  selectableCells = false

  /** The name of the checkbox in the heading that selects every row. */
  @words
  @property({ attribute: 'select-all-label' })
  selectAllLabel = 'Select every row'

  /**
   * The keys of the selected rows, separated by commas.
   *
   * A string rather than an array, so it is an attribute a server writes and a
   * framework's hydration keeps, and the shape a multiple Listbox already uses.
   * A key holding a comma cannot be told apart from two keys, which is the
   * price of the shape. A reader's choice fires `helix-before-select` first, and
   * refusing it leaves the selection as it was.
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
   * What a key or a press on a row does to the rows already selected, in a
   * `selectable` table. `toggle`, the default, keeps them: Space adds or takes
   * out the row. `replace` selects the row alone, as a file list does: Down and
   * Up carry the selection with them, and a press on a row selects it. Control
   * or Command with a press or Space adds or takes out one row, and with a move
   * goes without selecting. The checkboxes add or take out one row either way.
   */
  @property({ attribute: 'selection-behavior' })
  selectionBehavior: 'replace' | 'toggle' = 'toggle'

  /**
   * The name of a row's checkbox. `{row}` is replaced with the row's value in
   * the first column that has a field, or with its key.
   */
  @words
  @property({ attribute: 'select-row-label' })
  selectRowLabel = 'Select {row}'

  /** The name of the row in a column's menu that brings back the columns it hid. */
  @words
  @property({ attribute: 'show-columns-label' })
  showColumnsLabel = 'Show hidden columns'

  /**
   * The sort order, as `field:direction`, or a list with the most important
   * first, such as `status:asc,due:desc`.
   *
   * A reader's click on a sortable heading fires `helix-before-sort` first, and
   * refusing it leaves the order as it was. To own the order yourself, refuse
   * the event and set this to the order you chose. `default-sort` seeds an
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

  /** The name of the row in a column's menu that sorts smallest first. */
  @words
  @property({ attribute: 'sort-ascending-label' })
  sortAscendingLabel = 'Sort ascending'

  /** The name of the row in a column's menu that sorts largest first. */
  @words
  @property({ attribute: 'sort-descending-label' })
  sortDescendingLabel = 'Sort descending'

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

  /**
   * Whether the headings stay at the top of the page while the rows pass, in a
   * table as tall as its rows.
   *
   * They stay at the top of whatever scrolls the table: the page, or a box
   * around it. In the styled tier `--data-table-heading-inset` leaves room above
   * them for a header of the page's own. A `windowed` table, or one given a
   * height, scrolls its own rows and keeps its headings there without this.
   *
   * On this tier the table sets the states `headings-sticky` and
   * `headings-shifted`, and writes `--data-table-heading-shift` on the `table`
   * part, a `translate` for the headings. Your styles place them.
   */
  @property({ attribute: 'sticky-headings', reflect: true, type: Boolean })
  stickyHeadings = false

  /** The name of the row that sums up the columns, with `summary` on a column. */
  @words
  @property({ attribute: 'summary-label' })
  summaryLabel = 'Total'

  /**
   * The number of rows in the whole result, for when the table cannot count
   * them.
   *
   * Only read in `server` mode, where `rows` is one page and its length says
   * nothing about the result. Ignored in `client` mode rather than trusted,
   * because two sources for one count is the mistake, and here the array is the
   * one that cannot be stale.
   */
  @property({ converter: numberConverter('total', 0) })
  total = 0

  /** The name of the group of rows with no value to be grouped by. */
  @words
  @property({ attribute: 'ungrouped-label' })
  ungroupedLabel = 'No group'

  /** What the bar says, with `batch-edits`. `{count}` is how many changes are unsaved. */
  @words
  @property({ attribute: 'unsaved-label' })
  unsavedLabel = '{count, plural, one {# unsaved change} other {# unsaved changes}}'

  /** What screen readers hear when the table stops being sorted. */
  @words
  @property({ attribute: 'unsorted-label' })
  unsortedLabel = 'Not sorted'

  @state()
  private sortState: string | undefined = undefined

  @state()
  private filterState: string | undefined = undefined

  @state()
  private pageState: number | undefined = undefined

  @state()
  private pageSizeState: number | undefined = undefined

  @state()
  private paginatedState: boolean | undefined = undefined

  @state()
  private orderState: string | undefined = undefined

  @state()
  private filtersState: readonly ViewFilter[] = []

  /** The cell open for an edit: its row, its field, what is typed, and the message a rule gave. */
  @state()
  private editing: { draft: unknown; field: string; message: string; row: DataRow } | undefined =
    undefined

  /** The edits not yet in `rows`: saving, or held unsaved under `batch-edits`, by row and field. */
  private readonly edits = new Map<DataRow, Map<string, HeldEdit>>()

  /**
   * The row each edited row was replaced by, whether the table wrote a value
   * into a copy of it or the page set `rows` again.
   */
  private readonly became = new WeakMap<DataRow, DataRow>()

  /** The `rows` the edited rows were last found in. */
  private followed: readonly DataRow[] = []

  /** Edited rows whose key another row held too, which are not followed by key. */
  private readonly sharedKeys = new WeakSet<DataRow>()

  /** Rows followed while a step that may replace them runs, beside those with an edit. */
  private readonly holds = new Set<{ row: DataRow }>()

  /** Called after the next update, for a refused edit waiting on the cell open now. */
  private afterUpdate: (() => void)[] = []

  /** When the row under a reader's typing went away, or when they last typed on after it. */
  private lostAt: number | undefined = undefined

  /** Whether the open cell has been drawn, so one that is no longer drawn was left. */
  private openDrawn = false

  /** Whether the next update moves focus into the open cell's field. */
  private editFocus: 'end' | 'keep' | 'select' | undefined = undefined

  /** The caret in the open cell's field, put back where a render moved its row. */
  private caret: { end: number; start: number } | undefined = undefined

  @state()
  private pinnedState: Readonly<Record<string, PinEdge>> = {}

  @state()
  private widthsState: Readonly<Record<string, string>> = {}

  /** The rows that passed the filters last, kept against what they were filtered by. */
  private passed: { key: string; source: readonly DataRow[]; value: readonly DataRow[] } | undefined

  @state()
  private selectedState: string | undefined = undefined

  @state()
  private expandedState: string | undefined = undefined

  /**
   * The row holding the grid's tab stop: `-1` for the headings, otherwise a
   * row of the page counted from 0. Unset until a reader moves, when the stop
   * rests on the first row, or on the headings where there is none.
   */
  @state()
  private activeRow: number | undefined = undefined

  /** The column holding the grid's tab stop, the checkbox column counted. */
  @state()
  private activeColumn = 0

  /**
   * The key of the row holding the tab stop, so a sort or a filter keeps the
   * stop on the row a reader was on. Only kept while `row-key` is set.
   */
  private activeKey: string | undefined = undefined

  /** Whether the next render should move focus to the active cell. */
  private focusWanted = false

  /** The page as last drawn, for the keys to count rows against between renders. */
  private drawnPage: readonly DataRow[] = []

  /** Whether the last render drew the `more` row, which follows the page's rows. */
  private moreDrawn = false

  /** What the summary row drew under each column, or nothing where there is no such row. */
  private summed: ReadonlyMap<HelixHeadlessTableColumn, unknown> | undefined

  /** How many rows of the grid follow the page's: the one that asks for more, and the summary. */
  private get tail(): number {
    return (this.moreDrawn ? 1 : 0) + (this.summed ? 1 : 0)
  }

  /** The summary row's place in the grid, or `undefined` where there is none. */
  private get summaryAt(): number | undefined {
    return this.summed ? this.drawnPage.length + (this.moreDrawn ? 1 : 0) : undefined
  }

  /**
   * Whether `rows` has held a row, after which the rows the page served are
   * never shown again, whatever `rows` holds later.
   */
  private drewRows = false

  /** Whether the last render showed the rows the page served. */
  private serving = false

  /** Whether the render before the last showed them, so the change is checked once. */
  private servedLast = false

  /** The letters typed at the grid, which move to the row whose header they start. */
  private readonly typeahead = new Typeahead()

  /**
   * The key of the row a range selection runs from: the row last chosen or let
   * go one at a time.
   */
  private anchorKey: string | undefined = undefined

  /** Whether Shift was held on the last press, for a checkbox that asks to range. */
  private shiftPressed = false

  /** The grid's size as the last render counted it, for the internals. */
  private counts: { columns: number | undefined; rows: number | undefined } = {
    columns: undefined,
    rows: undefined,
  }

  /**
   * A column dragged by its grip or its heading. The headings follow the
   * pointer and the order is asked for once it lets go, so a consumer hears
   * one order and not the dozen a drag passes through. The arrow keys on a grip move a column a
   * place each, which `handleGripKey` does, so this only drags.
   */
  private readonly columnMoves = new ReorderController(this, {
    axis: 'inline',
    box: (field) =>
      this.tableColumns
        .find((column) => column.field === field)
        ?.shadowRoot?.querySelector('[part="column"]')
        ?.getBoundingClientRect(),
    drop: ({ key, to }) => {
      const shown = this.shownFields
      const wanted = placeKey(this.fields, shown, key, to)
      return wanted.join(' ') === this.fields.join(' ') || this.requestOrder(wanted, key)
    },
    enabled: () => this.reorderable,
    /* **The whole heading drags**, as its grip does. A press that does not
       travel past the slop is still a click, which sorts, and the click a
       drag's release raises is swallowed. The menu button, the menu it opens
       and the resizer keep their presses. */
    grip: (event) => {
      const own = event
        .composedPath()
        .some(
          (node) =>
            node instanceof Element && /^(menu|resizer)/.test(node.getAttribute('part') ?? ''),
        )
      const column =
        this.partIn(event, 'grip') || (this.partIn(event, 'column') && !own)
          ? this.columnFrom(event)
          : undefined
      return column?.field ? { element: column, key: column.field } : undefined
    },
    holds: false,
    keys: () => this.shownFields,
  })

  /**
   * A row moved by its grip, with `reorderable-rows`. The rows are the page's,
   * so a drop asks the page to set them in the new order.
   */
  private readonly rowMoves = new ReorderController(this, {
    axis: 'block',
    /* A row is `display: contents`, so its box is its cells'. */
    box: (key) => this.lineOf(key)?.firstElementChild?.getBoundingClientRect(),
    drop: (move) => this.requestRowMove(move),
    enabled: () => this.rowGrips && this.sorts.length === 0 && !this.grouped,
    grip: (event) => {
      const cell = event.composedPath().find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement &&
          node.getAttribute('part') === 'row-grip' &&
          /* Not the grip of a table in a cell or a detail of this one. */
          node.getRootNode() === this.renderRoot,
      )
      const row = cell ? this.drawnPage[Number(cell.parentElement?.dataset.row)] : undefined
      return cell && row ? { element: cell, key: this.moveKeyOf(row) } : undefined
    },
    item: (event) => {
      const place = this.placeOf(event)
      const row = place && place.row >= 0 ? this.drawnPage[place.row] : undefined
      return row ? this.moveKeyOf(row) : undefined
    },
    keys: () => this.drawnPage.map((row) => this.moveKeyOf(row)),
    name: (key) => {
      const row = this.drawnPage[this.pagePlaces().get(key) ?? -1]
      return row ? this.rowName(row, key) : key
    },
    preview: (key) => this.lineOf(key),
    say: (said) => this.say(said),
    scroller: () => {
      const table = this.partNamed('table')
      return table && table.scrollHeight > table.clientHeight + 1
        ? table
        : scrollingAncestor(this, { axis: 'y', overflowing: true })
    },
  })

  /**
   * The row drawn for a key on this page, or nothing for a row outside the
   * window: the one kept drawn beside it for the tab stop is not where the
   * row belongs.
   */
  private lineOf(key: string): Element | null | undefined {
    const index = this.pagePlaces().get(key)
    const { first, last } = this.virtualize.window
    return index === undefined || (this.windowing && (index < first || index >= last))
      ? undefined
      : this.renderRoot?.querySelector?.(`[part~="row"][data-row="${index}"]`)
  }

  /** Said once, so a table that re-renders does not repeat it. */
  private warnedAboutKey = false

  /** Each row by its key as `rows` last held it, while `flash-changes` is on. */
  private seenRows: Map<string, DataRow> | undefined

  /** The rows the table wrote itself, with a value a reader saved, which are not news. */
  private readonly ownRows = new WeakSet<DataRow>()

  /** Whether the table asked for more rows since `rows` last changed, so the rows that answer are not news. */
  private askedForMore = false

  /** The keys of the rows to light up once this update has drawn them. */
  private flashing: ReadonlySet<string> = new Set()

  /**
   * The rows that changed since `rows` was last set, for `flash-changes`, and
   * the rows as they are now kept for the next time. Nothing on the first
   * render, which is the table arriving, or on the render that turns it on.
   */
  private rowNews(changed: PropertyValues): ReadonlySet<string> {
    if (!this.flashChanges || !this.rowKey) {
      this.seenRows = undefined
      return new Set()
    }
    if (this.seenRows && !changed.has('rows')) {
      return new Set()
    }
    const before = this.seenRows
    this.seenRows = rowsByKey(everyRow(this.rows, this.childField), (row) => {
      const key = valueAt(row, this.rowKey)
      return key === undefined || key === null ? undefined : String(key)
    })
    const arrivals = !this.askedForMore
    this.askedForMore = false
    if (!before || !this.hasUpdated) {
      return new Set()
    }
    return changedKeys(before, this.seenRows, {
      arrivals,
      childField: this.childField || undefined,
      own: (row) => this.ownRows.has(row),
    })
  }

  /** Lights up each drawn row `rowNews` found, in the wash `--data-table-flash-color` holds. */
  private flashRows(): void {
    if (this.flashing.size === 0) {
      return
    }
    const keys = this.flashing
    this.flashing = new Set()
    const color = getComputedStyle(this).getPropertyValue('--data-table-flash-color').trim()
    for (const row of this.renderRoot.querySelectorAll<HTMLElement>('[part~="row"][data-row]')) {
      const data = this.drawnPage[Number(row.dataset.row)]
      if (data && keys.has(this.rowKeyOf(data, -1))) {
        void flashChange(row, { color: color || undefined })
      }
    }
  }

  /**
   * Sliding each row it keeps to its new place when the table sorts or `rows`
   * changes. Looked for after each update, because the table draws its rows,
   * and in the box that scrolls them.
   */
  protected readonly motion = new LayoutMotionController(this, {
    items: () => [...(this.renderRoot?.querySelectorAll<HTMLElement>('[part~="row"]') ?? [])],
    scroller: () => this.renderRoot?.querySelector('[part="table"]'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--data-table-move-duration'),
        easing: style.getPropertyValue('--data-table-move-easing'),
      }
    },
    watch: 'updates',
  })

  /* No `overscan`. The controller's four is a frame of fast scrolling at a 32
     pixel row, which is a fact about the platform rather than a preference.

     **The box this scrolls carries `data-scroller` while windowed**, the rule
     in `HelixElement`. Before this it took its `overflow` from the styled
     sheet, so a page loading only `helix/headless` drew every row: measured in
     Chromium, 5,001 rows for 5,000. Marking it moved nothing on the styled
     tier, whose `overflow-x: auto` already made the box a scroll container on
     both axes, which is the measurement `Megamenu` asks for. */
  /**
   * Sliding each column to its new place when it moves, by its menu, its keys
   * or its grip, the cells under it with it, and fading in a column shown
   * again. Measured by the heading, which is the page's element and keeps who
   * it is across the move; the cells are drawn again in their new places, so
   * the ones under the heading after the move are the ones that slide.
   */
  protected readonly columnMotion = new LayoutMotionController(this, {
    boxes: (heading) => {
      const at = this.shownColumns.indexOf(heading as HelixHeadlessTableColumn) + this.lead
      return [
        heading,
        ...(this.renderRoot?.querySelectorAll<HTMLElement>(
          `[part~="row"] > [data-column="${at}"]`,
        ) ?? []),
      ]
    },
    items: () => this.shownColumns,
    scroller: () => this.renderRoot?.querySelector('[part="table"]'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--data-table-move-duration'),
        easing: style.getPropertyValue('--data-table-move-easing'),
      }
    },
    watch: 'updates',
  })

  private readonly headings = new HeadingsController(this, {
    enabled: () => this.stickyHeadings && !this.windowing,
    head: () => this.headHeight(),
    onHold: (hold) => {
      this.toggleState('headings-sticky', hold === 'sticky')
      this.toggleState('headings-shifted', hold === 'shifted')
    },
    summary: () => this.summaryHeight(),
    table: () => this.partNamed('table'),
  })

  private readonly virtualize = new VirtualizeController(this, {
    /* Null while `windowed` is off, which is what keeps the controller inert
       rather than conditionally constructed: a controller is built once and
       this property can change at runtime. */
    container: () => (this.windowing ? this.partNamed('table') : null),
    count: () => this.available,
    estimate: () => this.estimate,
    /* Always measured when windowing at all. The uniform path converts offset
       to index by division and is right when rows are one height; a grid whose
       cells wrap is the case it is wrong for. */
    measured: () => this.windowing,
    rows: () => (this.windowing ? this.drawn() : []),
  })

  /**
   * The rows in the shadow tree, each with the row of the page it drew.
   *
   * **Read off `data-index` rather than counted.** `hostUpdated` runs before
   * `updated`, so what is in the tree when the controller asks is the previous
   * window; counting from the current one would record the right heights
   * against the wrong rows every time the window moved.
   */
  private drawn(): { element: HTMLElement; index: number }[] {
    /* **Measured by its first cell.** A row is `display: contents` and has no
       box, so its own height reads as zero, every row stayed at the estimate,
       and a row drawn taller than that moved the content under the scroll each
       time the window moved: the browser's scroll anchoring then moved the
       offset back, and the window swung between two places until the
       controller gave up and blamed the box. A cell is a grid item, stretched
       to its row. */
    return [
      ...this.renderRoot.querySelectorAll<HTMLElement>(
        ':is([part~="row"], [part~="detail"])[data-index]',
      ),
    ].flatMap((row) => {
      const cell = row.firstElementChild
      return cell instanceof HTMLElement
        ? [{ element: cell, index: Number(row.dataset.index) }]
        : []
    })
  }

  /**
   * How many rows there are to window over: the page, or the result.
   *
   * **Read off the held arrangement rather than counted afresh**, because the
   * controller asks this on every scroll and `matched` walks the whole result
   * whenever a filter is on. Held, a scroll through a filtered table of five
   * thousand rows costs a lookup; counted, it costs five thousand comparisons a
   * frame, which is the cost windowing was added to avoid.
   *
   * `matched` still answers where nothing is windowing, which is the path that
   * holds nothing and should not start.
   */
  private get available(): number {
    if (this.mode === 'server') {
      return this.childField ? this.tree().rows.length : this.rows.length
    }
    const matched = this.windowing ? this.flat().rows.length : this.matched
    const size = this.pageSize
    if (size <= 0) {
      return matched
    }
    return Math.max(0, Math.min(size, matched - (this.page - 1) * size))
  }

  /**
   * The arranged result, kept between renders.
   *
   * **A window moves and the order does not.** Every scroll that reveals a row
   * re-renders, and deriving that render from `rows` would filter and sort the
   * whole result again each time: 23.7ms at five thousand rows, three frames
   * spent before a cell is drawn. Held against the inputs that change it, a
   * scroll costs a slice.
   *
   * Every path uses it. A paged table draws again for an arrow key and for a
   * row selected, and reads the result about three times in each: sorted afresh
   * each time, one arrow key took 726 ms at 10,000 rows (December 22, 2026).
   */
  private held:
    | {
        compares: readonly unknown[]
        key: string
        read: readonly unknown[]
        source: readonly DataRow[]
        value: Arranged
      }
    | undefined

  /** The tree last laid out, kept against what laid it out. */
  private grown: { key: string; source: readonly DataRow[]; value: Grown } | undefined

  /**
   * The rows of a tree grid, laid out flat with each open row's children under
   * it. `server` mode lays out the rows it was handed and neither filters nor
   * sorts them.
   */
  private tree(): Grown {
    const axes = this.axes
    const server = this.mode === 'server'
    const query = server ? '' : this.query
    const spec = server ? '' : this.sort
    const key = [
      query,
      spec,
      this.childField,
      this.expanded,
      axes.map((axis) => axis.field).join('\u0001'),
    ].join('\u0000')
    if (this.grown?.key === key && this.grown.source === this.rows) {
      return this.grown.value
    }
    if (!this.rowKey && !this.warnedAboutKey && typeof window !== 'undefined') {
      this.warnedAboutKey = true
      reportRuntime({
        kind: 'missing-row-key',
        message: `<${this.localName} child-field> has no \`row-key\`, so it cannot tell which rows are open. Set \`row-key\` to the field that identifies a row.`,
        tag: this.localName,
      })
    }
    const open = this.opened
    const value = grow(this.rows, axes, {
      field: this.childField ?? '',
      isOpen: (row) => open.has(this.rowKeyOf(row, -1)),
      query,
      spec,
    })
    this.grown = { key, source: this.rows, value }
    return value
  }

  /**
   * The keys of the open rows. Split on commas only, as every other list of
   * keys is, so a key may hold a space.
   */
  private get opened(): Set<string> {
    return new Set(commaList(this.expanded))
  }

  /**
   * The result in order: the tree laid out flat in a tree grid, and the
   * arranged rows otherwise.
   */
  private flat(): Arranged {
    if (this.childField) {
      const { rows, total } = this.tree()
      return { rows, total }
    }
    if (this.grouped) {
      return {
        rows: this.grouping().rows,
        total: this.mode === 'server' ? this.rows.length : this.arrange().total,
      }
    }
    return this.arrange()
  }

  /**
   * Whether the rows are drawn in groups: `group-by` or `groupKey` is set, in a
   * table that is not a tree grid.
   */
  get grouped(): boolean {
    return !this.childField && (this.groupKey !== undefined || Boolean(this.groupBy))
  }

  /**
   * Whether the table draws only the rows in view: `windowed`, while the rows
   * are not grouped. A band is a row the window does not measure, so a grouped
   * table draws every row of its page.
   */
  private get windowing(): boolean {
    return this.windowed && !this.grouped
  }

  /** The rows last grouped, kept against what grouped them. */
  private bunched:
    | {
        by: unknown
        groups: readonly DataTableGroup[]
        key: string
        source: readonly DataRow[]
        value: Grouped
      }
    | undefined

  /**
   * The result in its groups: the arranged rows in `client` mode, and the page
   * it was handed in `server` mode, which it neither filters nor sorts.
   */
  private grouping(): Grouped {
    const source = this.mode === 'server' ? this.rows : this.arrange().rows
    const by = this.groupKey ?? this.groupBy ?? ''
    const key = [this.mode, this.ungroupedLabel].join('\u0000')
    const kept = this.bunched
    if (
      kept?.key === key &&
      kept.source === source &&
      kept.by === by &&
      kept.groups === this.groups
    ) {
      return kept.value
    }
    const value = groupRows(source, by, {
      arrival: this.rows,
      groups: this.groups,
      unnamed: this.ungroupedLabel,
    })
    this.bunched = { by, groups: this.groups, key, source, value }
    return value
  }

  /**
   * Where the drawn page starts in the grouped rows: past the pages before it
   * in `client` mode, and at the start in `server` mode, whose rows are the
   * page.
   */
  private get groupOffset(): number {
    const size = this.pageSize
    return this.mode === 'server' || size <= 0 ? 0 : (this.page - 1) * size
  }

  /**
   * A row's `aria-rowindex`: its place in the result counting the header as
   * row 1, and in a grouped table the band of each group up to its own.
   */
  private rowIndexSaid(within: number): number {
    const place = this.groupOffset + within
    const index = this.rowIndex(within) + countBelow(this.openDetails, place)
    return this.grouped ? index + bandsThrough(this.grouping().bands, place) : index
  }

  private arrange(): Arranged {
    const axes = this.axes
    const key = `${this.query}\u0000${this.sort}\u0000${axes.map((axis) => axis.field).join('\u0001')}`
    const source = this.source
    /* A column's own `compare` decides the order as its field does. */
    const compares = this.tableColumns.map((column) => column.compare)
    if (
      this.held?.key === key &&
      this.held.source === source &&
      sameList(this.held.compares, compares)
    ) {
      return this.held.value
    }
    const value = arranged(source, axes, { query: this.query, spec: this.sort })
    this.held = { compares, key, read: this.readFor(source, axes), source, value }
    return value
  }

  /**
   * What the order and the search read: each row, and its value in the sorted
   * column, or in every column while a search is on. Nothing while `windowed`.
   */
  private readFor(source: readonly DataRow[], axes: readonly Axis[]): unknown[] {
    if (this.windowing) {
      return []
    }
    const { sorts } = this
    const used = this.query.trim()
      ? axes
      : axes.filter((axis) => sorts.some((sort) => sort.field === axis.field))
    return source.flatMap((row) => [row, ...used.map((axis) => axis.order(row))])
  }

  /**
   * Drops the held result where the rows no longer read as they did, once a
   * render.
   *
   * **For a page that changes a row in place and asks for an update**, which no
   * identity shows, and for a `compare` that reads something outside the row.
   * A read of 10,000 rows is about 1 ms and a sort of them many times that. A
   * windowed table renders on every scroll, so it is not asked there, and takes
   * a new `rows` array.
   */
  private checkHeld(): void {
    const held = this.held
    if (held && !this.windowing && this.mode !== 'server') {
      if (!sameList(held.read, this.readFor(held.source, this.axes))) {
        this.held = undefined
      }
    }
  }

  /**
   * The part of a page the reader can see, which is every row when not
   * windowed, each with its place in the page.
   *
   * **The row holding the tab stop is drawn wherever the window is.** A row
   * that scrolled out took the focus inside it to the body, and a grid whose
   * one tab stop is not drawn has no tab stop at all. It is drawn beside the
   * window, on the side it belongs, and the spacer on that side gives up its
   * room, so every other row stays where it was.
   */
  private windowOf(rows: readonly DataRow[]): { index: number; row: DataRow }[] {
    const all = rows.map((row, index) => ({ index, row }))
    if (!this.windowing) {
      return all
    }
    const { first, last } = this.virtualize.window
    const drawn = all.slice(first, last)
    const kept = this.keptRow(rows)
    if (kept === undefined) {
      return drawn
    }
    const row = rows[kept] as DataRow
    return kept < first ? [{ index: kept, row }, ...drawn] : [...drawn, { index: kept, row }]
  }

  /** The row drawn outside the window to keep the tab stop, if there is one. */
  private keptRow(rows: readonly DataRow[]): number | undefined {
    if (!this.windowing) {
      return undefined
    }
    const row = this.currentRow(rows)
    const { first, last } = this.virtualize.window
    /* The `more` row is drawn after the rows whatever the window, so it is
       never kept. */
    return row >= 0 && row < rows.length && (row < first || row >= last) ? row : undefined
  }

  /** What a row is known by between renders: its `row-key`, or its place in the page. */
  private rowKeyOf(row: DataRow, index: number): string {
    if (!this.rowKey) {
      return String(index)
    }
    const value = valueAt(row, this.rowKey)
    return value === undefined || value === null ? String(index) : String(value)
  }

  /**
   * The row holding the tab stop in this page: the row with the key it was
   * on, where `row-key` says, and otherwise the same place, held to the page.
   */
  private currentRow(rows: readonly DataRow[]): number {
    const asked = this.activeRow
    if (asked === undefined) {
      /* At rest the stop follows the window, so Tab lands on a row in view. */
      const first = this.windowing ? this.virtualize.window.first : 0
      return rows.length > 0 ? Math.min(first, rows.length - 1) : -1
    }
    if (asked >= 0 && this.activeKey !== undefined && this.rowKey) {
      const found = rows.findIndex((row, index) => this.rowKeyOf(row, index) === this.activeKey)
      if (found >= 0) {
        return found
      }
    }
    return Math.min(asked, rows.length - 1 + this.tail)
  }

  /**
   * How many cells a row has: the grip, the checkbox and every drawn column.
   *
   * **A count, and not a measure.** Named `width`, it read in a console as the
   * table's size, and a table of three columns and two lead cells was taken
   * for one measured at five pixels (December 11, 2026). The measure is
   * `measuredInlineSize`.
   */
  private get cellCount(): number {
    return this.shownColumns.length + this.lead
  }

  /** Whether each row leads with a grip: `reorderable-rows`, in a table that is not a tree. */
  private get rowGrips(): boolean {
    return this.reorderableRows && !this.childField
  }

  /** The column the checkboxes are in: the first, or the one after the grips. */
  private get selectAt(): number {
    return this.rowGrips ? 1 : 0
  }

  /** How many cells lead each row ahead of the columns: the grips and the checkboxes. */
  private get lead(): number {
    return (this.rowGrips ? 1 : 0) + (this.selectable ? 1 : 0) + (this.hasDetails ? 1 : 0)
  }

  /** Whether the rows can open to a detail: `rowDetail`, in a table with a key and no tree. */
  private get hasDetails(): boolean {
    return this.rowDetail !== undefined && !this.childField && Boolean(this.rowKey)
  }

  /** What a row's detail draws, or nothing for a row that has none. */
  private detailOf(row: DataRow): unknown {
    const detail = this.hasDetails ? this.rowDetail?.(this.shownRow(row)) : undefined
    return isDrawn(detail) ? detail : undefined
  }

  /**
   * Where the rows open to a detail are in the result, in order. Each is a row
   * of its own in the grid, so it moves the `aria-rowindex` of the ones after.
   */
  private get openDetails(): readonly number[] {
    const { expanded, rowDetail } = this
    if (!this.hasDetails || !expanded) {
      return NONE
    }
    const { rows } = this.flat()
    const held = this.heldDetails
    /* Asked for each row drawn, so the keys are read only where they moved. */
    if (held?.rows === rows && held.expanded === expanded && held.rowDetail === rowDetail) {
      return held.at
    }
    const open = this.opened
    const at = rows.flatMap((row, index) =>
      open.has(this.rowKeyOf(row, -1)) && this.detailOf(row) !== undefined ? [index] : [],
    )
    this.heldDetails = { at, expanded, rowDetail, rows }
    return at
  }

  private heldDetails:
    | {
        at: readonly number[]
        expanded: string
        rowDetail: unknown
        rows: readonly DataRow[]
      }
    | undefined

  /** Whether the tab stop is on the open detail of its row, under the row's own cells. */
  private inDetail = false

  /** The two corners of the selected range: where it began, and where it reaches. */
  @state()
  private range:
    | {
        from: CellPoint
        order: string
        /** The rows, where they have no key and a place is all that says which. */
        rows: readonly DataRow[] | undefined
        to: CellPoint
      }
    | undefined = undefined

  /** The columns and rows the page was last told the range covers. */
  private saidCells: { fields: string[]; keys: string[] } = { fields: [], keys: [] }

  /** The cell a drag began in, and nothing while none is under way. */
  private dragged: { column: number; row: number } | undefined

  private endDrag: (() => void) | undefined

  /** Whether cells can be selected here. A `selectable` table selects rows. */
  private get selectsCells(): boolean {
    return this.selectableCells && !this.selectable
  }

  /** What puts the rows and the columns in order, which a range is drawn across. */
  private get cellOrder(): string {
    return [this.placement, this.shownColumns.map((column) => column.field).join(' ')].join(
      '\u0000',
    )
  }

  /** Whether a place holds a value of the data: not a heading, a lead cell, a total, or a detail. */
  private isData(place: { column: number; row: number }): boolean {
    return place.row >= 0 && place.row < this.drawnPage.length && place.column >= this.lead
  }

  /** Where a corner of the range is now, or nothing where its row or its column has gone. */
  private placeAt(
    { column, key }: CellPoint,
    page: readonly DataRow[] = this.drawnPage,
  ): { column: number; row: number } | undefined {
    const row = page.findIndex((one, index) => this.rowKeyOf(one, index) === key)
    const at = this.shownColumns.indexOf(column)
    return row < 0 || at < 0 ? undefined : { column: at + this.lead, row }
  }

  /** The range as the rows and the columns it covers, first and last. */
  private rangedIn(
    page: readonly DataRow[],
  ): { bottom: number; left: number; right: number; top: number } | undefined {
    const { range } = this
    const from = range && this.selectsCells ? this.placeAt(range.from, page) : undefined
    const to = range && this.selectsCells ? this.placeAt(range.to, page) : undefined
    return (
      from &&
      to && {
        bottom: Math.max(from.row, to.row),
        left: Math.min(from.column, to.column),
        right: Math.max(from.column, to.column),
        top: Math.min(from.row, to.row),
      }
    )
  }

  /** The columns and the rows of the range, in the order on screen. */
  private cellsIn(page: readonly DataRow[] = this.drawnPage): {
    columns: HelixHeadlessTableColumn[]
    rows: DataRow[]
    top: number
  } {
    const ranged = this.rangedIn(page)
    return ranged
      ? {
          columns: this.shownColumns.slice(ranged.left - this.lead, ranged.right - this.lead + 1),
          rows: page.slice(ranged.top, ranged.bottom + 1),
          top: ranged.top,
        }
      : { columns: [], rows: [], top: 0 }
  }

  /** Selects the cells between two places, or none, and says so where that changed. */
  private selectCells(
    from?: { column: number; row: number },
    to?: { column: number; row: number },
  ): void {
    const pointAt = (place: { column: number; row: number }): CellPoint | undefined => {
      const column = this.shownColumns[place.column - this.lead]
      const row = this.drawnPage[place.row]
      return column && row ? { column, key: this.rowKeyOf(row, place.row) } : undefined
    }
    const start = from && pointAt(from)
    const end = to && pointAt(to)
    const was = this.range
    if (
      start && end ? was && samePoint(was.from, start) && samePoint(was.to, end) : was === undefined
    ) {
      return
    }
    this.range =
      start && end
        ? {
            from: start,
            order: this.cellOrder,
            rows: this.rowKey ? undefined : this.rows,
            to: end,
          }
        : undefined
    this.sayCells()
  }

  /** The fields and the keys the range covers in a page of rows. */
  private namesIn(page: readonly DataRow[] = this.drawnPage): { fields: string[]; keys: string[] } {
    const { columns, rows, top } = this.cellsIn(page)
    return {
      fields: columns.map((column) => column.field),
      keys: rows.map((row, index) => this.rowKeyOf(row, top + index)),
    }
  }

  private sayCells(): void {
    this.saidCells = this.namesIn()
    this.dispatchEvent(new HelixCellSelectEvent(this.saidCells))
  }

  /**
   * Drops a range whose cells are no longer the ones a reader chose, by a new
   * order or a row gone, and says what a kept one covers where rows came or
   * went between its corners. Read from the page about to be drawn.
   */
  private checkRange(): void {
    const { range } = this
    if (!range) {
      return
    }
    const { page } = this.result
    if (
      range.order !== this.cellOrder ||
      (range.rows && range.rows !== this.rows) ||
      !this.rangedIn(page)
    ) {
      this.range = undefined
      queueMicrotask(() => this.sayCells())
    } else if (!sameList(this.namesIn(page).keys, this.saidCells.keys)) {
      queueMicrotask(() => this.sayCells())
    }
  }

  /**
   * A press on a cell: the start of a drag, or with Shift the far corner.
   *
   * A finger scrolls, so only a mouse and a pen drag, and a press on a control
   * in a cell is the control's.
   */
  private readonly handleCellPress = (event: PointerEvent): void => {
    if (!this.selectsCells || event.button !== 0 || event.pointerType === 'touch') {
      return
    }
    const place = this.placeOf(event)
    const at = event.composedPath()[0]
    if (!place || !this.isData(place) || (at instanceof Node && this.onControl(place, at))) {
      return
    }
    if (event.shiftKey && this.activeRow !== undefined) {
      const from = this.range
        ? this.placeAt(this.range.from)
        : { column: this.currentColumn, row: this.currentRow(this.drawnPage) }
      if (from && this.isData(from)) {
        this.selectCells(from, place)
        return
      }
    }
    this.selectCells()
    this.dragged = { column: place.column, row: place.row }
    const { ownerDocument } = this
    const end = (): void => {
      this.dragged = undefined
      this.endDrag = undefined
      this.partNamed('table')?.style.removeProperty('user-select')
      this.partNamed('table')?.style.removeProperty('-webkit-user-select')
      ownerDocument.removeEventListener('pointerup', end)
      ownerDocument.removeEventListener('pointercancel', end)
    }
    this.endDrag = end
    ownerDocument.addEventListener('pointerup', end)
    ownerDocument.addEventListener('pointercancel', end)
  }

  /** A drag over the cells. It selects words until it reaches a second cell, and cells from there. */
  private readonly handleCellDrag = (event: PointerEvent): void => {
    const { dragged } = this
    /* Let go where the page never heard it, outside the window or in a frame. */
    if (dragged && event.buttons === 0) {
      this.endDrag?.()
      return
    }
    const place = dragged && this.placeOf(event)
    if (!dragged || !place || !this.isData(place)) {
      return
    }
    if (!this.range && place.row === dragged.row && place.column === dragged.column) {
      return
    }
    const table = this.partNamed('table')
    table?.style.setProperty('user-select', 'none')
    table?.style.setProperty('-webkit-user-select', 'none')
    this.ownerDocument.getSelection?.()?.removeAllRanges()
    this.selectCells(dragged, place)
  }

  /** The cell a row's open detail is drawn in. */
  private detailCell(row: number): HTMLElement | null {
    return (
      this.renderRoot.querySelector?.<HTMLElement>(
        `[part~="detail"][data-row="${row}"] > [part="detail-cell"]`,
      ) ?? null
    )
  }

  /** The column holding the tab stop, held to the row's width. */
  private get currentColumn(): number {
    return Math.max(0, Math.min(this.activeColumn, this.cellCount - 1))
  }

  /** The columns declared as children, in the order they are written. */
  get tableColumns(): HelixHeadlessTableColumn[] {
    /* Read during `render`, so it answers what a render may know: nothing on a
       server, whose shim has no tree, and nothing while hydrating what one
       sent. */
    return this.knownChildren.filter(
      (child): child is HelixHeadlessTableColumn =>
        'isTableColumn' in child && child.isTableColumn === true,
    )
  }

  /**
   * The columns in their current order.
   *
   * The ones with a field are put in `order`'s order, those it does not name
   * after them in the order they were written, and a column with no field stays
   * where it was written: it has nothing to be named by.
   */
  get orderedColumns(): HelixHeadlessTableColumn[] {
    const columns = this.arrangeColumns(writtenList(this.order))
    /* While a grip is dragged, the headings follow the pointer. */
    const held = this.columnMoves.held
    if (held?.by !== 'pointer') {
      return columns
    }
    const fields = columns.filter((column) => column.field !== '')
    const shown = fields.filter((column) => column.shown).map((column) => column.field)
    const all = fields.map((column) => column.field)
    return this.arrangeColumns(placeKey(all, shown, held.key, held.to))
  }

  /** The columns put in an order of fields, with the ones it does not name after them. */
  private arrangeColumns(wanted: readonly string[]): HelixHeadlessTableColumn[] {
    const columns = this.tableColumns
    if (wanted.length === 0) {
      return columns
    }
    const rank = new Map(wanted.map((field, place) => [field, place]))
    const moving = columns
      .filter((column) => column.field !== '')
      .sort(
        (a, b) =>
          (rank.get(a.field) ?? Number.POSITIVE_INFINITY) -
          (rank.get(b.field) ?? Number.POSITIVE_INFINITY),
      )
    let next = 0
    return columns.map((column) => (column.field === '' ? column : (moving[next++] ?? column)))
  }

  /**
   * The columns drawn: the arranged ones less any that are hidden.
   *
   * **A hidden column takes no track and draws no cells.** Left in, its
   * heading went and its track and its cell in every row stayed, so the header
   * row came up a heading short, the first cell filled the gap, and every row
   * after it began a column late. It keeps its place in `order` and in the
   * sort, which are by field, so showing it again puts it back where it was.
   */
  private get shownColumns(): HelixHeadlessTableColumn[] {
    return this.pinColumns(
      this.orderedColumns.filter((column) => column.shown && !this.dropped.has(column)),
    )
  }

  /**
   * The columns with the pinned ones moved to their ends: those pinned to the
   * start first and those pinned to the end last, each keeping its order.
   */
  private pinColumns(columns: HelixHeadlessTableColumn[]): HelixHeadlessTableColumn[] {
    const pinned = this.pinnedState
    if (Object.keys(pinned).length === 0) {
      return columns
    }
    const at = (edge: PinEdge) => columns.filter((column) => pinned[column.field] === edge)
    return [...at('start'), ...columns.filter((column) => !pinned[column.field]), ...at('end')]
  }

  /** Which end a column is pinned to, if it is. */
  pinOf(field: string): PinEdge | undefined {
    return this.pinnedState[field]
  }

  /** The table's inline size as last measured, or undefined where nothing has measured it, as on a server. */
  private measuredInlineSize: number | undefined = undefined

  /** The font sizes `em` and `rem` read against, taken with the size. */
  private fontSizes = { em: 16, rem: 16 }

  /** The columns left out at the measured size, for their `min-table-width`. */
  private dropped: ReadonlySet<HelixHeadlessTableColumn> = new Set()

  /** Measures the `table` part as it changes size, in a browser. */
  private sizeObserver: ResizeObserver | undefined = undefined

  /**
   * Works out which columns are left out at the measured size, and says
   * whether that changed.
   *
   * **Asked on every resize, and the table draws again only when the answer
   * changes**, so dragging a window across a hundred pixels costs a render at
   * each minimum it crosses and none between them. Read off the columns in the
   * order on screen, which keeps the first one there where every column would
   * go. A hidden column takes no part, having no room to give back.
   */
  private fit(): boolean {
    const size = this.measuredInlineSize
    const columns = this.orderedColumns.filter((column) => column.shown)
    const next =
      size === undefined || !columns.some((column) => column.minTableWidth !== '')
        ? new Set<HelixHeadlessTableColumn>()
        : droppedAt(
            size,
            columns.map((column) => ({ column, minimum: column.minTableWidth })),
            this.fontSizes,
          )
    const same =
      next.size === this.dropped.size && [...next].every((column) => this.dropped.has(column))
    if (!same) {
      this.dropped = next
    }
    return !same
  }

  private readonly handleSize = (entries: ResizeObserverEntry[]): void => {
    const entry = entries[entries.length - 1]
    if (!entry) {
      return
    }
    this.headings.measure()
    /* **On the next frame, outside the observer's delivery.** Drawn inside it,
       the rows a column takes with it change the part's height while the
       browser is still delivering sizes, which it reports as a resize loop. */
    if (this.takeSize(entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width)) {
      requestAnimationFrame(() => this.requestUpdate())
    }
  }

  /** Tells the open details how wide the box is, which a wide table's columns pass. */
  private sizeDetails(): void {
    if (this.hasDetails && this.measuredInlineSize !== undefined) {
      this.partNamed('table')?.style.setProperty(
        '--data-table-inline-size',
        `${this.measuredInlineSize}px`,
      )
    }
  }

  /** Records a measured inline size and the font sizes read with it, and says whether the columns left out changed. */
  private takeSize(inline: number): boolean {
    this.measuredInlineSize = inline
    this.sizeDetails()
    this.fontSizes = {
      em: Number.parseFloat(getComputedStyle(this).fontSize) || 16,
      rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
    }
    return this.fit()
  }

  /** The fields in the order on screen. */
  private get fields(): string[] {
    return this.orderedColumns.filter((column) => column.field !== '').map((column) => column.field)
  }

  /** The fields of the columns drawn, in the order on screen: what a grip moves among. */
  private get shownFields(): string[] {
    return this.shownColumns.filter((column) => column.field !== '').map((column) => column.field)
  }

  /** The columns reduced to what the ordering needs. */
  private get axes(): Axis[] {
    return this.tableColumns
      .filter((column) => column.field !== '')
      .map((column) => ({ field: column.field, order: (row: DataRow) => column.order(row) }))
  }

  /**
   * The track list: each column's `width`, or its track in `columns`, or the
   * track a column with neither takes.
   *
   * A render that knows no columns, on a server or hydrating what one sent,
   * has `columns` alone, and sends it as it is.
   */
  private get template(): string {
    const declared = this.shownColumns
    const written = this.tableColumns
    const listed = tracksOf(this.columns, written.length)
    const tracks =
      written.length === 0
        ? this.columns
        : declared
            .map(
              (column) =>
                this.widthsState[column.field] ||
                (column.width ? column.track : listed[written.indexOf(column)] || column.track),
            )
            .join(' ')
    /* The grips and the checkboxes take what they need and no more, ahead of
       everything. */
    return tracks
      ? [...Array.from({ length: this.lead }, () => 'max-content'), tracks].join(' ')
      : ''
  }

  /**
   * How many rows this draws before it is worth saying something, and why 2,000.
   *
   * Measured 28 Aug 2026 on a four-column grid, mounting and painting: 100 rows
   * in 10.9ms, 500 in 30.2ms, 2,000 in 83.2ms and **5,000 rows as 20,000 cells
   * in 186ms**. It is linear at roughly 37 microseconds a row, so the 100ms an
   * interaction has to stay inside lands near 2,700 and this sits under it.
   * Sorting stays cheap throughout, 23.7ms at five thousand, so the cost is the
   * cells rather than the work over them.
   */
  private static readonly COMFORTABLE = 2_000

  /** Said once per element, so a table that re-renders does not repeat it. */
  private warnedAboutSize = false

  /**
   * Says so when a table is asked to draw more than it comfortably can.
   *
   * **The component renders every row it is given and defaults to doing so.**
   * `defaultPageSize` is `0`, so `paginated` is false unless a consumer asks,
   * which means the out-of-the-box arrangement is the unbounded one and nothing
   * about it says that a result of any size will simply be drawn.
   *
   * **Windowing was refused here, and is now `windowed`.** The refusal is kept
   * because most of it was right, and because what changed is not that somebody
   * disagreed with it. It rested on four claims: that a third mechanism would
   * fight `paginated` and `mode="server"`; that a grid has rows of different
   * heights; that it needs a sticky header; and that `aria-rowindex` has to keep
   * describing a result the element no longer holds in full.
   *
   * Three stopped being true. `VirtualizeController` learnt to measure each row
   * and place the next by what the one above came to, which is the variable
   * heights. `aria-rowindex` was already result-relative because paging needed
   * it, so a window is a second offset on arithmetic that existed. And the
   * sticky header is one `position: sticky` on the heading cells rather than on
   * `[part="head"]`, which is `display: contents` and generates no box to stick
   * -- that is why it looked hard and is not.
   *
   * The first was avoided rather than answered. `windowed` is not a `mode` and
   * does not exclude `paginated`: it says how much of what we hold gets drawn,
   * where `mode` says where it came from, so there is no third axis to fight the
   * other two. What survives is the cost, which is why windowing is off by
   * default and why this warning still fires for a table that has none of them.
   *
   * Warned once per element, in a browser only: a warning during a server render
   * is one nobody can act on and one that would print per request.
   */
  private warnIfCrowded(drawn: number): void {
    if (
      this.warnedAboutSize ||
      drawn <= HelixHeadlessDataTable.COMFORTABLE ||
      typeof window === 'undefined'
    ) {
      return
    }
    this.warnedAboutSize = true
    reportRuntime({
      kind: 'too-many-rows',
      message:
        `<${this.localName}> is drawing ${drawn} rows at once, which is past the ${HelixHeadlessDataTable.COMFORTABLE} ` +
        'it stays responsive to: every row is rendered, so this costs roughly 37 microseconds each and ' +
        'crosses an interaction budget around 2,700. Set `page-size` to paginate, or `mode="server"` ' +
        'to hand it one page at a time with `total` describing the whole result.',
      tag: this.localName,
    })
  }

  /**
   * The rows to draw, and the counts around them.
   *
   * In `server` mode this element applies nothing: `rows` is already the page,
   * `total` is the result, and both counts come from the consumer. Anything else
   * would be this element filtering a page it was handed, which narrows one
   * screen and calls it a search.
   */
  private get result(): {
    available: number
    matched: number
    page: readonly DataRow[]
    total: number
  } {
    if (this.mode === 'server') {
      const total = Math.max(this.total, this.rows.length)
      const page = this.childField
        ? this.tree().rows
        : this.grouped
          ? this.grouping().rows
          : this.rows
      return { available: page.length, matched: total, page, total }
    }
    if (this.childField || this.grouped) {
      const { rows: inOrder, total } = this.flat()
      const page = window_(inOrder, this.page, this.pageSize)
      if (!this.windowing) {
        this.warnIfCrowded(page.length)
      }
      return { available: page.length, matched: inOrder.length, page, total }
    }
    const { rows: inOrder, total } = this.arrange()
    const page = window_(inOrder, this.page, this.pageSize)
    /* Windowing is the answer to the crowding warning rather than a case of it:
       the result being larger than a table can draw is the reason the window
       exists. */
    if (!this.windowing) {
      this.warnIfCrowded(page.length)
    }
    return { available: page.length, matched: inOrder.length, page, total }
  }

  /** How many pages the result makes, which is at least one even when empty. */
  private get pages(): number {
    const size = this.pageSize
    if (size <= 0) {
      return 1
    }
    return Math.max(1, Math.ceil(this.matched / size))
  }

  /**
   * How many rows match the filter, across every page.
   *
   * With `mode="server"` it is `total`, or the rows held where `total` is lower.
   * Read it after you assign `rows` or `filter`, as the count beside a search
   * field. A tree grid counts the rows open now.
   *
   * Separate from `result` because `pages` needs it and `page` needs `pages`:
   * asking `result` for it would recurse through the clamp in `page`.
   */
  get matched(): number {
    if (this.mode === 'server') {
      return Math.max(this.total, this.rows.length)
    }
    if (this.childField) {
      return this.tree().rows.length
    }
    return this.query.trim() === '' ? this.source.length : this.arrange().rows.length
  }

  /**
   * Emptiness is a fact about the data here, not about slotted children.
   *
   * **The page rather than the window**, which is the difference between the two
   * counts `view` carries and the reason this reads `available`. A windowed
   * table draws a slice, and a slice can be short of the rows that are there:
   * asking whether *this* slice has rows says "nothing matched" about a result
   * that matched plenty.
   *
   * The mixin's own answer counts children with no `slot`, which for this
   * element is the columns. Left in place, a table with columns and no data
   * would call itself full.
   *
   * **`sourceKnown` is the half the mixin was keeping**, and overriding without
   * it is what put "Nothing to show" over eight rows of files on every server
   * render of this family's own preview. `MixinCollection.hasRows` answers true
   * until the rows have been counted for exactly that reason, and a count is
   * what this replaced.
   */
  protected override get hasRows(): boolean {
    return this.result.available > 0 || !this.sourceKnown || this.serving
  }

  /**
   * The rows the page served: the first page, written as `TableRow` children.
   *
   * By tag, because the page may not register `Table`, and an element that is
   * not defined has no `isTableRow` to find it by.
   */
  private get servedRows(): Element[] {
    return this.knownChildren.filter((child) =>
      /^helix-(headless-)?table-row$/.test(child.localName),
    )
  }

  /**
   * Whether this render shows the rows the page served in place of drawing its
   * own.
   *
   * **Until `rows` has held a row, and never after.** A server cannot tell
   * whether the page served any, and a render hydrating what one sent has to
   * render the same, so both show the slot that would hold them. In a browser
   * the rows are shown while `rows` is empty, which is how a framework that
   * renders on a server leaves the property until it hydrates. Once the table
   * has drawn its own rows it stops showing the served ones and never removes
   * them: they are the page's markup, and a framework that rendered them owns
   * them.
   */
  private serves(): boolean {
    if (!this.sourceKnown) {
      return true
    }
    this.drewRows ||= this.rows.length > 0
    return !this.drewRows && this.servedRows.length > 0
  }

  /**
   * Whether this render can tell a result with no rows from one not yet handed
   * over.
   *
   * **Unknown is not empty, which is what an empty state must never say.** The
   * rows are a property, and a property is set by whoever holds the element: a
   * consumer binding it in a template has it on the server, and a consumer
   * assigning it from a script has it only once that script has run, which is
   * after the parse a server's markup ends at. A render that cannot see a
   * document cannot tell the two apart, and a hydrating render must not look,
   * its output having to be the server's.
   *
   * The same shape as `Heatmap.sourceKnown`, asked of a property rather than of
   * a document, and `childrenKnown` is already both halves of the question: a
   * server has no tree and a hydrating render may not read one.
   */
  private get sourceKnown(): boolean {
    return this.childrenKnown
  }

  /**
   * Asks for a different order, and reports whether the request stood.
   *
   * Announced before it is applied, so `preventDefault()` is a refusal and the
   * order does not move, which is what makes a server-side sort expressible: the
   * consumer refuses the local reorder, fetches, and hands back a new set.
   */
  private requestSort(next: string): boolean {
    if (!this.askView(mergeView(this.view, { sort: next }))) {
      return false
    }
    return requestChange({
      apply: (value) => {
        const previous = this.sort
        this.sortState = value
        this.requestUpdate('sort', previous)
        this.dispatchEvent(new HelixSortEvent({ value }))
        this.toldView()
      },
      event: (value) => new HelixBeforeSortEvent({ value }),
      host: this,
      next,
    })
  }

  /**
   * Asks for the columns in a different order, as every field in the new one,
   * with `field` the one that moved.
   */
  private requestOrder(fields: readonly string[], field: string): boolean {
    const detail = (value: string) => {
      const keys = writtenList(value)
      return {
        from: this.fields.indexOf(field),
        key: field,
        keys,
        kind: 'column' as const,
        to: keys.indexOf(field),
        value,
      }
    }
    if (!this.askView(mergeView(this.view, { columns: { order: [...fields] } }))) {
      return false
    }
    return requestChange({
      apply: (value) => {
        const moved = detail(value)
        const previous = this.order
        this.orderState = value
        this.requestUpdate('order', previous)
        this.dispatchEvent(new HelixReorderEvent(moved))
        this.toldView()
      },
      event: (value) => new HelixBeforeReorderEvent(detail(value)),
      host: this,
      next: fields.join(' '),
    })
  }

  /** Asks for a different set of selected rows. */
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
      next: inRowOrder(keys, this.everyKey).join(','),
    })
  }

  /** Whether the `selection` slot takes the toolbar's place: rows are selected, and something is in it. */
  private get selecting(): boolean {
    return (
      this.selectable &&
      this.chosen.size > 0 &&
      this.knownChildren.some((child) => child.getAttribute('slot') === 'selection')
    )
  }

  /**
   * Selects these rows by key, and no others, as a reader's choice does: it
   * asks with `helix-before-select`. An empty list clears the selection, which
   * Clear in a `SelectionBar` does. Returns whether the selection changed.
   */
  selectRows(keys: readonly string[]): boolean {
    const next = new Set(keys)
    if (next.size === this.chosen.size && [...next].every((key) => this.chosen.has(key))) {
      return false
    }
    return this.requestSelected(next)
  }

  /** The keys selected now. */
  private get chosen(): Set<string> {
    return new Set(commaList(this.selected))
  }

  /**
   * A row's identity: its `row-key` field, or its place in the whole result.
   *
   * The place is a fallback that is right only while nothing reorders, and a
   * selection outlives an order, so `selectable` without a `row-key` says so once.
   */
  private keyOf(row: DataRow, place: number): string {
    if (this.rowKey) {
      const value = valueAt(row, this.rowKey)
      return value === undefined || value === null ? String(place) : String(value)
    }
    if (this.selectable && !this.warnedAboutKey && typeof window !== 'undefined') {
      this.warnedAboutKey = true
      reportRuntime({
        kind: 'missing-row-key',
        message: `<${this.localName} selectable> has no \`row-key\`, so it knows each row by its place in the result, and a sort, a filter or new data selects a different row than the one that was chosen. Set \`row-key\` to the field that identifies a row.`,
        tag: this.localName,
      })
    }
    return String(place)
  }

  /**
   * Every key the box in the heading answers for: the whole result in `client`
   * mode, across every page, and the page it was handed in `server` mode, which
   * is all it holds.
   */
  private get everyKey(): string[] {
    const allowed = this.rowSelectable
    if (this.childField) {
      return this.tree().every.flatMap((row, place) =>
        !allowed || allowed(row) ? [this.keyOf(row, place)] : [],
      )
    }
    const rows = this.grouped
      ? this.flat().rows
      : this.mode === 'server'
        ? this.rows
        : this.arrange().rows
    return rows.flatMap((row, place) => (!allowed || allowed(row) ? [this.keyOf(row, place)] : []))
  }

  /** The keys of the rows `rowSelectable` refuses, which no way of selecting reaches. */
  private get lockedKeys(): Set<string> {
    const allowed = this.rowSelectable
    if (!allowed) {
      return new Set()
    }
    const rows = this.mode === 'server' ? this.rows : this.arrange().rows
    return new Set(rows.flatMap((row, place) => (allowed(row) ? [] : [this.keyOf(row, place)])))
  }

  /**
   * Ticks or clears one row, which the checkbox asked for and was refused. With
   * Shift held it selects every row from the one last chosen.
   */
  private readonly toggleRow = (key: string, event: HelixBeforeCheckEvent): void => {
    event.preventDefault()
    const to = this.pageKeys.indexOf(key)
    if (this.shiftPressed && this.anchorKey !== undefined && to >= 0) {
      this.selectRange(to)
      return
    }
    this.chooseRow(key, event.detail.checked)
  }

  /**
   * What a row is known by when it moves: its `row-key`, or its place in
   * `rows`, which is the order `helix-reorder` gives back.
   */
  private moveKeyOf(row: DataRow): string {
    const value = this.rowKey ? valueAt(row, this.rowKey) : undefined
    if (value !== undefined && value !== null) {
      return String(value)
    }
    if (this.rowPlaces?.rows !== this.rows) {
      this.rowPlaces = { places: new Map(this.rows.map((one, at) => [one, at])), rows: this.rows }
    }
    return String(this.rowPlaces.places.get(row) ?? -1)
  }

  /** Each row's place in `rows`, kept while `rows` is the same array, for `moveKeyOf`. */
  private rowPlaces: { places: Map<DataRow, number>; rows: readonly DataRow[] } | undefined

  /**
   * Each drawn row's place in the page by its key, kept while the page is the
   * same array, so a drag asks for a row's box without a search per row.
   */
  private pagePlaces(): Map<string, number> {
    if (this.pageKeyed?.page !== this.drawnPage) {
      this.pageKeyed = {
        page: this.drawnPage,
        places: new Map(this.drawnPage.map((row, at) => [this.moveKeyOf(row), at])),
      }
    }
    return this.pageKeyed.places
  }

  /** What `pagePlaces` keeps. */
  private pageKeyed: { page: readonly DataRow[]; places: Map<string, number> } | undefined

  /** A row's name: its row header's value, or its key where it has none. */
  private rowName(row: DataRow, key: string): string {
    const value = this.headerColumn?.order(row)
    return value === undefined || value === null ? key : String(value)
  }

  /**
   * Asks the page to move a row: `helix-before-reorder`, which can refuse it,
   * then `helix-reorder`, with every key of `rows` in the new order. A row a
   * search hides keeps its place among the rest. Reports whether it stood.
   */
  private requestRowMove({ key, to }: ReorderMove): boolean {
    const all = this.rows.map((row) => this.moveKeyOf(row))
    const keys = placeKey(
      all,
      this.drawnPage.map((row) => this.moveKeyOf(row)),
      key,
      to,
    )
    return requestReorder(this, {
      from: all.indexOf(key),
      key,
      keys,
      kind: 'row',
      to: keys.indexOf(key),
      value: keys.join(','),
    })
  }

  /**
   * Says a step of a move in the live region. Emptied first, so the same
   * words twice are heard twice, and filled a frame later.
   */
  private say(words: string): void {
    this.announced = ''
    this.requestUpdate()
    requestAnimationFrame(() => {
      this.announced = words
      this.requestUpdate()
    })
  }

  /** The keys of the rows on the page, in the order they are drawn. */
  private get pageKeys(): string[] {
    return this.drawnPage.map((row, index) => this.keyOf(row, this.rowIndex(index) - 2))
  }

  /**
   * Selects every row on the page from the one a range runs from to row `to`,
   * keeping what was already selected. With no row to run from, the range is
   * the row the reader is on, `from`, and it becomes the one to run from.
   */
  private selectRange(to: number, from = to): void {
    const keys = this.pageKeys
    const { anchor, anchorKey } = anchorAt(keys, this.anchorKey, from)
    this.anchorKey = anchorKey
    const next = rangeAdd([...this.chosen], keys, anchor, to)
    if (next) {
      const locked = this.lockedKeys
      this.requestSelected(new Set(next.filter((key) => !locked.has(key))))
    }
  }

  /** The words a typed search matches each row by: its row header's value. */
  private get rowWords(): string[] {
    const header = this.headerColumn
    return this.drawnPage.map((row) => {
      const value = header?.order(row)
      return value === undefined || value === null ? '' : String(value)
    })
  }

  /**
   * The column whose cells head their rows: the one marked `row-header`, or
   * the first with a `field`.
   */
  private get headerColumn(): HelixHeadlessTableColumn | undefined {
    const columns = this.shownColumns
    return (
      columns.find((column) => column.rowHeader) ?? columns.find((column) => column.field !== '')
    )
  }

  /** Sends `helix-load-more`, for the button in the `more` row or a scroll near the end. */
  private askForMore(): void {
    this.askedForMore = true
    this.dispatchEvent(new HelixLoadMoreEvent())
  }

  /**
   * Asks for more rows on its own once a reader scrolls a `windowed` table to
   * within one screen of the end, once for each number of rows it holds.
   */
  private askNearEnd(): void {
    if (!this.windowing || !this.loadMore || this.loading) {
      return
    }
    /* Kept by the rows held, which grow with each page whatever the search
       shows of them. */
    if (this.virtualize.endInSight(this.rows.length)) {
      this.askForMore()
    }
  }

  /** Asks for one row to be chosen or let go, and makes it where a range runs from. */
  private chooseRow(key: string, checked: boolean): void {
    if (checked && this.lockedKeys.has(key)) {
      return
    }
    this.anchorKey = key
    const keys = this.chosen
    if (checked) {
      keys.add(key)
    } else {
      keys.delete(key)
    }
    this.requestSelected(keys)
  }

  /** Selects every row, or clears them all where every one already was. */
  private readonly toggleAll = (event: HelixBeforeCheckEvent): void => {
    event.preventDefault()
    this.chooseAll()
  }

  /** Asks for every row, or for none where every one already was. */
  private chooseAll(): void {
    this.requestSelected(new Set(toggleEvery(this.chosen, this.everyKey)))
  }

  /**
   * Moves a column by some places among the ones that move and are drawn.
   *
   * Counted among the drawn ones, so a key moves the heading past one a reader
   * can see: counted among all of them, a step past a hidden column changed the
   * order and nothing on screen. A hidden column keeps its place among the rest.
   */
  private moveColumn(field: string, by: number): boolean {
    const drawn = this.shownFields
    const from = drawn.indexOf(field)
    const past = drawn[from + by]
    if (from < 0 || past === undefined) {
      return false
    }
    /* Beside the heading it moved past, so a hidden column between the two
       stays on the side it was. */
    const fields = this.fields.filter((one) => one !== field)
    fields.splice(fields.indexOf(past) + (by > 0 ? 1 : 0), 0, field)
    return this.requestOrder(fields, field)
  }

  /**
   * Everything a reader can change about how the rows are shown, as one value:
   * the search in `query`, the column `filters`, the `sort`, the `columns`'
   * order, hidden fields, pinned ends and widths, and the `pageSize`.
   *
   * It round-trips as JSON, so a page can keep it in a URL or in storage and
   * set it back. A property only, being an object: `default-view` seeds it
   * from JSON in markup. `sort`, `filter`,
   * `order`, `page-size` and each column's `hidden` are parts of it, and
   * setting one changes the view.
   *
   * A reader's change to any part fires `helix-before-view-change` with the
   * whole view it would leave, before the event for that part. Refuse it to
   * keep the view, fetch the rows from a server, and set `view`, `rows` and
   * `total` yourself. `helix-view-change` follows a change nobody refused.
   * Setting `view` fires neither.
   *
   * Filters on different columns all have to match, and a filter's values
   * are any of. A filter on a field no column declares is left out, and a
   * tree grid filters by its search alone.
   */
  @property({ attribute: false })
  get view(): DataTableView {
    const hidden =
      this.hiddenWanted ??
      this.tableColumns
        .filter((column) => column.field !== '' && !column.shown)
        .map((column) => column.field)
    return {
      columns: {
        hidden: [...hidden],
        order: writtenList(this.order),
        pinned: { ...this.pinnedState },
        widths: { ...this.widthsState },
      },
      filters: this.filtersState.map((filter) => ({ ...filter, values: [...filter.values] })),
      pageSize: this.pageSize,
      query: this.filter,
      sort: this.sort,
    }
  }

  set view(next: DataTableView | PartialView) {
    const previous = this.view
    this.applyView(mergeView(emptyView(), readView(next)))
    this.requestUpdate('view', previous)
  }

  /**
   * Draws only the rows in view, with empty space in place of the rest.
   *
   * **Not a `mode`.** `mode` says where the rows come from and who filtered
   * them; this says how many of the ones we hold get drawn. They are
   * independent: a consumer fetching five thousand rows a chunk at a time wants
   * `mode="server"` and this at once, and folding this into `mode` would be an
   * API that forbids that combination for no reason.
   *
   * **Composes with `paginated` rather than excluding it.** A window over a
   * page is coherent -- the page is the slice of the result, the window is the
   * part of that slice on screen -- and the arithmetic is the same either way,
   * so there is nothing to forbid. Together they suit a table paging at a
   * thousand rows, where the page is a reasonable fetch and a poor render.
   *
   * Off by default. Windowing costs a scroll listener, a measurement per row
   * drawn, and a `block-size` on the scrolling box, and a table of twenty rows
   * should pay none of them.
   *
   * While windowed, the `table` part scrolls on this tier: it carries
   * `data-scroller`, and `core` ships `[data-scroller] { overflow: auto }` into
   * every shadow root. You still need to give it a block size.
   */
  @property({ reflect: true, type: Boolean })
  windowed = false

  /**
   * The rows and columns an export holds, before they are written: the
   * headings, the fields, and each row's values.
   *
   * - `rows`: `filtered`, the rows that pass the search and the filters, in
   *   order, by default; `selected`, the selected rows; or `all`.
   * - `columns`: `visible`, the columns not hidden, by default; or `all`. A
   *   column left out at a narrow width is kept, so a file is the same at any
   *   width. A column with no field has no value and is left out.
   * - `values`: `shown`, what a cell's `cell` reader gives where it is text or
   *   a number, by default; or `raw`, the field's value in the row.
   *
   * In `server` mode the filtered rows are the page the table holds.
   */
  exportData(options: ExportOptions = {}): ExportData {
    const all = options.columns === 'all'
    const raw = options.values === 'raw'
    const columns = this.pinColumns(
      this.orderedColumns.filter((column) => column.field !== '' && (all || column.shown)),
    )
    const which = options.rows ?? 'filtered'
    const rows =
      which === 'all'
        ? this.rows
        : which === 'selected'
          ? this.selectedRows()
          : this.mode === 'server' && !this.childField
            ? this.rows
            : this.flat().rows
    const value = (column: HelixHeadlessTableColumn, row: DataRow): unknown => {
      if (raw) {
        return valueAt(row, column.field)
      }
      const shown = column.read(row)
      return typeof shown === 'string' ||
        typeof shown === 'number' ||
        typeof shown === 'boolean' ||
        shown instanceof Date
        ? shown
        : valueAt(row, column.field)
    }
    return {
      fields: columns.map((column) => column.field),
      headings: columns.map((column) => column.textContent?.trim() || column.field),
      rows: rows.map((row) => columns.map((column) => value(column, row))),
    }
  }

  /**
   * Writes an export as text: CSV by default, or TSV or JSON with `format`.
   * See `exportData` for the rows, columns and values. XLSX is a file and not
   * text, which `download` writes.
   */
  exportRows(options: ExportOptions = {}): string {
    const format = options.format === 'tsv' || options.format === 'json' ? options.format : 'csv'
    return exportText(this.exportData(options), format)
  }

  /**
   * Saves an export as a file, as a reader's Export does.
   *
   * Asks first with `helix-before-export`, which carries the choices, the
   * name of the file and the view. Cancel it to make the file on a server, as
   * a table in `server` mode has to. Then the browser saves the file and
   * `helix-export` follows. `filename` defaults to the table's `label` and
   * the format's extension. XLSX needs `xlsx`. Returns whether the file was
   * made here.
   */
  download(options: ExportOptions & { filename?: string } = {}): boolean {
    const format = options.format ?? 'csv'
    if (format === 'xlsx' && !this.xlsx) {
      return false
    }
    const data = this.exportData(options)
    const name = (this.label || 'table')
      .trim()
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
    const detail = {
      columns: options.columns ?? 'visible',
      count: data.rows.length,
      filename: options.filename ?? `${name || 'table'}.${format}`,
      format,
      rows: options.rows ?? 'filtered',
      values: options.values ?? 'shown',
      view: this.view,
    } as const
    if (!this.dispatchEvent(new HelixBeforeExportEvent(detail))) {
      return false
    }
    if (typeof document !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const body: BlobPart =
        format === 'xlsx' && this.xlsx
          ? (this.xlsx(data) as BlobPart)
          : exportText(data, format === 'xlsx' ? 'csv' : format)
      const url = URL.createObjectURL(new Blob([body], { type: EXPORT_TYPES[format] }))
      const link = document.createElement('a')
      link.href = url
      link.download = detail.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url))
    }
    this.dispatchEvent(new HelixExportEvent(detail))
    return true
  }

  /** The selected rows, in the order of the result. */
  private selectedRows(): readonly DataRow[] {
    const chosen = this.chosen
    if (this.rowKey) {
      return this.flat().rows.filter((row) => chosen.has(this.keyOf(row, -1)))
    }
    return this.flat().rows.filter((row, place) => chosen.has(this.keyOf(row, place)))
  }

  /** Whether the reader has selected text in this cell. */
  private selectedIn(cell: HTMLElement): boolean {
    const selection = this.ownerDocument.getSelection?.()
    if (!selection?.toString()) {
      return false
    }
    /* A selection in a shadow root is given to its own tree only when asked for
       by root, and a browser without `getComposedRanges` says it outside: its
       own `getSelection` on the root is what older Chromium has. */
    const root = this.shadowRoot as (ShadowRoot & { getSelection?: () => Selection | null }) | null
    const composed = selection.getComposedRanges?.({ shadowRoots: root ? [root] : [] })[0]
    const own = root?.getSelection?.() ?? selection
    const range = composed ?? (own.rangeCount > 0 ? own.getRangeAt(0) : undefined)
    if (!range) {
      return false
    }
    const spanned = this.ownerDocument.createRange()
    try {
      spanned.setStart(range.startContainer, range.startOffset)
      spanned.setEnd(range.endContainer, range.endOffset)
      return spanned.intersectsNode(cell)
    } catch {
      return false
    }
  }

  /**
   * Copies to the clipboard: the selected range of cells as TSV, or the
   * selected rows as TSV under their headings, where some are selected, and otherwise the value in the cell that holds
   * focus. Control or Command with C in the grid does this.
   */
  private copyCells(place: { cell: HTMLElement; column: number; row: number }): void {
    let text: string
    const { columns, rows } = this.cellsIn()
    if (columns.length > 0) {
      const values = rows.map((row) => columns.map((column) => this.shownOf(column, row)))
      const none = columns.map(() => '')
      text = exportText({ fields: none, headings: none, rows: values }, 'tsv')
        .split('\r\n')
        .slice(1)
        .join('\r\n')
    } else if (this.chosen.size > 0) {
      text = this.exportRows({ format: 'tsv', rows: 'selected' })
    } else {
      const column = this.shownColumns[place.column - this.lead]
      const row = this.drawnPage[place.row]
      const total = place.row === this.summaryAt
      if (!total && (!column || !row || column.field === '')) {
        return
      }
      const shown =
        total || !column || !row ? (place.cell.textContent ?? '').trim() : this.shownOf(column, row)
      /* Through the TSV writer, so a pasted cell is guarded as a pasted row is. */
      text =
        exportText({ fields: [''], headings: [''], rows: [[shown]] }, 'tsv').split('\r\n')[1] ?? ''
    }
    navigator.clipboard?.writeText(text).catch(() => undefined)
  }

  /** What a cell shows as text, where its reader gives text, and its field's value otherwise. */
  private shownOf(column: HelixHeadlessTableColumn, row: DataRow): unknown {
    const shown = column.read(row)
    return typeof shown === 'string' || typeof shown === 'number' || typeof shown === 'boolean'
      ? shown
      : valueAt(row, column.field)
  }

  /**
   * Returns the result as CSV: every row that matches the filter, in the order
   * and columns shown, under a line of the column headings.
   *
   * **Values, not cells.** A cell may be a template, a badge or a link, so each
   * column gives its field's value, which is what a spreadsheet wants anyway.
   * A column with no field has no value and is left out, and so is a hidden
   * one, which is not on screen. A column dropped for its `min-table-width`
   * is kept, so the file is the same at any window width. In `server` mode
   * this is the page it holds, which is all it can know.
   *
   * **A text value that a spreadsheet would run is quoted as text.** A cell
   * opening with `=`, `+`, `-` or `@` is a formula to a spreadsheet, and a
   * result is often something a reader did not write: those values gain a
   * leading apostrophe, the mark spreadsheets read as "this is text". Numbers are
   * left alone, so a negative one stays a number.
   */
  csv(): string {
    const columns = this.orderedColumns.filter((column) => column.shown && column.field !== '')
    const rows = this.mode === 'server' && !this.childField ? this.rows : this.flat().rows
    const quote = (value: unknown): string => {
      if (value === undefined || value === null) {
        return ''
      }
      let text = String(value)
      if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`
      }
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
    }
    const head = columns.map((column) => quote(column.textContent?.trim() || column.field))
    const body = rows.map((row) => columns.map((column) => quote(valueAt(row, column.field))))
    return [head, ...body].map((line) => line.join(',')).join('\r\n')
  }

  /** Asks for a different query. */
  private requestFilter(next: string): boolean {
    if (!this.askView(mergeView(this.view, { query: next }))) {
      return false
    }
    return requestChange({
      apply: (value) => {
        const previous = this.filter
        this.filterState = value
        this.requestUpdate('filter', previous)
        this.dispatchEvent(new HelixFilterEvent({ value }))
        this.toldView()
      },
      event: (value) => new HelixBeforeFilterEvent({ value }),
      host: this,
      next,
    })
  }

  /** Asks for a different page. */
  private requestPage(next: number): boolean {
    if (next === this.page || next < 1 || next > this.pages) {
      return false
    }
    return requestChange({
      apply: (value) => {
        const previous = this.page
        this.pageState = value
        this.requestUpdate('page', previous)
        this.dispatchEvent(new HelixNavigateEvent({ page: value, value: String(value) }))
      },
      event: (value) => new HelixBeforeNavigateEvent({ value: String(value) }),
      host: this,
      next,
    })
  }

  /**
   * A function that writes an XLSX file, which `@fusion.dev/helix/data-table/xlsx`
   * exports as `toXlsx`. Set it to offer XLSX in `download` and in a bound
   * `TableExport`. It is its own entry, so a table that never writes a
   * spreadsheet does not carry the writer.
   */
  @property({ attribute: false })
  xlsx: ((data: ExportData) => Uint8Array) | undefined = undefined

  /**
   * Asks for a different view, as a reader's change does: `helix-before-view-change`,
   * which can refuse it, then `helix-view-change`. The parts `next` names
   * replace those parts, whole, and the rest stay, so a preset can name only
   * its filters. Returns whether the view changed.
   */
  requestView(next: PartialView): boolean {
    const view = mergeView(this.view, next)
    if (sameView(view, this.view) || !this.askView(view)) {
      return false
    }
    this.applyView(view)
    this.toldView()
    return true
  }

  /** Whether `default-view` has been put in force, which it is once. */
  private viewSeeded = false

  /** The hidden fields a view named before the columns were known, applied once they are. */
  private hiddenWanted: readonly string[] | undefined = undefined

  /** Puts every part of a view in force, firing nothing. */
  private applyView(view: DataTableView): void {
    this.sortState = view.sort
    this.filterState = view.query
    this.orderState = view.columns.order.join(' ')
    this.pageSizeState = view.pageSize
    this.filtersState = view.filters
    this.pinnedState = view.columns.pinned
    this.widthsState = view.columns.widths
    this.hiddenWanted = view.columns.hidden
    this.hideWanted()
  }

  /** Hides and shows the columns as the view asks, once they are known. */
  private hideWanted(): void {
    const wanted = this.hiddenWanted
    const columns = this.tableColumns
    if (!wanted || columns.length === 0) {
      return
    }
    this.hiddenWanted = undefined
    const hidden = new Set(wanted)
    for (const column of columns) {
      if (column.field !== '' && column.shown === hidden.has(column.field)) {
        column.hidden = hidden.has(column.field)
        column.toggleAttribute('hidden', column.hidden)
      }
    }
  }

  /** Asks whether the view may become `next`. */
  private askView(next: DataTableView): boolean {
    return this.dispatchEvent(new HelixBeforeViewChangeEvent({ value: viewJson(next), view: next }))
  }

  /** Says the view changed. */
  private toldView(): void {
    const view = this.view
    this.dispatchEvent(new HelixViewChangeEvent({ value: viewJson(view), view }))
  }

  /** What narrows the rows: the search and the filters, as one text to tell a change by. */
  private get narrowedBy(): string {
    return `${this.filter}\u0000${JSON.stringify(this.filtersState)}`
  }

  /**
   * Every row before the search and the filters narrow them: the rows the
   * table holds, or `total` in `server` mode.
   */
  get everyRowCount(): number {
    return this.everyRow
  }

  /** The fields of the columns left out at the table's width, for their `min-table-width`. */
  get droppedFields(): string[] {
    return this.orderedColumns
      .filter((column) => this.dropped.has(column) && column.field !== '')
      .map((column) => column.field)
  }

  /**
   * How many rows a view would show, counted from the rows the table holds:
   * the view with the parts of `part` laid over it, the way `requestView` lays
   * them. Quick Filters counts each preset with it. Nothing in `server` mode,
   * where the table holds one page, and in a tree grid.
   */
  countView(part: PartialView): number | undefined {
    if (this.mode === 'server' || this.childField) {
      return undefined
    }
    const view = mergeView(this.view, part)
    const needle = view.query.trim().toLocaleLowerCase()
    const columns = this.filterColumns
    const searched = this.searchedColumns ?? this.tableColumns.filter((one) => one.field !== '')
    return this.rows.filter(
      (row) =>
        passesAll(row, view.filters, columns) &&
        (needle === '' ||
          searched.some((one) => textOf(one.order(row)).toLocaleLowerCase().includes(needle))),
    ).length
  }

  /** Every row before the search and the filters narrow them, for "3 of 40 rows". */
  private get everyRow(): number {
    return this.mode === 'server' ? Math.max(this.total, this.rows.length) : this.rows.length
  }

  /** The columns a search reads, where some are marked `searchable`. */
  private get searchedColumns(): HelixHeadlessTableColumn[] | undefined {
    const marked = this.tableColumns.filter((column) => column.searchable && column.field !== '')
    return marked.length > 0 ? marked : undefined
  }

  /**
   * The query the ordering helpers search with: the search itself, or nothing
   * where `searchable` columns were searched already.
   */
  private get query(): string {
    return this.searchedColumns && this.mode !== 'server' && !this.childField ? '' : this.filter
  }

  /**
   * The comparisons a column's filter offers, for its `type`. Your own filter
   * picker can list them.
   */
  operatorsOf(field: string): readonly FilterOperatorInfo[] {
    const column = this.tableColumns.find((one) => one.field === field)
    return operatorsFor(column ? columnTypeOf(column) : 'text')
  }

  /**
   * Every value a column holds, with how many rows hold each, most first.
   *
   * Counted over the rows that pass the search and every other column's
   * filter, so each count is how many rows choosing that value would show. In
   * `server` mode it counts the rows the table holds.
   */
  facetsOf(field: string): Facet[] {
    const column = this.tableColumns.find((one) => one.field === field)
    if (!column) {
      return []
    }
    const others = this.filtersState.filter((filter) => filter.field !== field)
    const columns = this.filterColumns
    const needle = this.filter.trim().toLocaleLowerCase()
    const searched = this.searchedColumns ?? this.tableColumns.filter((one) => one.field !== '')
    const rows =
      this.mode === 'server'
        ? this.rows
        : this.rows.filter(
            (row) =>
              passesAll(row, others, columns) &&
              (needle === '' ||
                searched.some((one) =>
                  textOf(one.order(row)).toLocaleLowerCase().includes(needle),
                )),
          )
    return facetsOf(rows, (row) => column.order(row))
  }

  /** What the filters need of each column with a field, by field. */
  private get filterColumns(): Map<string, FilterColumn> {
    return new Map(
      this.tableColumns
        .filter((column) => column.field !== '')
        .map((column) => [
          column.field,
          {
            field: column.field,
            type: columnTypeOf(column),
            value: (row: DataRow) => column.order(row),
          },
        ]),
    )
  }

  /**
   * The rows that pass the column filters, which the search and the sort
   * then work on. In `server` mode the rows are already the result.
   */
  private get source(): readonly DataRow[] {
    const filters = this.filtersState
    const searched = this.searchedColumns
    const needle = searched ? this.filter.trim().toLocaleLowerCase() : ''
    if ((filters.length === 0 && needle === '') || this.mode === 'server' || this.childField) {
      return this.rows
    }
    const columns = this.filterColumns
    const key = `${JSON.stringify(filters)}\u0000${needle}\u0000${[...columns.values()].map((one) => `${one.field}:${one.type}`).join(',')}`
    if (this.passed?.key === key && this.passed.source === this.rows) {
      return this.passed.value
    }
    const value = this.rows.filter(
      (row) =>
        passesAll(row, filters, columns) &&
        (needle === '' ||
          (searched ?? []).some((column) =>
            textOf(column.order(row)).toLocaleLowerCase().includes(needle),
          )),
    )
    this.passed = { key, source: this.rows, value }
    return value
  }

  /**
   * Filters the rows by a query from your own search field.
   *
   * Public because the query lives above the table in every design that has one,
   * and a consumer wiring their own input needs somewhere to send it. Returns
   * whether the change stood, the same as every other request here.
   */
  search(query: string): boolean {
    return this.requestFilter(query)
  }

  /**
   * Cycles the sort order of one column, as a click on its heading does.
   *
   * Ascending, descending, then the order the rows arrived in. Public for the
   * same reason `search` is: a consumer's own heading UI needs a way to ask.
   *
   * With `add`, the column joins the ones the table sorts by already, turns, and
   * then leaves them, as a press with Shift does under `multiple-sort`.
   */
  toggleSort(field: string, add = false): boolean {
    const { sorts } = this
    if (add) {
      return this.requestSort(formatSorts(cycleAmong(sorts, field)))
    }
    return this.requestSort(format(cycle(sorts.length > 1 ? undefined : sorts[0], field)))
  }

  /** What the table sorts by, the most important first. */
  private get sorts(): Sort[] {
    return parseSorts(this.sort)
  }

  /** A press with Shift on a heading or a cell selects no text on its way to the sort or the range. */
  private readonly keepText = (event: MouseEvent): void => {
    if (!event.shiftKey) {
      return
    }
    const place = this.selectsCells ? this.placeOf(event) : undefined
    const at = event.composedPath()[0]
    /* A control in a cell keeps its own press: Shift in a field selects text. */
    const onCell = place && this.isData(place) && !(at instanceof Node && this.onControl(place, at))
    if (onCell || (this.multipleSort && this.columnFrom(event)?.canSort)) {
      event.preventDefault()
    }
  }

  /**
   * The columns into the header row, everything else into the slot it names.
   *
   * Manual assignment, so a consumer's own markup is never written to.
   */
  private assign(): void {
    const root = this.renderRoot
    if (!root?.querySelector) {
      return
    }
    /* Hydrating a server's root, which routes by name and so cannot reorder by
       assigning: each column is sent to a slot numbered for its place on
       screen, which the header draws in that order once hydration is done, and
       to the one slot the server drew until then. The toolbar and footer
       already name theirs. */
    if (this.assignsByName) {
      const single = root.querySelector('slot[name="columns"]') !== null
      this.orderedColumns.forEach((column, index) => {
        this.route(column, single ? 'columns' : `column-${index + 1}`)
      })
      return
    }
    const head = root.querySelector<HTMLSlotElement>('slot[name="columns"]')
    if (!head?.assign) {
      return
    }
    /* In the order on screen: a manual slot draws what it was given in the order
       it was given, so this moves the headings without touching the markup.

       Every slot goes through `assignSlot`, which leaves one already holding
       what it is given alone. This runs on every update, and a windowed table
       updates as it scrolls: in WebKit an assignment that changed nothing
       stopped the reader's keyboard scroll through the table. */
    /* A column left out for its `min-table-width` is assigned nowhere, so its
       heading draws nothing and is in no tree a screen reader reads. */
    const columns = this.orderedColumns.filter((column) => !this.dropped.has(column))
    assignSlot(head, ...columns)
    /* The rows the page served, while they are shown, into the slot that stands
       in for the drawn rows. Left unassigned after, so they draw nothing. */
    const served = root.querySelector<HTMLSlotElement>('[part="table"] > slot:not([name])')
    if (served) {
      assignSlot(served, ...(this.serving ? this.servedRows : []))
    }
    const rest = [...this.children].filter((child) => !columns.includes(child as never))
    for (const [name, wanted] of [
      ['toolbar', true],
      ['selection', true],
      ['footer', true],
      ['empty', true],
      ['error', true],
      ['loading', true],
    ] as const) {
      const slot = root.querySelector<HTMLSlotElement>(`slot[name="${name}"]`)
      if (slot && wanted) {
        assignSlot(slot, ...rest.filter((child) => child.getAttribute('slot') === name))
      }
    }
  }

  /** The sort last heard, so a render that changed nothing says nothing. */
  private heardSort: string | undefined = undefined

  /** The selection last heard, for the same reason. */
  private heardSelected: string | undefined = undefined

  /** The search last heard, for the same reason. */
  private heardFilter: string | undefined = undefined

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

  /**
   * What the table says after a sort or a change to the chosen rows.
   *
   * **The state changed and nothing said so.** A sort moved `aria-sort` on the
   * heading, and a reader on the heading's button is not told its column's
   * state changed; a chosen row ticked one box, and nothing gave the count. So
   * each is said in the collection's live region, once, after it has happened.
   * Whoever set it, a reader or a consumer answering `helix-before-sort`, since either
   * way the rows under the reader have moved. Not on the first render, which
   * is the table arriving rather than anything changing.
   */
  private news(): string {
    const sort = this.sort
    const selected = this.selectable ? this.selected : ''
    let said = this.announced
    if (this.hasUpdated && sort !== this.heardSort) {
      said =
        this.sorts
          .map(({ direction, field }) => {
            const column = this.tableColumns.find((one) => one.field === field)
            return this.sortSaid(
              column?.textContent?.trim() || field,
              direction === 'asc' ? 'ascending' : 'descending',
            )
          })
          .join('. ') || this.unsortedLabel
    } else if (this.hasUpdated && selected !== this.heardSelected) {
      said = formatWords(this, 'selectedLabel', { count: this.chosen.size })
    } else if (this.hasUpdated && this.narrowedBy !== this.heardFilter) {
      /* A search narrows the rows under a reader who is in the search field,
         so how many it left is said. None left is the empty text, which the
         region says in place of this. */
      const count = this.matched
      said =
        this.resultLabel && count === 1
          ? countLabel(count, this.resultLabel, this.resultsLabel, wordsLocale(this))
          : formatWords(this, 'resultsLabel', { count, total: this.everyRow })
    }
    this.heardSort = sort
    this.heardSelected = selected
    this.heardFilter = this.narrowedBy
    return said
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('defaultView') && this.defaultView && !this.viewSeeded) {
      this.viewSeeded = true
      try {
        this.applyView(mergeView(this.view, readPartialView(JSON.parse(this.defaultView))))
      } catch {
        /* Text that is not JSON seeds nothing. */
      }
    }
    this.hideWanted()
    super.willUpdate(changed)
    this.followRows()
    this.checkHeld()
    this.fit()
    this.hadFocus = this.hasUpdated && this.gridHasFocus()
    this.announced = this.news()
    this.flashing = this.rowNews(changed)
    hostAria(internalsOf(this), {
      label: this.label || 'Table',
      role: this.childField ? 'treegrid' : 'grid',
    })
    internalsOf(this).ariaMultiSelectable = this.selectable || this.selectsCells ? 'true' : null
    this.checkRange()
    /* **Anything that changes which row sits at which index**, and not just a
       new array. Heights are recorded against a position in the drawn set, so a
       sort, a filter, a page or a switch to `server` all leave measurements
       describing rows that have moved out from under them -- and keeping those
       is worse than having none, because the estimate is at least honest about
       not knowing. A sort was the one that made this obvious: same `rows`, every
       index a different row.

       Compared as a signature rather than asked of `changed`, because `filter`,
       `sort`, `page` and `pageSize` are accessors over `@state` backing fields
       and what lands in `changed` depends on which of the two was written. */
    const placement = this.placement
    if (changed.has('rows') || placement !== this.measuredAgainst) {
      this.measuredAgainst = placement
      this.virtualize.forget()
    }
  }

  /**
   * Says on the toolbar and the footer whether anything is in them.
   *
   * **A stylesheet cannot ask.** `[part="toolbar"]:has(> slot:not(:has(*)))` is
   * two faults at once: `:has()` may not be nested inside `:has()`, so the
   * selector fails to parse and the whole rule is discarded; and
   * `slot:not(:has(*))` is as true of a filled slot as of an empty one, because
   * assigned nodes are not a slot's DOM children. Both verified in a browser.
   */
  private markEmpty(): void {
    /* `hidden` beside the `data-empty` mirror: `data-empty` is the hook a sheet
       selects on, and this tier ships none, so an empty region left in the box
       tree would be a gap a consumer cannot close without knowing to look for
       it. Both stay, since `[hidden]` is a UA rule and a sheet setting `display`
       on these parts outranks it. */
    markRegion(this.renderRoot, 'toolbar', this.selecting ? ['selection'] : ['toolbar'])
    /* The footer is not empty while this element is drawing its own pagination
       into it. */
    markRegion(this.renderRoot, 'footer', ['footer'], { occupied: '[part="pagination"]' })
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    internalsOf(this).ariaRowCount =
      this.counts.rows === undefined ? null : String(this.counts.rows)
    internalsOf(this).ariaColCount =
      this.counts.columns === undefined ? null : String(this.counts.columns)
    /* A grouped table's box around the rows has no role to be busy on, so
       the grid says it. */
    internalsOf(this).ariaBusy = this.loading && this.grouped && !this.serving ? 'true' : null
    if (changed.has('cellStyles') && this.shadowRoot) {
      this.ownSheets ??= [...this.shadowRoot.adoptedStyleSheets]
      this.shadowRoot.adoptedStyleSheets = [...this.ownSheets, ...this.cellStyles]
    }
    this.markEmpty()
    this.toggleState('error', this.errorText !== '')
    this.toggleState('empty', !this.loading && !this.hasRows)
    this.toggleState('loading', this.loading)
    this.toggleState('grouped', this.grouped)
    this.assign()
    /* Once, on the render that drew the rows the served ones stood in for. */
    if (this.servedLast && !this.serving) {
      auditServed(
        this,
        this.servedRows,
        [...this.renderRoot.querySelectorAll('[part~="row"]')],
        this.drawnPage.length,
      )
    }
    this.servedLast = this.serving
    this.leaveHidden()
    this.focusEditor()
    this.placePins()
    this.sizeDetails()
    this.markSearch()
    this.announceSort()
    this.quietControls()
    this.placeFocus()
    this.flashRows()
    /* After the rows are in the tree, so the pass that measures them is looking
       at the window this render drew. The controller holds its answer when it
       stops changing, so this settles rather than looping. */
    if (this.windowing) {
      this.virtualize.measure()
    }
    this.askNearEnd()
    for (const wake of this.afterUpdate.splice(0)) {
      wake()
    }
  }

  /**
   * Tells each column which way it is ordered, if it is the one.
   *
   * **The table owns the sort and the column carries the semantics**, which is
   * the only arrangement that can be right: `role="columnheader"` is on the
   * column, so `aria-sort` has to be there too, and the value is a fact about
   * the table's `sort` rather than about any column. Pushed down here rather
   * than pulled up there, because a column asking its parent would have to know
   * what kind of parent it has, and it is slotted into two.
   *
   * In `updated` and after `assign`, so the order announced is the order the
   * rows are already in. Announced before the rows moved is the sort a reader is
   * told about being one they cannot see yet.
   */
  private announceSort(): void {
    const { sorts } = this
    const stop = this.currentRow(this.drawnPage) === -1 ? this.currentColumn : -1
    const offset = this.lead
    const shown = this.shownColumns
    const android = onAndroid()
    for (const column of this.tableColumns) {
      /* Not into a column still hydrating what a server sent, which renders the
         server's markup first: see `whenHydrated`. A column defined after the
         table, as the barrel defines Table after Data Table, upgraded with
         these already written and hydrated to a different header. */
      whenHydrated(column, () => {
        /* Whether a reader may move it, pushed down for the same reason: the order
           is the table's, and the grip is drawn by the column. */
        column.movable = this.reorderable && column.field !== ''
        column.pinned = this.pinnedState[column.field]
        column.pinOffset = this.pinOffsets.get(column.field) ?? 0
        column.menuDrawer = column.field === '' ? undefined : this.drawColumnMenu
        /* A cell of this grid, and its one tab stop when the stop is on it. */
        column.gridCell = true
        column.tabStop = shown.indexOf(column) + offset === stop
        /* The ends of the row, for the reach the styled tier draws past them:
           the first heading only where no checkbox or grip leads it. */
        column.edge = [
          offset === 0 && shown[0] === column ? 'start' : '',
          shown.at(-1) === column ? 'end' : '',
        ]
          .filter(Boolean)
          .join(' ') as typeof column.edge
        const place = column.canSort ? sorts.findIndex((sort) => sort.field === column.field) : -1
        const direction = sorts[place]?.direction
        column.sorted = direction && (direction === 'asc' ? 'ascending' : 'descending')
        column.sortOrder = sorts.length > 1 ? place + 1 : 0
        /* TalkBack reads no `aria-sort`, so on Android the sorted column's button
           says it, as React Aria's column header does. */
        const words = column.sorted
          ? this.sortSaid(column.textContent?.trim() || column.field, column.sorted)
          : ''
        column.sortWords = android ? words : ''
        /* `aria-sort` goes on one heading, so the others say theirs. */
        column.orderWords = column.sortOrder > 1 && !android ? words : ''
        column.menuFacts = column.menu ? this.columnMenuFacts(column) : ''
      })
    }
  }

  /** The columns the menu or `hideColumn` hid, which Show hidden columns brings back. */
  private readonly hiddenByTable = new Set<string>()

  /** The fields in `hiddenByTable` still hidden, since a page can show one itself. */
  private get restorable(): string[] {
    return this.tableColumns
      .filter((column) => !column.shown && this.hiddenByTable.has(column.field))
      .map((column) => column.field)
  }

  /** Everything a column's menu draws from the table, so a change draws it again. */
  private columnMenuFacts(column: HelixHeadlessTableColumn): string {
    return [
      this.shownFields.indexOf(column.field),
      this.shownFields.length,
      this.restorable.length,
      inlineStep(this, 'ArrowLeft'),
      this.sortAscendingLabel,
      this.sortDescendingLabel,
      this.moveLeftLabel,
      this.moveRightLabel,
      this.hideColumnLabel,
      this.showColumnsLabel,
    ].join('|')
  }

  /**
   * Draws a column's menu around the button the column draws.
   *
   * In the column's shadow root and from here, so the menu has its trigger beside
   * it and only a page with a `DataTable` carries the menu's code. Every event a
   * menu sends stops here: `helix-select` from a row is no row selection.
   */
  private readonly drawColumnMenu: ColumnMenuDrawer = (column, button) => {
    const menu = this.tag('menu')
    const item = this.tag('menu-item')
    const divider = this.tag('divider')
    const shown = this.shownFields
    const at = shown.indexOf(column.field)
    const left = inlineStep(this, 'ArrowLeft')
    const row = (
      value: string,
      label: string,
      disabled = false,
      sorted?: boolean,
    ): TemplateResult =>
      html`<${item}
        part="menu-entry"
        exportparts="end: menu-entry-end, item: menu-entry-item, mark: menu-entry-mark, shortcut: menu-entry-shortcut,
          shortcut-kbd: menu-entry-shortcut-kbd, shortcut-key: menu-entry-shortcut-key,
          shortcut-separator: menu-entry-shortcut-separator, start: menu-entry-start, surface: menu-entry-surface"
        value=${value}
        ?disabled=${disabled}
        ?exclusive=${sorted !== undefined}
        .checked=${sorted ?? false}
        >${label}</${item}>`
    const groups = [
      column.canSort
        ? html`${row('ascending', this.sortAscendingLabel, false, column.sorted === 'ascending')}${row(
            'descending',
            this.sortDescendingLabel,
            false,
            column.sorted === 'descending',
          )}`
        : nothing,
      column.movable
        ? html`${row('left', this.moveLeftLabel, shown[at + left] === undefined)}${row(
            'right',
            this.moveRightLabel,
            shown[at - left] === undefined,
          )}`
        : nothing,
      html`${row('hide', this.hideColumnLabel, shown.length <= 1)}${
        this.restorable.length > 0 ? row('restore', this.showColumnsLabel) : nothing
      }`,
    ].filter((group) => group !== nothing)
    return html`<${menu}
      exportparts="back: menu-back, back-mark: menu-back-mark, backdrop: menu-backdrop, empty: menu-empty, grip: menu-grip, header: menu-header, highlight: menu-highlight,
        live: menu-live, loading: menu-loading, search-field: menu-search-field, surface: menu-surface,
        title: menu-title"
      @helix-before-check=${this.keepMenuCheck}
      @helix-before-close=${this.stopMenuEvent}
      @helix-before-open=${this.stopMenuEvent}
      @helix-before-select=${this.stopMenuEvent}
      @helix-select=${(event: HelixSelectEvent) => {
        event.stopPropagation()
        this.chooseInColumnMenu(column, event.detail.value)
      }}
    >
      ${button}${groups.map(
        (group, index) =>
          html`${
            index > 0
              ? html`<${divider} part="menu-divider" exportparts="content: menu-divider-content, line: menu-divider-line"></${divider}>`
              : nothing
          }${group}`,
      )}
    </${menu}>`
  }

  /** A menu's own event, which is no event of this table's. */
  private readonly stopMenuEvent = (event: Event): void => {
    event.stopPropagation()
  }

  /** The two sort rows show the table's sort, so a press never checks one itself. */
  private readonly keepMenuCheck = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
  }

  /**
   * Does what a menu row says.
   *
   * A microtask on, because the menu closes a microtask after `helix-select`
   * and returns focus to the button. Hide then has a focus to move away from the
   * button it removes.
   */
  private chooseInColumnMenu(column: HelixHeadlessTableColumn, value: string): void {
    queueMicrotask(() => {
      const left = inlineStep(this, 'ArrowLeft')
      if (value === 'ascending' || value === 'descending') {
        const { field } = column
        const direction = value === 'ascending' ? 'asc' : 'desc'
        const { sorts } = this
        const held = sorts.find((sort) => sort.field === field)
        const next = !this.multipleSort
          ? [{ direction, field } as const]
          : held?.direction === direction
            ? sorts.filter((sort) => sort !== held)
            : held
              ? sorts.map((sort) => (sort === held ? ({ direction, field } as const) : sort))
              : [...sorts, { direction, field } as const]
        if (formatSorts(next) !== formatSorts(sorts)) {
          this.requestSort(formatSorts(next))
        }
      } else if (value === 'left' || value === 'right') {
        this.moveColumn(column.field, value === 'left' ? left : -left)
      } else if (value === 'restore') {
        for (const field of this.restorable) {
          this.showColumn(field)
        }
      } else if (value === 'hide') {
        const at = this.shownColumns.indexOf(column)
        if (this.hideColumn(column.field)) {
          this.moveTo(-1, this.lead + Math.min(at, this.shownColumns.length - 1))
        }
      }
    })
  }

  /**
   * Hides a column, as Hide column in its menu does.
   *
   * Public for the same reason `toggleSort` is: your own column picker needs a
   * way to ask. Asks with `helix-before-column-toggle`, and keeps the last column
   * showing. Returns whether the column was hidden.
   */
  hideColumn(field: string): boolean {
    return this.requestHidden(field, true)
  }

  /**
   * Shows a hidden column. Asks with `helix-before-column-toggle`, and returns
   * whether the column was shown.
   */
  showColumn(field: string): boolean {
    return this.requestHidden(field, false)
  }

  /** Asks for a column to be hidden or shown. */
  private requestHidden(field: string, hidden: boolean): boolean {
    const column = this.tableColumns.find((one) => one.field === field)
    if (!column || field === '' || column.shown !== hidden) {
      return false
    }
    if (hidden && this.shownFields.length <= 1) {
      return false
    }
    const now = this.view.columns.hidden.filter((one) => one !== field)
    if (
      !this.askView(mergeView(this.view, { columns: { hidden: hidden ? [...now, field] : now } }))
    ) {
      return false
    }
    return requestChange({
      apply: (value) => {
        column.hidden = value
        /* At once, so the view this sends reads the column's new state. */
        column.toggleAttribute('hidden', value)
        if (value) {
          this.hiddenByTable.add(field)
        } else {
          this.hiddenByTable.delete(field)
        }
        this.dispatchEvent(new HelixColumnToggleEvent({ field, hidden: value }))
        this.toldView()
      },
      event: (value) => new HelixBeforeColumnToggleEvent({ field, hidden: value }),
      host: this,
      next: hidden,
    })
  }

  /** Columns arrive from the light DOM, which changes no property here. */
  private readonly handleSlotChange = (): void => {
    this.requestUpdate()
  }

  /**
   * One cell, carrying its column's edge as a fact rather than as a decision.
   *
   * **A fact published rather than a property chosen**, which is what `Table`
   * does with the same attribute: what lining up *means*, a `justify-content`
   * for a value that fits or a `text-align` for one that wraps, belongs to
   * whoever draws the cell. Written here as an inline `text-align` it was this
   * tier choosing, in the tier that ships no CSS, and a consumer could not
   * overrule it either, an inline declaration beating any `::part(cell)` rule
   * they wrote.
   *
   * Only the three edges reach it, `text-align` being a string anybody can write and
   * this being a style attribute: `edgeOf` is that guard, and `Table` holds the
   * same value to the same three.
   */
  private renderCell(
    column: HelixHeadlessTableColumn,
    row: DataRow,
    picked: boolean,
    ranged: boolean | undefined,
    place: number,
    stop: boolean,
    header: boolean,
    id?: string,
  ): TemplateResult {
    const edge = edgeOf(column.textAlign)
    /* The same three words, through the same guard, since both go into CSS. */
    const block = edgeOf(column.verticalAlign)
    /* The depth goes on the row header, which indents, and holds the toggle. */
    const placed = header && this.childField ? this.tree().placed.get(row) : undefined
    const pin = this.pinnedState[column.field]
    const pinnedStart = pin === 'start'
    const pinnedEnd = pin === 'end'
    const editable = this.canEdit(column, row)
    const toggles = editable && column.type === 'boolean'
    const fielded = editable && this.hasField(column)
    const open = editable && this.editing?.row === row && this.editing.field === column.field
    const edit = this.edits.get(row)?.get(column.field)
    const saving = edit?.state === 'saving'
    const unsaved = edit?.state === 'unsaved'
    const message = open ? (this.editing?.message ?? '') : ''
    const shown = this.shownRow(row)
    const style = [
      edge ? `--data-table-cell-align: ${edge}` : '',
      block ? `--data-table-cell-block-align: ${block}` : '',
      placed ? `--data-table-level: ${placed.level}` : '',
      pin ? `--data-table-pin-offset: ${this.pinOffsets.get(column.field) ?? 0}px` : '',
    ]
      .filter(Boolean)
      .join('; ')
    return html`<span
      part="cell${picked ? ' cell-selected' : ''}${ranged ? ' cell-ranged' : ''}${header ? ' cell-header' : ''}${pinnedStart ? ' cell-pinned-start' : ''}${pinnedEnd ? ' cell-pinned-end' : ''}${editable ? ' cell-editable' : ''}${fielded ? ' cell-field' : ''}${toggles ? ' cell-boolean' : ''}${open ? ' cell-editing' : ''}${message ? ' cell-invalid' : ''}${saving ? ' cell-saving' : ''}${unsaved ? ' cell-unsaved' : ''}"
      role=${header ? 'rowheader' : 'gridcell'}
      id=${id ?? nothing}
      aria-selected=${ranged === undefined ? nothing : String(ranged)}
      tabindex=${stop ? '0' : '-1'}
      data-column=${place}
      style=${style || nothing}
      >${placed?.branch ? this.renderToggle(row, placed.open) : nothing}${
        toggles
          ? this.renderBoolean(column, row, shown)
          : fielded || open
            ? this.renderEditor(column, row, message)
            : this.isolated(column.read(shown))
      }${saving ? html`<span part="cell-saving-mark" role="status">${this.savingLabel}</span>` : nothing}${
        message
          ? html`<span part="cell-message" id="edit-message" role="alert">${message}</span>`
          : nothing
      }</span
    >`
  }

  /**
   * A value written as text, isolated in its own direction. **`<bdi>`, so the
   * cell keeps the table's direction and its alignment.** A formatted size,
   * "4.8 MB", is a left to right run in a right to left table, and the
   * bidirectional algorithm drew it "MB 4.8" (round 25); `unicode-bidi:
   * plaintext` on the cell put the words right and moved every value to the
   * wrong edge. A cell a column draws itself is the column's to mark.
   *
   * A number is text on the page too, so it is isolated the same way, and the
   * styled tier fits every value written as text in one box.
   */
  private isolated(value: unknown): unknown {
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint'
      ? html`<bdi>${value}</bdi>`
      : value
  }

  /**
   * Whether the column draws its field at rest: it is the cell, as inline text
   * a click turns into the field's active look. A column with its own `cell`
   * reader or its own `editor` draws what you gave it, and opens the field when
   * a reader starts an edit. A boolean draws its checkbox either way.
   */
  private hasField(column: HelixHeadlessTableColumn): boolean {
    return !column.cell && !column.editor && column.type !== 'boolean'
  }

  /** Every value an enum column holds, most common first, counted once for every cell that asks. */
  private distinctValues(column: HelixHeadlessTableColumn): { label: string; value: string }[] {
    if (this.distinct?.rows !== this.rows) {
      this.distinct = { byField: new Map(), rows: this.rows }
    }
    let held = this.distinct.byField.get(column.field)
    if (!held) {
      held = facetsOf(this.rows, (row) => column.order(row)).map(({ value }) => ({
        label: value,
        value,
      }))
      this.distinct.byField.set(column.field, held)
    }
    return held
  }

  private distinct:
    | { byField: Map<string, { label: string; value: string }[]>; rows: readonly DataRow[] }
    | undefined = undefined

  /** Whether a reader may edit this column's cell in this row. Not in a tree grid. */
  private canEdit(column: HelixHeadlessTableColumn, row: DataRow): boolean {
    return (
      column.editable &&
      column.field !== '' &&
      !this.childField &&
      (column.rowEditable ? column.rowEditable(row) : true)
    )
  }

  /** A row with the edits not yet in `rows` laid over it, as its cells show it. */
  private shownRow(row: DataRow): DataRow {
    const edits = this.edits.get(row)
    if (!edits) {
      return row
    }
    let shown: DataRow = row
    for (const [field, edit] of edits) {
      shown = withValue(shown, field, edit.value)
    }
    return shown
  }

  /** A boolean cell, which toggles in place: a checkbox a press or Space flips. */
  private renderBoolean(
    column: HelixHeadlessTableColumn,
    row: DataRow,
    shown: DataRow,
  ): TemplateResult {
    /* The same checkbox a selectable table's rows use, with its own toggle
       held: the table asks first with `helix-before-cell-commit`, and draws the
       value that comes back. */
    return this.renderCheckbox(
      column.textContent?.trim() || column.field,
      Boolean(valueAt(shown, column.field)),
      false,
      (event) => {
        event.preventDefault()
        this.toggleCell(column, row)
      },
    )
  }

  /**
   * The field for the open cell: the column's own `editor`, or the field its
   * `type` picks, with what is typed so far and the message a rule gave.
   */
  protected renderEditor(column: HelixHeadlessTableColumn, row: DataRow, message: string): unknown {
    const open = this.editing?.row === row && this.editing.field === column.field
    const draft = open ? this.editing?.draft : valueAt(this.shownRow(row), column.field)
    const name = column.textContent?.trim() || column.field
    if (column.editor) {
      return column.editor({
        cancel: () => {
          if (this.isOpen(row, column.field)) {
            this.cancelEdit()
          }
        },
        /* Only into its own cell: a field that answers late, after another cell
           was opened, would write its value there. */
        commit: (value) => {
          if (this.editing && this.isOpen(row, column.field)) {
            this.editing = { ...this.editing, draft: value }
            void this.commitEdit()
          }
        },
        row,
        value: draft,
      })
    }
    /* A reader reaching the field, by a press or a key, opens the cell: it asks
       first, and a refusal puts focus back on the cell. */
    const reach = (event: Event) => {
      if (!this.beginEdit(row, column.field)) {
        ;(event.currentTarget as HTMLElement).parentElement?.focus()
      }
    }
    const take = (event: Event) => {
      if (this.editing && this.isOpen(row, column.field)) {
        this.editing = {
          ...this.editing,
          draft: (event.target as unknown as { value: unknown }).value,
        }
      }
    }
    const described = message ? 'edit-message' : nothing
    const invalid = message ? 'true' : nothing
    if (column.type === 'enum') {
      const select = this.tag('select')
      const items = this.distinctValues(column)
      return html`<${select}
        part="editor"
        exportparts="backdrop: editor-backdrop, feedback: editor-feedback, grip: editor-grip, hint: editor-hint, indicator: editor-indicator, label: editor-label, listbox: editor-listbox, listbox-empty: editor-listbox-empty, listbox-error: editor-listbox-error, listbox-feedback: editor-listbox-feedback, listbox-filter-icon: editor-listbox-filter-icon, listbox-filter-mark: editor-listbox-filter-mark, listbox-hint: editor-listbox-hint, listbox-items: editor-listbox-items, listbox-label: editor-listbox-label, listbox-live: editor-listbox-live, listbox-loading: editor-listbox-loading, listbox-search: editor-listbox-search, listbox-search-field: editor-listbox-search-field, listbox-voice: editor-listbox-voice, listbox-voice-level: editor-listbox-voice-level, listbox-voice-level-canvas: editor-listbox-voice-level-canvas, listbox-voice-listening: editor-listbox-voice-listening, listbox-voice-status: editor-listbox-voice-status, listbox-voice-where: editor-listbox-voice-where, live: editor-live, surface: editor-surface, trigger: editor-trigger, value: editor-value"
        aria-label=${name}
        .items=${items}
        .value=${live(String(draft ?? ''))}
        aria-describedby=${described}
        aria-invalid=${invalid}
        @focusin=${reach}
        @change=${take}
      ></${select}>`
    }
    const tag = this.tag(
      column.type === 'number' ? 'number-input' : column.type === 'date' ? 'date-input' : 'input',
    )
    return html`<${tag}
      part="editor"
      aria-label=${name}
      date-style=${column.type === 'date' ? 'iso' : nothing}
      data-type=${column.type ?? 'text'}
      .value=${live(draft === null || draft === undefined ? '' : String(draft))}
      ?required=${column.required}
      aria-describedby=${described}
      aria-invalid=${invalid}
      @focusin=${reach}
      @input=${take}
      @change=${take}
    ></${tag}>`
  }

  /** The row key a cell event carries. */
  private editKey(row: DataRow): string {
    const place = this.flat().rows.indexOf(row)
    return this.keyOf(row, place < 0 ? -1 : place)
  }

  /** Whether this cell is the one open for an edit. */
  private isOpen(row: DataRow, field: string): boolean {
    const now = this.editing
    return now?.field === field && (now.row === row || now.row === this.standing(row))
  }

  /**
   * The object an edited row is known by now, where the table or the page has
   * replaced it since. Its last one, where it has left `rows`.
   */
  private standing(row: DataRow): DataRow {
    let at = row
    for (let next = this.became.get(at); next; next = this.became.get(at)) {
      if (this.rows.includes(at)) {
        break
      }
      at = next
    }
    return at
  }

  /** The row as `rows` holds it now, or nothing where it holds it no longer. */
  private live(row: DataRow): DataRow | undefined {
    this.followRows()
    const at = this.standing(row)
    return this.rows.includes(at) ? at : undefined
  }

  /** Runs a step whose listeners may replace `rows`, and returns the row as it is after it. */
  private rowAfter(row: DataRow, step: () => void): DataRow | undefined {
    const hold = { row }
    this.holds.add(hold)
    try {
      step()
      this.followRows()
    } finally {
      this.holds.delete(hold)
    }
    return this.live(hold.row)
  }

  /**
   * Finds the row of the open cell and of each edit again, where `rows` was
   * set since. Asked before every step that reads one, because a page may set
   * `rows` between two of them with no render in between.
   *
   * A cell whose row is gone closes. An edit whose row is gone is kept and not
   * written, since the row may come back: a page that clears `rows` while it
   * loads, or a server page turned and turned back.
   */
  private followRows(): void {
    const before = this.followed
    if (before === this.rows) {
      return
    }
    this.followed = this.rows
    const edited = new Set([...this.edits.keys(), ...[...this.holds].map((hold) => hold.row)])
    if (this.editing) {
      edited.add(this.editing.row)
    }
    if (edited.size === 0) {
      return
    }
    const find = rowFollower({
      before,
      now: this.rows,
      rowKey: this.rowKey,
      shared: this.sharedKeys,
    })
    for (const row of edited) {
      const now = find(row)
      if (now === undefined) {
        if (this.editing?.row === row) {
          /* Focus goes to a cell, and what the reader is still typing is let
             go: it would open that cell and replace another row's value. */
          if (this.editorFocused()) {
            this.focusWanted = true
            this.lostAt = performance.now()
          }
          this.editing = undefined
        }
        this.warnUnfollowed()
      } else if (now !== row) {
        this.carry(row, now)
      }
    }
    if (this.editing && this.editorFocused()) {
      this.keepEditorFocus()
    }
  }

  /** Says once that an edit lost its row for want of a `row-key`. */
  private warnUnfollowed(): void {
    if (this.rowKey || this.warnedAboutKey || typeof window === 'undefined') {
      return
    }
    this.warnedAboutKey = true
    reportRuntime({
      kind: 'missing-row-key',
      message: `<${this.localName}> has no \`row-key\`, so when \`rows\` was set again it could not tell which row an edit belongs to, and did not write it. Set \`row-key\` to the field that identifies a row.`,
      tag: this.localName,
    })
  }

  /** Says once that rows with a detail have no `row-key` to be opened by. */
  private warnUnopened(): void {
    if (this.rowKey || this.warnedAboutKey || typeof window === 'undefined') {
      return
    }
    this.warnedAboutKey = true
    reportRuntime({
      kind: 'missing-row-key',
      message: `<${this.localName}> has \`rowDetail\` and no \`row-key\`, so it cannot tell which rows are open. Set \`row-key\` to the field that identifies a row.`,
      tag: this.localName,
    })
  }

  /** Moves the open cell and the edits of a row to the row that replaced it. */
  private carry(from: DataRow, to: DataRow): void {
    const now = this.editing?.row === from ? this.editing : undefined
    const type = this.tableColumns.find((one) => one.field === now?.field)?.type ?? 'text'
    /* A field nobody has typed in shows the new row's value. Left at the old
       one, closing the cell would write it back over what the page just set. */
    const untouched =
      now !== undefined &&
      sameValue(readEdit(now.draft, type), valueAt(this.shownRow(from), now.field))
    this.became.set(from, to)
    this.became.delete(to)
    const fields = this.edits.get(from)
    if (fields) {
      this.edits.delete(from)
      this.edits.set(to, new Map([...(this.edits.get(to) ?? []), ...fields]))
    }
    for (const hold of this.holds) {
      if (hold.row === from) {
        hold.row = to
      }
    }
    if (now) {
      this.editing = {
        ...now,
        draft: untouched ? valueAt(this.shownRow(to), now.field) : now.draft,
        row: to,
      }
    }
  }

  /** Whether focus is in the open cell's field. */
  private editorFocused(): boolean {
    const editor = this.openCell()?.querySelector('[part="editor"]')
    const active = deepActiveElement()
    return Boolean(editor && active && deepContains(editor, active))
  }

  /**
   * Keeps focus and the caret in the open cell's field through the next
   * render, which may move its row: a moved element loses focus, and in a
   * table with no `row-key` another element draws the row.
   */
  private keepEditorFocus(): void {
    this.editFocus ??= 'keep'
    const control = this.openCell()
      ?.querySelector('[part="editor"]')
      ?.shadowRoot?.querySelector('input')
    this.caret =
      control && typeof control.selectionStart === 'number'
        ? { end: control.selectionEnd ?? control.selectionStart, start: control.selectionStart }
        : undefined
  }

  /**
   * Opens a cell for an edit, as Enter, F2, a double click or typing does.
   * Saves another open cell first, and asks with `helix-before-cell-edit`.
   * `typed` starts the field with those characters in place of the value.
   * Returns whether the cell opened.
   */
  editCell(row: DataRow, field: string, typed?: string): boolean {
    const column = this.tableColumns.find((one) => one.field === field)
    const now = this.live(row)
    if (!column || !now || !this.canEdit(column, now) || column.type === 'boolean') {
      return false
    }
    if (this.editing && this.isOpen(now, field)) {
      this.editing = { ...this.editing, draft: typed ?? this.editing.draft }
      this.editFocus = typed === undefined ? 'select' : 'end'
      return true
    }
    if (!this.openEdit(now, field, typed)) {
      return false
    }
    this.editFocus = typed === undefined ? 'select' : 'end'
    return true
  }

  /**
   * Opens the cell a reader reached with a press or a key, as `editCell` does
   * for a call. A cell already open is left as it is, and another open cell is
   * saved first, as leaving it saves it. Returns whether the cell is open.
   */
  private beginEdit(row: DataRow, field: string): boolean {
    if (this.isOpen(row, field)) {
      return true
    }
    const column = this.tableColumns.find((one) => one.field === field)
    const now = this.live(row)
    if (!column || !now || !this.canEdit(column, now)) {
      return false
    }
    const left = this.editing !== undefined
    if (!this.openEdit(now, field)) {
      return false
    }
    /* Saving the other cell may sort this row to another place, away from the
       focus that has just reached it. */
    if (left) {
      this.keepEditorFocus()
    }
    return true
  }

  /** Saves the open cell, asks for this one, and opens it. Returns whether it opened. */
  private openEdit(row: DataRow, field: string, typed?: string): boolean {
    let stays = false
    const now = this.rowAfter(row, () => {
      stays = !this.leaveEdit()
    })
    if (stays || !now) {
      return false
    }
    const value = valueAt(this.shownRow(now), field)
    const detail = { field, key: this.editKey(now), row: now, value }
    let opens = false
    const at = this.rowAfter(now, () => {
      opens = this.dispatchEvent(new HelixBeforeCellEditEvent(detail))
    })
    if (!opens || !at) {
      return false
    }
    this.openDrawn = false
    this.editing = {
      draft: typed ?? valueAt(this.shownRow(at), field),
      field,
      message: '',
      row: at,
    }
    this.dispatchEvent(new HelixCellEditEvent({ ...detail, row: at }))
    return true
  }

  /**
   * Saves the open cell, as leaving it does. Returns whether another may open:
   * not while a rule refuses its value, which would drop what the reader
   * typed, so focus goes back to it with its message.
   */
  private leaveEdit(): boolean {
    if (!this.editing) {
      return true
    }
    void this.commitEdit(0, 0, false)
    if (this.editing && this.openCell()) {
      this.editFocus = 'end'
      return false
    }
    return true
  }

  /**
   * Saves the open cell once it is no longer drawn, such as after a filter
   * that leaves its row out, as leaving it any other way does. A value a rule
   * refuses is dropped, there being no field left to correct it in.
   */
  private leaveHidden(): void {
    if (!this.editing || this.openCell()) {
      this.openDrawn = this.editing !== undefined
      return
    }
    if (this.openDrawn) {
      this.openDrawn = false
      const { field, row } = this.editing
      void this.commitEdit(0, 0, false)
      if (this.isOpen(row, field)) {
        this.editing = undefined
      }
    }
  }

  /** Closes the open cell and puts its old value back, as Escape does. */
  cancelEdit(): void {
    this.followRows()
    const editing = this.editing
    if (!editing) {
      return
    }
    this.editing = undefined
    this.focusCell(editing.row, editing.field, 0, 0)
  }

  /** Moves the grid's tab stop to the cell of a row and a field, by some rows and columns. */
  private focusCell(row: DataRow, field: string, rows: number, columns: number): void {
    /* The page is drawn from the rows before the last render, which `rows` may
       have replaced since. */
    const at = this.drawnPage.findIndex((one) => one === row || this.became.get(one) === row)
    const column = this.shownColumns.findIndex((one) => one.field === field)
    if (at < 0 || column < 0) {
      return
    }
    const last = this.drawnPage.length - 1
    const width = this.cellCount - 1
    this.moveTo(
      Math.max(0, Math.min(last, at + rows)),
      Math.max(0, Math.min(width, column + this.lead + columns)),
    )
  }

  /** The words for the rule a value broke. */
  private problemSaid(problem: EditProblem): string {
    switch (problem.kind) {
      case 'max':
        return formatWords(this, 'maxMessage', { max: problem.max })
      case 'min':
        return formatWords(this, 'minMessage', { min: problem.min })
      case 'number':
        return this.numberMessage
      case 'pattern':
        return this.patternMessage
      default:
        return this.requiredMessage
    }
  }

  /** Holds an edit of a cell that is not in `rows` yet, or takes it away with `undefined`. */
  private holdEdit(row: DataRow, field: string, edit: HeldEdit | undefined): void {
    const fields = this.edits.get(row) ?? new Map<string, HeldEdit>()
    if (edit) {
      fields.set(field, edit)
    } else {
      fields.delete(field)
    }
    if (fields.size > 0) {
      this.edits.set(row, fields)
    } else {
      this.edits.delete(row)
    }
    this.requestUpdate()
  }

  /**
   * Takes a settled edit out from its cell, and leaves `rest` in its place: the
   * edit it was typed over where it was refused, and nothing where it stands.
   */
  private releaseEdit(row: DataRow, field: string, edit: HeldEdit, rest?: HeldEdit): void {
    const top = this.edits.get(row)?.get(field)
    if (top === edit) {
      this.holdEdit(row, field, rest)
      return
    }
    for (let above = top; above; above = above.under) {
      if (above.under === edit) {
        above.under = rest
      }
    }
  }

  /**
   * Saves the open cell, as Enter, Tab or leaving it does, and moves the tab
   * stop by `rows` and `columns`. Checks `required`, `min`, `max`, `pattern`
   * and `validate`, asks with `helix-before-cell-commit`, waits on any check
   * its listener passed to `waitUntil`, then writes the value into a copy of
   * the row in `rows` and fires `helix-cell-commit`. Under `batch-edits` the
   * value is held as an unsaved change. Returns whether the value was saved.
   */
  async commitEdit(rows = 0, columns = 0, refocus = true): Promise<boolean> {
    this.followRows()
    const editing = this.editing
    const column = editing
      ? this.tableColumns.find((one) => one.field === editing.field)
      : undefined
    if (!editing || !column) {
      return false
    }
    const { field, row } = editing
    const type = column.type ?? 'text'
    const value = readEdit(editing.draft, type)
    const previous = valueAt(this.shownRow(row), field)
    if (sameValue(value, previous)) {
      this.editing = undefined
      if (refocus) {
        this.focusCell(row, field, rows, columns)
      }
      return true
    }
    const refuse = (message: string): false => {
      this.editing = { ...editing, message }
      this.editFocus = refocus ? 'end' : undefined
      return false
    }
    const problem = checkEdit(value, type, column)
    if (problem) {
      return refuse(this.problemSaid(problem))
    }
    const checks: CellCheck[] = []
    const own = column.validate?.(value, row)
    if (typeof own === 'string' && own) {
      return refuse(own)
    }
    if (own && typeof (own as PromiseLike<unknown>).then === 'function') {
      checks.push(own as PromiseLike<string | undefined>)
    }
    const detail = {
      field,
      key: this.editKey(row),
      previous,
      row,
      value,
      waitUntil: (check: CellCheck) => {
        checks.push(check)
      },
    }
    if (!this.dispatchEvent(new HelixBeforeCellCommitEvent(detail))) {
      this.cancelEdit()
      return false
    }
    /* The listener may have set `rows`. */
    const now = this.live(row)
    this.editing = undefined
    if (!now) {
      return false
    }
    if (refocus) {
      this.focusCell(now, field, rows, columns)
    }
    /* An edit of this cell still under a check is settled first, so the two are
       written in the order they were made. */
    const under = this.edits.get(now)?.get(field)
    if (under?.done) {
      checks.push(under.done.then(() => undefined))
    }
    if (checks.length === 0) {
      return this.saveEdit(now, field, value)
    }
    const edit: HeldEdit = { state: 'saving', under, value }
    this.holdEdit(now, field, edit)
    const done = this.finishEdit({ checks, edit, field, refocus, row: now })
    edit.done = done
    return done
  }

  /** Waits on the checks of an edit, then saves it, or opens its cell again with the message. */
  private async finishEdit({
    checks,
    edit,
    field,
    refocus,
    row,
  }: {
    checks: CellCheck[]
    edit: HeldEdit
    field: string
    refocus: boolean
    row: DataRow
  }): Promise<boolean> {
    let message: string | undefined
    try {
      message = (await Promise.all(checks)).find(
        (one): one is string => typeof one === 'string' && one !== '',
      )
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }
    if (!message) {
      return this.saveEdit(row, field, edit.value, edit)
    }
    const latest = (): boolean => {
      this.followRows()
      return this.edits.get(this.standing(row))?.get(field) === edit
    }
    /* A reader may be typing in another cell by now. Opening this one would
       drop that, so it keeps its value and opens once the other closes. */
    let waited = false
    while (latest() && this.editing && !this.isOpen(row, field)) {
      waited = true
      await new Promise<void>((resolve) => this.afterUpdate.push(resolve))
    }
    const reopens = latest()
    this.releaseEdit(this.standing(row), field, edit, edit.under)
    const now = this.live(row)
    if (reopens && now) {
      this.openDrawn = false
      this.editing = {
        draft: this.editing ? this.editing.draft : edit.value,
        field,
        message,
        row: now,
      }
      this.editFocus = refocus && !waited ? 'end' : undefined
    }
    return false
  }

  /**
   * Holds a checked value as an unsaved change under `batch-edits`, and writes
   * it otherwise. Returns whether it did, which it does not for a row `rows`
   * no longer holds.
   */
  private saveEdit(row: DataRow, field: string, value: unknown, edit?: HeldEdit): boolean {
    const now = this.live(row)
    const at = now ?? this.standing(row)
    const unsaved: HeldEdit | undefined = this.batchEdits ? { state: 'unsaved', value } : undefined
    if (!now && !this.writesUnheld) {
      if (edit) {
        this.releaseEdit(at, field, edit, edit.under)
      }
      return false
    }
    if (edit) {
      this.releaseEdit(at, field, edit, unsaved)
    } else {
      this.holdEdit(at, field, unsaved)
    }
    if (!unsaved) {
      this.writeEdit(at, field, value)
    }
    return true
  }

  /**
   * Whether an edit is saved for a row that `rows` does not hold. In `server`
   * mode it is a row of another page, which the page writes to its server when
   * `helix-cell-commit` says so. In `client` mode the row was removed.
   */
  private get writesUnheld(): boolean {
    return this.mode === 'server'
  }

  /** Writes a saved value into a copy of its row, and says so. */
  private writeEdit(row: DataRow, field: string, value: unknown): void {
    const next = withValue(row, field, value)
    const key = this.editKey(row)
    const previous = valueAt(row, field)
    this.ownRows.add(next)
    this.rows = this.rows.map((one) => (one === row ? next : one))
    this.followed = this.rows
    this.carry(row, next)
    this.dispatchEvent(
      new HelixCellCommitEvent({
        field,
        key,
        previous,
        row: next,
        value,
        waitUntil: () => undefined,
      }),
    )
  }

  /** Flips a boolean cell, asking with `helix-before-cell-commit` as an edit does. */
  private toggleCell(column: HelixHeadlessTableColumn, row: DataRow): void {
    if (!this.canEdit(column, row)) {
      return
    }
    let stays = false
    const now = this.rowAfter(row, () => {
      stays = !this.isOpen(row, column.field) && !this.leaveEdit()
    })
    if (stays || !now) {
      return
    }
    const value = !valueAt(this.shownRow(now), column.field)
    this.editing = { draft: value, field: column.field, message: '', row: now }
    void this.commitEdit()
  }

  /** Every change held unsaved for a row that can be saved now. */
  private get unsaved(): { edit: HeldEdit; field: string; row: DataRow }[] {
    if (this.edits.size === 0) {
      return []
    }
    this.followRows()
    const rows = this.writesUnheld ? undefined : new Set(this.rows)
    return [...this.edits]
      .filter(([row]) => !rows || rows.has(row))
      .flatMap(([row, fields]) =>
        [...fields]
          .filter(([, edit]) => edit.state === 'unsaved')
          .map(([field, edit]) => ({ edit, field, row })),
      )
  }

  /** How many changes are held unsaved, under `batch-edits`. */
  get unsavedCount(): number {
    return this.unsaved.length
  }

  /** Writes every unsaved change into `rows`, as the bar's Save does, under `batch-edits`. */
  saveEdits(): void {
    for (const { edit, field, row } of this.unsaved) {
      /* Found again for each, since the one before replaced its row and its
         listener may have set `rows` or discarded the rest. */
      const now = this.live(row) ?? this.standing(row)
      if (this.edits.get(now)?.get(field) !== edit) {
        continue
      }
      if (!this.writesUnheld && !this.rows.includes(now)) {
        continue
      }
      this.holdEdit(now, field, undefined)
      this.writeEdit(now, field, edit.value)
    }
  }

  /** Drops every unsaved change, as the bar's Discard does, under `batch-edits`. */
  discardEdits(): void {
    for (const [row, fields] of [...this.edits]) {
      for (const [field, edit] of [...fields]) {
        if (edit.state === 'unsaved') {
          this.holdEdit(row, field, undefined)
        } else if (edit.under?.state === 'unsaved') {
          edit.under = undefined
        }
      }
    }
  }

  /** The bar that saves or discards every unsaved change, under `batch-edits`. */
  private renderEdits(): TemplateResult | typeof nothing {
    const count = this.unsavedCount
    if (!this.batchEdits || count === 0) {
      return nothing
    }
    return html`<div part="edits">
      <span part="edits-count">${formatWords(this, 'unsavedLabel', { count })}</span>
      <button part="edits-save" type="button" @click=${() => this.saveEdits()}>${this.saveEditsLabel}</button>
      <button part="edits-discard" type="button" @click=${() => this.discardEdits()}>${this.discardEditsLabel}</button>
    </div>`
  }

  /** The keys of an open cell's field: Enter and Tab save and move, Escape puts the value back. */
  private handleEditKey(event: KeyboardEvent): boolean {
    if (!this.editing || !this.partIn(event, 'editor') || event.defaultPrevented) {
      return false
    }
    /* An input method's own Enter ends a word, and saves nothing. */
    if (composing(event)) {
      return true
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.cancelEdit()
      return true
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      if (!event.repeat) {
        void this.commitEdit(1, 0)
      }
      return true
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      void this.commitEdit(0, event.shiftKey ? -1 : 1)
      return true
    }
    return true
  }

  /**
   * Whether a key is the rest of what a reader was typing in a cell whose row
   * went away: a character or Enter with no pause of a second before it.
   */
  private typesOn(event: KeyboardEvent): boolean {
    if (this.lostAt === undefined) {
      return false
    }
    const now = performance.now()
    if (now - this.lostAt < 1000 && (typesCharacter(event) || event.key === 'Enter')) {
      this.lostAt = now
      return true
    }
    this.lostAt = undefined
    return false
  }

  /** The keys on an editable cell that open it, or flip a boolean. */
  private handleEditableKey(event: KeyboardEvent, place: { column: number; row: number }): boolean {
    const column = this.shownColumns[place.column - this.lead]
    const row = this.drawnPage[place.row]
    if (
      !column ||
      !row ||
      !this.canEdit(column, row) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return false
    }
    if (column.type === 'boolean') {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (!event.repeat) {
          this.toggleCell(column, row)
        }
        return true
      }
      return false
    }
    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault()
      return event.repeat || this.editCell(row, column.field)
    }
    if (typesCharacter(event) && event.key !== ' ') {
      event.preventDefault()
      return this.editCell(row, column.field, event.key)
    }
    return false
  }

  /** A double click on an editable cell opens it, and a single click does under `edit-on="click"`. */
  private readonly handleDoubleClick = (event: MouseEvent): void => {
    if (this.editOn === 'double-click') {
      this.openFromPress(event)
    }
  }

  private readonly handleEditClick = (event: MouseEvent): void => {
    if (event.detail > 1 || event.shiftKey || event.ctrlKey || event.metaKey) {
      return
    }
    /* A cell that is its field opens on one press whatever `edit-on` says:
       the press is on the field. */
    if (this.editOn === 'click' || this.partIn(event, 'editor')) {
      this.openFromPress(event)
    }
  }

  /** Opens the editable cell a press landed on, unless it landed on a control inside the cell. */
  private openFromPress(event: MouseEvent): void {
    const target = event.composedPath()[0]
    if (target instanceof HTMLElement && target.closest('a, button, input, select, textarea')) {
      return
    }
    const place = this.placeOf(event)
    const column = place ? this.shownColumns[place.column - this.lead] : undefined
    const row = place ? this.drawnPage[place.row] : undefined
    /* A press inside a field's box but beside its words opens the cell too:
       a field at rest is as wide as its value, and the rest of its box is
       still the cell. A press on the words is the field's own. */
    const open = this.editing?.row === row && this.editing?.field === column?.field
    if (column && row && !open) {
      this.editCell(row, column.field)
    }
  }

  /** Focus leaving an open cell saves it, as leaving a spreadsheet's cell does. */
  private readonly handleEditFocusOut = (): void => {
    const editing = this.editing
    if (!editing) {
      return
    }
    setTimeout(() => {
      const active = deepActiveElement()
      const cell = this.openCell()
      if (this.editing === editing && !(active && cell && deepContains(cell, active))) {
        void this.commitEdit(0, 0, false)
      }
    })
  }

  /** The cell open for an edit, once it is drawn. */
  private openCell(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>('[part~="cell-editing"]')
  }

  /** Puts focus in the open cell's field once it is drawn. */
  private focusEditor(): void {
    const how = this.editFocus
    const editor = this.openCell()?.querySelector<HTMLElement>('[part="editor"]')
    if (!how || !editor) {
      return
    }
    this.editFocus = undefined
    const caret = this.caret
    this.caret = undefined
    if (how === 'keep' && this.editorFocused()) {
      return
    }
    /* After the field has drawn its own input, which a field arriving with the
       cell has not yet: focus sent to it before then has nothing to land on. */
    const ready =
      (editor as { updateComplete?: Promise<unknown> }).updateComplete ?? Promise.resolve()
    void ready.then(() => {
      if (this.openCell()?.querySelector('[part="editor"]') !== editor) {
        return
      }
      editor.focus()
      const control = editor.shadowRoot?.querySelector('input')
      if (control) {
        const end = control.value.length
        if (how === 'keep') {
          if (caret) {
            control.setSelectionRange?.(caret.start, caret.end)
          }
        } else if (how === 'select') {
          control.select()
        } else {
          control.setSelectionRange?.(end, end)
        }
      }
    })
  }

  /**
   * The mark a pointer opens or closes a row of a tree grid by.
   *
   * **Hidden from assistive technology, and no button.** The row says whether
   * it is open with `aria-expanded`, and Right and Left open and close it. A
   * button in the row header put its own name, "Expand src", into the name of
   * the header that names the row.
   */
  private renderToggle(row: DataRow, open: boolean): TemplateResult {
    return html`<span
      part="toggle${open ? ' toggle-open' : ''}"
      aria-hidden="true"
      @click=${() => this.toggleOpen(row, !open)}
    ><svg part="toggle-mark" ?data-shut=${!open} fill="currentColor" viewBox=${caretDown.viewBox}>${unsafeSVG(caretDown.content)}</svg></span>`
  }

  /**
   * Opens or closes a row of a tree grid, and says so with `helix-expand`.
   * Nothing moves where it is that way already.
   */
  private toggleOpen(row: DataRow, open: boolean): boolean {
    const next = toggledOpen(this.expanded, this.rowKeyOf(row, -1), open, this.everyKey)
    if (next === undefined) {
      return false
    }
    return requestChange({
      apply: (value) => {
        this.expanded = value
        this.dispatchEvent(new HelixExpandEvent({ value }))
      },
      event: (value) => new HelixBeforeExpandEvent({ value }),
      host: this,
      next,
    })
  }

  /** The cell that leads a row with the button that opens its detail, empty where it has none. */
  private renderExpand(
    row: DataRow,
    name: string,
    open: boolean | undefined,
    stop: boolean,
  ): TemplateResult {
    return html`<span
      part="expand"
      role="gridcell"
      tabindex=${stop ? '0' : '-1'}
      data-column=${this.lead - 1}
      >${
        open === undefined
          ? nothing
          : html`<button
              part="expand-button"
              type="button"
              tabindex="-1"
              aria-expanded=${String(open)}
              aria-label=${formatWords(this, 'expandRowLabel', { row: name })}
              @click=${() => this.toggleOpen(row, !open)}
            ><svg aria-hidden="true" data-mirror ?data-open=${open} fill="currentColor" part="expand-mark" viewBox=${caretRight.viewBox}>${unsafeSVG(caretRight.content)}</svg></button>`
      }</span>`
  }

  /** The heading over the buttons that open a row's detail, named by `expand-column-label`. */
  private renderExpandHead(stop: boolean): TemplateResult {
    return html`<span
      part="expand-head"
      role="columnheader"
      tabindex=${stop ? '0' : '-1'}
      aria-label=${this.expandColumnLabel}
      data-column=${this.lead - 1}
    ></span>`
  }

  /**
   * A checkbox, named for what it chooses, whose change the table takes.
   *
   * Refused and re-asked rather than left to tick itself: the selection is the
   * table's, so the box only ever shows what `selected` says.
   */
  private renderCheckbox(
    name: string,
    checked: boolean,
    indeterminate: boolean,
    toggle: (event: HelixBeforeCheckEvent) => void,
  ): TemplateResult {
    const checkbox = this.tag('checkbox')
    return html`<${checkbox}
      part="checkbox"
      exportparts="box: checkbox-box, control: checkbox-control, feedback: checkbox-feedback,
        field: checkbox-field, hint: checkbox-hint, label: checkbox-label, mark: checkbox-mark,
        mark-checked: checkbox-mark-checked, mark-dash: checkbox-mark-dash,
        mark-indeterminate: checkbox-mark-indeterminate"
      aria-label=${name}
      tabindex="-1"
      .checked=${checked}
      .indeterminate=${indeterminate}
      @helix-before-check=${toggle}
    ></${checkbox}>`
  }

  private renderRows(
    rows: readonly { index: number; row: DataRow }[],
    page: readonly DataRow[],
  ): TemplateResult {
    const columns = this.shownColumns
    /* Keyed, so a sort moves a row's element rather than rewriting every cell
       in place: focus inside a cell survives and a transition stays attached to
       the row it belongs to. The index is the fallback and is correct only
       while nothing reorders, which is why `row-key` is worth setting.

       Keyed by the row's place in the page, which a window does not change:
       keyed by its place in the window, every window would key its first row
       `0` and hand a scroll the element belonging to a row it has just left. */
    const chosen = this.selectable ? this.chosen : undefined
    const named = this.headerColumn
    const stopRow = this.currentRow(page)
    const stopColumn = this.currentColumn
    const offset = this.lead
    const grips = this.rowGrips
    const opened = this.hasDetails ? this.opened : new Set<string>()
    const ranges = this.selectsCells
    const ranged = this.rangedIn(page)
    if (this.rowDetail && !this.childField) {
      this.warnUnopened()
    }
    const held = grips ? this.rowMoves.held : undefined
    const mark = held ? this.rowMoves.mark : undefined
    const still = grips && (this.sorts.length > 0 || this.grouped)
    /* **The last row is named here, where the page is known.** The styled tier
       found it with `:last-of-type`, a structural pseudo-class that restyles
       every sibling when one row comes or goes: clearing ten thousand rows took
       2.16 s styled against 1.09 s headless, measured October 10, 2026. Nothing
       is named under `windowed`, whose spacer follows the rows, or above the
       load-more row, which is where `:last-of-type` matched no row either. */
    const last = this.windowing || this.moreDrawn ? -1 : page.length - 1
    const line = ({ index, row }: { index: number; row: DataRow }): TemplateResult => {
      const key = chosen ? this.keyOf(row, this.rowIndex(index) - 2) : ''
      const picked = chosen?.has(key) ?? false
      /* A row `rowSelectable` refuses keeps its cell, so the columns line up, with no box in it. */
      const lockedRow =
        chosen !== undefined && this.rowSelectable !== undefined && !this.rowSelectable(row)
      const placed = this.childField ? this.tree().placed.get(row) : undefined
      const detail = this.detailOf(row)
      const open = detail === undefined ? undefined : opened.has(this.rowKeyOf(row, -1))
      const inDetail = index === stopRow && this.inDetail && open === true
      const stop = (place: number): boolean =>
        index === stopRow && place === stopColumn && !inDetail
      /* Selected is said on the row for the accessibility tree and on each of
           its cells for a stylesheet: the row is `display: contents`, so the
           cells are what a selection is painted on, and nothing outside can
           reach a cell by the row it sits in. */
      const moveKey = grips ? this.moveKeyOf(row) : ''
      const marked = mark?.key === moveKey ? mark.edge : undefined
      /* The row is named by its row header, as React Aria's rows are. Named
           by its content, it was every cell's words, the checkbox's "Select
           Alpha" first. */
      const header = named ? `row-header-${index}` : undefined
      return html`<div
          part="row${index === last ? ' row-last' : ''}${open ? ' row-open' : ''}${held?.key === moveKey ? ' row-dragging' : ''}${marked === 'before' ? ' row-drop-before' : ''}${marked === 'after' ? ' row-drop-after' : ''}${this.rowPartsOf(row, index)}"
          role="row"
          aria-rowindex=${this.rowIndexSaid(index)}
          aria-labelledby=${header ?? nothing}
          aria-selected=${chosen ? String(picked) : nothing}
          aria-level=${placed ? placed.level : nothing}
          aria-posinset=${placed ? placed.position : nothing}
          aria-setsize=${placed ? placed.siblings : nothing}
          aria-expanded=${placed?.branch ? String(placed.open) : nothing}
          data-index=${this.windowing ? index : nothing}
          data-row=${index}
        >
          ${grips ? this.renderGrip(this.rowName(row, moveKey), stop(0), still) : nothing}${
            chosen && lockedRow
              ? html`<span part="select" role="gridcell" data-column=${this.selectAt}></span>`
              : chosen
                ? html`<span
                  part="select${picked ? ' select-selected' : ''}"
                  role="gridcell"
                  tabindex=${stop(this.selectAt) ? '0' : '-1'}
                  data-column=${this.selectAt}
                  >${this.renderCheckbox(
                    formatWords(this, 'selectRowLabel', { row: this.rowName(row, key) }),
                    picked,
                    false,
                    (event) => this.toggleRow(key, event),
                  )}</span
                >`
                : nothing
          }${
            this.hasDetails
              ? this.renderExpand(row, this.rowName(row, String(index + 1)), open, stop(offset - 1))
              : nothing
          }${columns.map((column, place) =>
            this.renderCell(
              column,
              row,
              picked,
              ranges
                ? ranged !== undefined &&
                    index >= ranged.top &&
                    index <= ranged.bottom &&
                    place + offset >= ranged.left &&
                    place + offset <= ranged.right
                : undefined,
              place + offset,
              stop(place + offset),
              column === named,
              column === named ? header : undefined,
            ),
          )}
        </div>${
          open
            ? html`<div
                part="detail${index === last ? ' detail-last' : ''}"
                role="row"
                aria-rowindex=${this.rowIndexSaid(index) + 1}
                data-index=${this.windowing ? index : nothing}
                data-row=${index}
              ><div
                part="detail-cell"
                role="gridcell"
                aria-colspan=${this.cellCount}
                tabindex=${inDetail ? '0' : '-1'}
                data-column="0"
              >${detail}</div></div>`
            : nothing
        }`
    }
    const key = ({ index, row }: { index: number; row: DataRow }): string =>
      this.rowKeyOf(row, index)
    if (!this.grouped) {
      return html`${repeat(rows, key, line)}`
    }
    return html`${repeat(
      this.groupsOf(rows),
      (group) => group.band.key,
      (group) => this.renderGroup(group, line, key),
    )}`
  }

  /**
   * The drawn rows split by the group each falls in, in order, each with its
   * group's band and its place among the groups.
   */
  private groupsOf(
    rows: readonly { index: number; row: DataRow }[],
  ): { band: Band; place: number; rows: { index: number; row: DataRow }[] }[] {
    const { bands } = this.grouping()
    const offset = this.groupOffset
    const out: { band: Band; place: number; rows: { index: number; row: DataRow }[] }[] = []
    for (const entry of rows) {
      const band = bandAt(bands, offset + entry.index)
      if (!band) {
        continue
      }
      const open = out[out.length - 1]
      if (open?.band === band) {
        open.rows.push(entry)
      } else {
        out.push({ band, place: bands.indexOf(band), rows: [entry] })
      }
    }
    return out
  }

  /**
   * One group: a `rowgroup` named by its band, the band, and its rows.
   *
   * **The band is a row of one header cell across every column**, as a
   * `<th scope="rowgroup" colspan>` is in a table, and it names the rowgroup,
   * so a screen reader can say the group with its rows. It takes no focus:
   * the arrow keys move from the last row of one group to the first row of
   * the next, and the band holds nothing to work.
   */
  private renderGroup(
    group: { band: Band; place: number; rows: { index: number; row: DataRow }[] },
    line: (entry: { index: number; row: DataRow }) => TemplateResult,
    key: (entry: { index: number; row: DataRow }) => string,
  ): TemplateResult {
    const { band, place } = group
    const id = `band-${place}`
    const summed = this.summaryOf(
      this.grouping().rows.slice(band.start, band.start + band.count),
      band.key,
    )
    const lead = summed ? this.summaryLead : undefined
    const first = lead?.value ? summed?.get(lead.value) : undefined
    /* An answer inside the name's cell is no part of the group's name. */
    const named = isDrawn(first)
    return html`<div part="group" role="rowgroup" aria-labelledby=${named ? `${id}-name ${id}-count` : id}>
      <div
        part="band"
        role="row"
        aria-rowindex=${this.rowIndexSaid(band.start - this.groupOffset) - 1}
      ><span
          part="band-cell"
          role="rowheader"
          id=${id}
          aria-colspan=${lead?.cells ?? this.cellCount}
          data-pin=${lead?.pinned ? 'start' : nothing}
          ?data-indented=${lead?.indented}
          style=${lead?.style ?? nothing}
          ><span part="band-name" id=${named ? `${id}-name` : nothing}>${band.label}</span> <span part="band-count" id=${named ? `${id}-count` : nothing}>${formatWords(
            this,
            'groupCountLabel',
            { count: band.count },
          )}</span>${named ? html`<span part="summary-value">${this.isolated(first)}</span>` : nothing}</span
        >${lead && summed ? this.renderSummaries('band-summary', summed, lead) : nothing}</div>
      ${repeat(group.rows, key, line)}
    </div>`
  }

  /**
   * Whether a column has an answer to give: its `summary` is a function, or
   * names a sum the table can work out. In `server` mode, and while more rows
   * wait behind `load-more`, it holds a part of the result, and a part's sum
   * under the word Total is wrong, so there a name draws nothing.
   */
  private sums(column: HelixHeadlessTableColumn): boolean {
    return (
      typeof column.summary === 'function' ||
      (Boolean(column.summary) && this.mode !== 'server' && !this.loadMore)
    )
  }

  /** The table's own sums, kept while `windowed`, which renders on every scroll. */
  private readonly keptSums = new WeakMap<
    readonly DataRow[],
    Map<HelixHeadlessTableColumn, { by: string; compare: unknown; sums: Summary }>
  >()

  private sumsOf(
    column: HelixHeadlessTableColumn,
    rows: readonly DataRow[],
    group: string | undefined,
  ): Summary {
    const read = (row: DataRow): unknown => column.order(this.shownRow(row))
    if (!this.windowing || this.edits.size > 0) {
      return new Summary(rows, group, read)
    }
    const { compare, field: by } = column
    const held = this.keptSums.get(rows) ?? new Map()
    this.keptSums.set(rows, held)
    const kept = held.get(column)
    if (kept?.by === by && kept.compare === compare) {
      return kept.sums
    }
    const sums = new Summary(rows, group, read)
    held.set(column, { by, compare, sums })
    return sums
  }

  /** What each column says about these rows, or nothing where none says anything. */
  private summaryOf(
    rows: readonly DataRow[],
    group?: string,
  ): Map<HelixHeadlessTableColumn, unknown> | undefined {
    const said = new Map<HelixHeadlessTableColumn, unknown>()
    for (const column of this.shownColumns) {
      if (this.sums(column)) {
        const value = column.summarize(this.sumsOf(column, rows, group))
        if (isDrawn(value)) {
          said.set(column, value)
        }
      }
    }
    return said.size > 0 ? said : undefined
  }

  /**
   * How the name's cell is laid out, in a band and in the summary row alike, so
   * the answers line up down the table: how many cells it covers, whether it
   * stays with the columns pinned to the start, and the first column, where
   * that one's answer shares the cell.
   *
   * It covers the columns before the first that adds up, and stops at the
   * pinned ones, since past them it would lie over what scrolls. The cells
   * before the first column scroll away, so beside pinned columns the name
   * starts after them, and the cell slides out by their width.
   */
  private get summaryLead(): {
    cells: number
    columns: number
    indented: boolean
    pinned: boolean
    style: string
    value: HelixHeadlessTableColumn | undefined
  } {
    const shown = this.shownColumns
    const first = shown.findIndex((column) => this.sums(column))
    const pins = shown.filter((column) => this.pinnedState[column.field] === 'start').length
    const columns = Math.max(1, pins > 0 ? Math.min(first, pins) : first)
    const cells = this.lead + columns
    const indented = pins > 0 && this.lead > 0
    const offset = indented ? `; --data-table-pin-offset: ${-this.leadWidth}px` : ''
    return {
      cells,
      columns,
      indented,
      pinned: pins > 0,
      style: `--data-table-span: ${cells}${offset}`,
      value: first === 0 ? shown[0] : undefined,
    }
  }

  /** The cells after the name's, one under each column, empty where the column says nothing. */
  private renderSummaries(
    part: 'band-summary' | 'summary-cell',
    summed: ReadonlyMap<HelixHeadlessTableColumn, unknown>,
    { columns }: { columns: number },
    stop?: number,
  ): TemplateResult {
    const inBand = part === 'band-summary'
    return html`${this.shownColumns.slice(columns).map((column, index) => {
      const place = this.lead + columns + index
      const edge = edgeOf(column.textAlign)
      const pin = this.pinnedState[column.field]
      const style = [
        edge ? `--data-table-cell-align: ${edge}` : '',
        pin ? `--data-table-pin-offset: ${this.pinOffsets.get(column.field) ?? 0}px` : '',
      ]
        .filter(Boolean)
        .join('; ')
      const value = this.isolated(summed.get(column) ?? nothing)
      return inBand
        ? html`<span part="band-summary" role="gridcell" data-pin=${pin ?? nothing} style=${style || nothing}>${value}</span>`
        : html`<span
            part="summary-cell"
            role="gridcell"
            tabindex=${stop === place ? '0' : '-1'}
            data-column=${place}
            data-pin=${pin ?? nothing}
            style=${style || nothing}
          >${value}</span>`
    })}`
  }

  /**
   * The row that sums up the whole result: its name, then each column's answer.
   *
   * **A row of the grid the arrow keys reach**, after the last one, since it
   * holds what a reader came for. It is no row of the data: it is never
   * selected, edited, moved, or exported.
   */
  private renderSummary(page: readonly DataRow[]): TemplateResult | typeof nothing {
    const { summed } = this
    if (!summed) {
      return nothing
    }
    const at = page.length + (this.moreDrawn ? 1 : 0)
    const lead = this.summaryLead
    const first = lead.value ? summed.get(lead.value) : undefined
    const stop = this.currentRow(page) === at ? this.currentColumn : -1
    return html`<div part="summary" role="row" aria-rowindex=${this.counts.rows ?? nothing} data-row=${at}
      ><span
        part="summary-label"
        role="rowheader"
        aria-colspan=${lead.cells > 1 ? lead.cells : nothing}
        tabindex=${stop >= 0 && stop < lead.cells ? '0' : '-1'}
        data-column="0"
        data-pin=${lead.pinned ? 'start' : nothing}
        ?data-indented=${lead.indented}
        style=${lead.style}
        >${this.summaryLabel}${isDrawn(first) ? html`<span part="summary-value">${this.isolated(first)}</span>` : nothing}</span
      >${this.renderSummaries('summary-cell', summed, lead, stop)}</div>`
  }

  /**
   * A row's place in the whole result, counting the header as row 1.
   *
   * **The number describes the result and not the window**, which is the whole
   * reason a virtualized or paged grid needs `aria-rowindex` at all: a screen
   * reader on page three should hear row 41, and a grid whose indices restart at
   * every page tells a reader the result is twenty rows long however many it has.
   *
   * `within` is the row's place in the page, which already counts the window.
   */
  private rowIndex(within: number): number {
    const size = this.pageSize
    const page = size > 0 ? (this.page - 1) * size : 0
    return page + within + 2
  }

  /**
   * What decides which row is at which index, as one comparable value.
   *
   * Not the rows themselves: those are compared by identity beside this, and a
   * consumer handing back an equal array is handing back the same rows in the
   * same order whatever object it is.
   */
  private get placement(): string {
    return [
      this.mode,
      this.filter,
      this.sort,
      this.page,
      this.pageSize,
      this.childField,
      /* A detail changes its own row's height and no other row's place. */
      this.childField ? this.expanded : '',
    ].join('\u0000')
  }

  /** The signature the recorded heights were measured against. */
  private measuredAgainst = ''

  /**
   * The room the rows outside the window would have taken.
   *
   * **`role="presentation"`, because this is geometry standing inside a
   * `rowgroup`.** A bare `div` there is a child the role does not allow, and a
   * screen reader walking the rows would meet something that is not one. The
   * room itself is what keeps the scrollbar honest: a box that scrolls twenty
   * rows while claiming ten thousand gives a thumb the size of its track.
   */
  private renderSpacer(
    end: 'after' | 'before',
    kept: number | undefined,
  ): TemplateResult | typeof nothing {
    if (!this.windowing) {
      return nothing
    }
    /* The row kept for the tab stop takes its own room out of the spacer on
       its side, so the rows in the window stay where the spacer put them. */
    const { after, before } = this.virtualize.spacers(kept)
    /* Written out rather than bound through `part=${end}`. A part assembled at
       run time is one nothing can check: the rule that pairs a documented part
       with a rendered one reads the template, and a name it cannot see is a
       `::part()` a consumer styles to no effect. */
    return end === 'before'
      ? html`<div part="before" role="presentation" style="block-size: ${before}px"></div>`
      : html`<div part="after" role="presentation" style="block-size: ${after}px"></div>`
  }

  /** The controller owns the geometry; this is only what tells it to look again. */
  private readonly handleScroll = (): void => {
    if (this.windowing) {
      this.virtualize.measure()
      this.askNearEnd()
    }
  }

  /**
   * The cell that leads a row with its grip, with `reorderable-rows`.
   *
   * The cell takes focus, as every cell of the grid does, and Space or Enter
   * on it picks up the row. The button inside is what a pointer and a screen
   * reader press. `aria-disabled` while a sort decides the order.
   */
  private renderGrip(name: string, stop: boolean, still: boolean): TemplateResult {
    return html`<span part="row-grip" role="gridcell" tabindex=${stop ? '0' : '-1'} data-column="0"
      ><button
        part="row-grip-button"
        type="button"
        tabindex="-1"
        aria-label=${formatWords(this, 'moveRowLabel', { row: name })}
        aria-disabled=${still ? 'true' : nothing}
      ><svg aria-hidden="true" fill="currentColor" part="row-grip-mark" viewBox=${dotsSixVertical.viewBox}>${unsafeSVG(dotsSixVertical.content)}</svg></button
    ></span>`
  }

  /** The heading over the row grips, named by `row-grips-label`. */
  private renderGripHead(stop: boolean): TemplateResult {
    return html`<span
      part="grip-head"
      role="columnheader"
      tabindex=${stop ? '0' : '-1'}
      aria-label=${this.rowGripsLabel}
      data-column="0"
    ></span>`
  }

  /** The heading of the checkbox column, which selects the whole result. */
  private renderSelectAll(stop: boolean): TemplateResult {
    const { checked, indeterminate } = everyState(this.chosen, this.everyKey)
    return html`<span
      part="select-all"
      role="columnheader"
      tabindex=${stop ? '0' : '-1'}
      data-column=${this.selectAt}
    >${this.renderCheckbox(this.selectAllLabel, checked, indeterminate, this.toggleAll)}</span>`
  }

  /**
   * The row after the last one, holding the button that asks for more rows.
   *
   * A row of the grid, one cell spanning every column, so the arrows reach it
   * after the last row and Enter or Space on it asks.
   */
  private renderMore(page: readonly DataRow[]): TemplateResult | typeof nothing {
    if (!this.moreDrawn) {
      return nothing
    }
    const stop = this.currentRow(page) === page.length
    return html`<div part="more" role="row" aria-rowindex=${this.rowIndexSaid(page.length)} data-row=${page.length}>
      <span
        part="more-cell"
        role="gridcell"
        aria-colspan=${this.cellCount}
        tabindex=${stop ? '0' : '-1'}
        data-column="0"
        ><button part="more-button" type="button" tabindex="-1" @click=${this.askForMore}>${this.loadMoreLabel}</button></span
      >
    </div>`
  }

  /**
   * The line shown while `error-text` is set: a row holding one cell, as the
   * empty and loading lines are, since a grid holds rows and nothing else.
   */
  private renderError(): TemplateResult {
    return html`<p part="error" role="row"><span role="gridcell">${this.errorText}<slot name="error"></slot></span></p>`
  }

  /**
   * **The rows a loading table keeps room for, drawn as rows**: as many as it
   * reserves, a cell under each column, at the row pitch and in the column
   * widths the rows will take, so the page does not change shape when they
   * arrive (round 22). Presentation only: the live region says it is loading.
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
    const { available, matched, page } = this.result
    const serving = this.serves()
    this.serving = serving
    this.drawnPage = serving ? [] : page
    /* After the rows, while there are rows to follow and none are on their way. */
    this.moreDrawn = this.loadMore && !this.loading && this.errorText === '' && page.length > 0
    /* Every row the page is cut from, so the answer is the same on each page. */
    this.summed =
      serving || this.childField || page.length === 0
        ? undefined
        : this.summaryOf(this.mode === 'server' ? this.rows : this.arrange().rows)
    const rows = this.windowOf(page)
    const kept = this.keptRow(page)
    const headStop = this.currentRow(page) === -1
    /* Through `hasRows`, which every other collection in the library asks and
       which this one overrode and then never read: two spellings of one
       question, and the live one was not the documented one. */
    const filled = this.hasRows
    const template = this.template
    const columns = this.shownColumns
    const pagination = this.tag('pagination')
    /* How long the result is, and whether this render is entitled to say.
       `mode="server"` reads the consumer's own `total`, which is an attribute
       and so is there on a server too; anything else counts the rows, which are
       a property. A count of nothing where `sourceKnown` is false is not a
       count, and every number below is left off rather than served as a zero:
       `aria-colcount` on the next line has answered it that way since this
       family's server spec was written, and the argument there is the argument
       here. A screen reader told a table has no rows has been told something
       false; one told nothing counts what it can see. */
    const counted = this.mode === 'server' ? Math.max(this.total, available) : matched
    /* Nor while the served rows stand in for rows that have not arrived. */
    const countKnown = counted > 0 || (this.sourceKnown && !serving)
    /* **The pagination's row is held while it cannot be drawn.** With no count
       it has one page and draws nothing, and then a row appears under the rows
       once they arrive. Held while the served page is full, so the result may
       run on; a shorter one is the whole result, on one page. */
    /* The rows a loading table with nothing to show keeps room for: those
       `loading-rows` asks, or a page of a paginated table. */
    const asked = Math.max(0, Math.floor(this.loadingRows) || 0)
    const reserved =
      this.loading && !filled && this.errorText === ''
        ? asked > 0
          ? asked
          : this.paginated
            ? this.pageSize
            : 0
        : 0
    const held =
      (serving &&
        this.paginated &&
        !countKnown &&
        (!this.sourceKnown || this.servedRows.length >= this.pageSize)) ||
      /* And while a paginated table loads its first page into the room it
         keeps, so the pagination's row is there before the page is. */
      (this.paginated && reserved > 0)
    /* **On the grid, which is the host.** `aria-rowcount` and `aria-colcount`
       belong to a table or a grid and mean nothing on a `rowgroup`, which is
       where they sat, so a windowed or paged result never said how long it
       was. Written in `updated`, the internals being no part of the render. */
    this.counts = {
      columns: columns.length ? columns.length + this.lead : undefined,
      rows: countKnown
        ? counted +
          1 +
          this.openDetails.length +
          this.tail +
          (this.grouped && !serving ? this.grouping().bands.length : 0)
        : undefined,
    }
    const selecting = this.selecting
    return html`<div part="toolbar"
        ><slot name="toolbar" ?hidden=${selecting}></slot><slot name="selection" ?hidden=${!selecting}></slot
      ></div>
      <div
        part="table"
        role=${
          /* A group is a `rowgroup` of its own, and a rowgroup holds rows
             and nothing else, so the box around the groups takes no role. */
          this.grouped && !serving ? 'presentation' : 'rowgroup'
        }
        aria-busy=${this.loading && !(this.grouped && !serving) ? 'true' : nothing}
        ?data-scroller=${this.windowing}
        style=${
          template || reserved > 0
            ? [
                template ? `--data-table-template: ${template}` : '',
                reserved > 0 ? `--_data-table-loading-rows: ${reserved}` : '',
              ]
                .filter(Boolean)
                .join('; ')
            : nothing
        }
        @scroll=${this.handleScroll}
      >
        <div part="head" role="row" aria-rowindex="1">
          ${
            /* Served too: each row the page served leads with a box of the
               same size in their place, from `helix.css`, so the headings
               stay over their values. */
            this.rowGrips ? this.renderGripHead(headStop && this.currentColumn === 0) : nothing
          }${
            this.selectable
              ? this.renderSelectAll(headStop && this.currentColumn === this.selectAt)
              : nothing
          }${
            this.hasDetails
              ? this.renderExpandHead(headStop && this.currentColumn === this.lead - 1)
              : nothing
          }${
            this.assignsByName && !this.hydrating
              ? this.orderedColumns.map((column, index) =>
                  this.dropped.has(column)
                    ? nothing
                    : html`<slot name=${`column-${index + 1}`} @slotchange=${this.handleSlotChange}></slot>`,
                )
              : html`<slot name="columns" @slotchange=${this.handleSlotChange}></slot>`
          }${
            /* **The server's root routes by name and has only named slots**, so
               the columns, which carry no `slot`, were assigned nowhere and
               painted nothing until hydration routed them. A default slot here
               takes them, and the rows the page served after them, until then.
               The header is `display: contents` in the styled tier, so the
               headings and the cells are items of the one grid either way. */
            this.sourceKnown ? nothing : html`<slot @slotchange=${this.handleSlotChange}></slot>`
          }
        </div>
        ${
          serving
            ? this.sourceKnown
              ? html`<slot @slotchange=${this.handleSlotChange}></slot>`
              : nothing
            : html`${this.renderSpacer('before', kept)}${this.renderRows(rows, page)}${this.renderSpacer('after', kept)}`
        }
        ${this.renderMore(page)}${
          this.errorText !== ''
            ? this.renderError()
            : /* A table that reloads keeps its rows, dimmed, and draws no line under
                 them to push the page down: the live region still says it. */
              filled
              ? nothing
              : reserved > 0
                ? this.renderSkeleton(reserved, this.lead, columns)
                : this.renderStatus(filled, 'gridcell')
        }${this.renderSummary(page)}
      </div>
      ${this.errorText === '' ? this.renderLive(filled) : html`<span part="live" role="status">${this.errorText}</span>`}
      ${this.renderEdits()}
      <div part="footer" ?data-held=${held}>
        <slot name="footer"></slot>
        ${
          this.paginated
            ? html`<${pagination}
              part="pagination"
              exportparts="first: pagination-first, gap: pagination-gap, indicator: pagination-indicator, item: pagination-item,
                last: pagination-last, list: pagination-list, live: pagination-live,
                mark: pagination-mark, next: pagination-next, page: pagination-page,
                page-current: pagination-page-current, previous: pagination-previous,
                status: pagination-status"
              page=${this.page}
              page-size=${this.pageSize || 1}
              total=${countKnown ? matched : nothing}
              label=${this.paginationLabel}
              locale=${handedLocale(this) || nothing}
              gap-label=${this.gapLabel}
              next-label=${this.nextLabel}
              page-label=${this.pageLabel}
              previous-label=${this.previousLabel}
              @helix-before-navigate=${this.handleNavigate}
              @helix-navigate=${this.stopPageNotification}
            ></${pagination}>`
            : nothing
        }
      </div>${this.rowMoves.drawDragPreview()}`
  }

  /**
   * Listens on the host, not on the slot the columns are assigned to.
   *
   * The columns are light-DOM children of this element, so their events bubble
   * to it directly and the shadow tree is not involved at all. Bound on the
   * `<slot>` instead, this works in a browser, because an event from a slotted
   * node passes through the slot in the flattened tree, and does not work in
   * happy-dom, which does not implement that propagation: measured, the host
   * hears the click and the slot does not. A spec written against the slot fails
   * in the suite while the component is correct.
   *
   * Added here rather than in the template because there is nothing in the
   * shadow tree to attach it to, and removed on disconnect because this element
   * is the listener's owner rather than its subject.
   */
  override connectedCallback(): void {
    super.connectedCallback()
    auditChildren(this, 'table-column', 'table', 'the table draws no columns')
    const column = this.localName.replace(/data-table$/, 'table-column')
    auditColumns(
      this,
      column,
      () => this.tableColumns.length === 0 && this.querySelector(column) === null,
    )
    this.addEventListener('click', this.handleHeadClick)
    this.addEventListener('mousedown', this.keepText)
    this.addEventListener('pointerdown', this.handleCellPress)
    this.addEventListener('pointermove', this.handleCellDrag)
    this.addEventListener('click', this.handleRowClick)
    this.addEventListener('click', this.handleRowLink)
    this.addEventListener('click', this.handleFollow)
    this.addEventListener('pointerdown', this.notePress, true)
    this.addEventListener('keydown', this.notePress, true)
    this.addEventListener('focusin', this.handleFocusIn)
    /* And on the shadow root, for a move from one cell to another. Both ends
       are inside it, so a browser stops the event there: retargeted, its
       target and its related target are the same host, and the host never
       hears it. A heading is a light-DOM column, which only the host hears. */
    this.renderRoot.addEventListener('focusin', this.handleFocusIn as EventListener)
    this.addEventListener('keydown', this.handleGridKey)
    this.addEventListener('keydown', this.handleGripKey)
    this.addEventListener('dblclick', this.handleDoubleClick)
    this.addEventListener('click', this.handleEditClick)
    this.addEventListener('focusout', this.handleEditFocusOut)
    this.addEventListener('helix-before-resize', this.handleResize)
    /* **A child parsed after the table upgraded is sent to its slot too.** The
       slots are assigned by hand on each update, and markup the parser was
       still reading arrived with none to follow: a button in the `error` slot
       after the columns stayed unassigned and drew nothing. */
    if (typeof MutationObserver !== 'undefined') {
      this.arrivals ??= new MutationObserver(() => this.assign())
      this.arrivals.observe(this, { childList: true })
    }
    this.watchSize()
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.watchSize()
  }

  /**
   * Measures the `table` part as it changes size, once it is drawn.
   *
   * **The part and not the host.** The host has no `display` on the headless
   * tier, so it is inline, and an inline box reports no size: every column
   * with a minimum dropped at once. The part is a block, as wide as the room
   * the table has, whatever the rows hold, since it scrolls them.
   */
  private watchSize(): void {
    const table = this.partNamed('table')
    if (!table || typeof ResizeObserver === 'undefined') {
      return
    }
    this.sizeObserver ??= new ResizeObserver(this.handleSize)
    this.sizeObserver.observe(table)
    /* **Measured once at once, as well.** The observer reports at the next
       rendering step, and the redraw waits a frame after that, so a narrow
       table first drew every column and scrolled sideways. Where the page is
       not being drawn, as in a hidden pane or a capture tool, neither step
       came at all, and the table stayed that way: Folio's tables at 390 kept
       every column in the design pass (December 11, 2026). Read here, the
       first frame already leaves out what does not fit. */
    if (this.measuredInlineSize === undefined) {
      const style = getComputedStyle(table)
      const inline =
        table.clientWidth -
        (Number.parseFloat(style.paddingInlineStart) || 0) -
        (Number.parseFloat(style.paddingInlineEnd) || 0)
      if (inline > 0 && this.takeSize(inline)) {
        queueMicrotask(() => this.requestUpdate())
      }
    }
  }

  /** Watches the table's own children, which the manual slots need to be told about. */
  private arrivals: MutationObserver | undefined

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('click', this.handleHeadClick)
    this.removeEventListener('mousedown', this.keepText)
    this.removeEventListener('pointerdown', this.handleCellPress)
    this.removeEventListener('pointermove', this.handleCellDrag)
    this.removeEventListener('click', this.handleRowClick)
    this.removeEventListener('click', this.handleRowLink)
    this.removeEventListener('click', this.handleFollow)
    this.removeEventListener('pointerdown', this.notePress, true)
    this.removeEventListener('keydown', this.notePress, true)
    this.removeEventListener('focusin', this.handleFocusIn)
    this.renderRoot.removeEventListener('focusin', this.handleFocusIn as EventListener)
    this.removeEventListener('keydown', this.handleGridKey)
    this.removeEventListener('keydown', this.handleGripKey)
    this.removeEventListener('dblclick', this.handleDoubleClick)
    this.removeEventListener('click', this.handleEditClick)
    this.removeEventListener('focusout', this.handleEditFocusOut)
    this.removeEventListener('helix-before-resize', this.handleResize)
    this.arrivals?.disconnect()
    this.sizeObserver?.disconnect()
    markMatches(this, [], '')
  }

  /** How far each pinned column stays from its end of the row, by field, as last measured. */
  private pinOffsets: ReadonlyMap<string, number> = new Map()

  /** How wide the cells before the first column are together, as last measured beside pinned ones. */
  private leadWidth = 0

  /**
   * Measures the pinned columns and works out how far each stays from its end
   * of the row: the width of the pinned columns before it on that end. Draws
   * again only when an offset moved, so it settles.
   */
  private placePins(): void {
    const pinned = this.pinnedState
    const shown = this.shownColumns
    const next = new Map<string, number>()
    for (const edge of ['start', 'end'] as const) {
      const at = shown.filter((column) => pinned[column.field] === edge)
      let offset = 0
      for (const column of edge === 'start' ? at : [...at].reverse()) {
        next.set(column.field, offset)
        offset += column.cellBox?.getBoundingClientRect().width ?? 0
      }
    }
    const same =
      next.size === this.pinOffsets.size &&
      [...next].every(([field, offset]) => this.pinOffsets.get(field) === offset)
    const before = next.size > 0 ? this.renderRoot.querySelector?.('[part="head"]')?.children : []
    const leadWidth = [...(before ?? [])]
      .slice(0, this.lead)
      .reduce((width, cell) => width + cell.getBoundingClientRect().width, 0)
    if (!same || leadWidth !== this.leadWidth) {
      this.pinOffsets = next
      this.leadWidth = leadWidth
      this.requestUpdate()
    }
  }

  /**
   * Paints the search where it matches in the cells it reads, with the Custom
   * Highlight API, as Find does. Nothing is inserted into a cell, so a cell
   * your template drew comes back as you wrote it.
   */
  private markSearch(): void {
    const needle = this.filter.trim()
    if (needle === '' || !this.renderRoot.querySelectorAll) {
      markMatches(this, [], '')
      return
    }
    const searched = this.searchedColumns
    const places = new Set(
      this.shownColumns
        .map((column, index) =>
          !searched || searched.includes(column) ? String(index + this.lead) : '',
        )
        .filter(Boolean),
    )
    const cells = [
      ...this.renderRoot.querySelectorAll<HTMLElement>('[part~="row"] > [part~="cell"]'),
    ]
    markMatches(
      this,
      cells.filter((cell) => places.has(cell.dataset.column ?? '')),
      needle,
    )
  }

  /**
   * Notes whether Shift is held, before the press reaches a checkbox, whose
   * request carries only the state it asks for.
   */
  private readonly notePress = (event: KeyboardEvent | PointerEvent): void => {
    this.shiftPressed = event.shiftKey
  }

  /**
   * Handles a press on a link in a cell, for a router that keeps the page.
   *
   * The bail-outs hand the press back to the browser, which already knows what
   * a modified press, a download, and a new tab mean.
   */
  private readonly handleFollow = (event: MouseEvent): void => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return
    }
    const path = event.composedPath()
    const link = path
      .slice(0, path.indexOf(this))
      .find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement)
    if (
      link === undefined ||
      !URL.canParse(link.href) ||
      link.hasAttribute('download') ||
      (link.target !== '' && link.target !== '_self')
    ) {
      return
    }
    const url = new URL(link.href)
    if (url.origin !== location.origin || (url.hash !== '' && url.pathname === location.pathname)) {
      return
    }
    const href = `${url.pathname}${url.search}${url.hash}`
    if (!this.dispatchEvent(new HelixBeforeFollowEvent({ href }))) {
      event.preventDefault()
      return
    }
    this.dispatchEvent(new HelixFollowEvent({ href }))
  }

  /**
   * Hands a press on a row with `row-link` to the first control in its cells.
   *
   * Dragging across a name selects it, so a press that leaves a selection
   * behind does nothing. The modifier keys go with the press, so holding one
   * still opens a new tab. Nor does one that selected cells, by a drag or with
   * Shift.
   */
  private readonly handleRowLink = (event: MouseEvent): void => {
    if (!this.rowLink || this.replaces || event.defaultPrevented || event.button !== 0) {
      return
    }
    if (this.selectsCells && (event.shiftKey || this.range)) {
      return
    }
    const place = this.placeOf(event)
    if (!place || place.row < 0 || place.row >= this.drawnPage.length || place.column < this.lead) {
      return
    }
    const origin = event.composedPath()[0]
    if (origin instanceof Node && this.onControl(place, origin)) {
      return
    }
    const selection = globalThis.getSelection?.()
    if (selection && !selection.isCollapsed) {
      return
    }
    const row = place.cell.closest('[part~="row"]')
    const control = [...(row?.querySelectorAll<HTMLElement>('[part~="cell"] *') ?? [])].find(
      (one) => takesFocus(one) && one.getAttribute('part') !== 'toggle',
    )
    control?.dispatchEvent(
      new MouseEvent('click', {
        altKey: event.altKey,
        bubbles: true,
        cancelable: true,
        composed: true,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
      }),
    )
  }

  /** The names `rowParts` adds to a row's `part`, each after a space. */
  private rowPartsOf(row: DataRow, index: number): string {
    const names = this.rowParts?.(row, index).trim()
    return names ? ` ${names}` : ''
  }

  /** The sheets the class adopted, kept so a new `cellStyles` replaces only its own. */
  private ownSheets: CSSStyleSheet[] | undefined

  /** Whether a press or a move on a row selects it alone. */
  private get replaces(): boolean {
    return this.selectable && this.selectionBehavior === 'replace'
  }

  /**
   * Selects the row at `row` on the page alone, and makes it where a range
   * runs from. Asks nothing where it is already the only one selected.
   */
  private chooseOnly(row: number): void {
    const data = this.drawnPage[row]
    if (!data) {
      return
    }
    const key = this.keyOf(data, this.rowIndex(row) - 2)
    this.anchorKey = key
    const now = this.chosen
    if (now.size === 1 && now.has(key)) {
      return
    }
    this.requestSelected(new Set([key]))
  }

  /**
   * A press on a row under `selection-behavior="replace"`: it selects the row
   * alone, Control or Command adds or takes out the row, and Shift selects
   * every row from the one last chosen. A press on a control in a cell, or on
   * the checkbox or grip column, is the control's.
   */
  private readonly handleRowClick = (event: MouseEvent): void => {
    if (!this.replaces || event.defaultPrevented) {
      return
    }
    const place = this.placeOf(event)
    if (!place || place.row < 0 || place.row >= this.drawnPage.length || place.column < this.lead) {
      return
    }
    const origin = event.composedPath()[0]
    if (origin instanceof Node && this.onControl(place, origin)) {
      return
    }
    if (event.shiftKey && this.anchorKey !== undefined) {
      this.selectRange(place.row)
      return
    }
    if (event.ctrlKey || event.metaKey) {
      const data = this.drawnPage[place.row] as DataRow
      const key = this.keyOf(data, this.rowIndex(place.row) - 2)
      this.chooseRow(key, !this.chosen.has(key))
      return
    }
    this.chooseOnly(place.row)
  }

  /**
   * A click on a sortable heading, anywhere but its grip or its edge.
   *
   * Enter and Space arrive here too, as the click the heading's sort button
   * makes of them, so a keyboard needs nothing of its own.
   */
  private readonly handleHeadClick = (event: MouseEvent): void => {
    if (this.partIn(event, 'grip') || this.partIn(event, 'resizer') || this.inColumnMenu(event)) {
      return
    }
    const column = this.columnFrom(event)
    if (column?.canSort) {
      this.toggleSort(column.field, this.multipleSort && event.shiftKey)
    }
  }

  /**
   * The cell at a place in the grid. The headings are row `-1`, the rows of
   * the page count from 0, and the checkbox column, where there is one, is
   * column 0.
   */
  private cellAt(row: number, column: number): HTMLElement | null {
    const offset = this.lead
    if (row === -1) {
      if (column >= offset) {
        return this.shownColumns[column - offset]?.cellBox ?? null
      }
      if (this.hasDetails && column === offset - 1) {
        return this.partNamed('expand-head')
      }
      return this.partNamed(this.rowGrips && column === 0 ? 'grip-head' : 'select-all')
    }
    if (this.moreDrawn && row === this.drawnPage.length) {
      /* One cell spans the row, so every column lands on it. */
      return this.partNamed('more-cell')
    }
    if (row === this.summaryAt) {
      /* The name runs across the columns before the first answer, so each of
         those lands on it. */
      return this.summaryCells.findLast((cell) => Number(cell.dataset.column) <= column) ?? null
    }
    const line = this.renderRoot.querySelector(`[part~="row"][data-row="${row}"]`)
    return line?.querySelector<HTMLElement>(`:scope > [data-column="${column}"]`) ?? null
  }

  /** The cells of the summary row, in order. */
  private get summaryCells(): HTMLElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('[part="summary"] > [data-column]')]
  }

  /** The cell an event came from or through, and its place in the grid. */
  private placeOf(event: Event): { cell: HTMLElement; column: number; row: number } | undefined {
    const columns = this.shownColumns
    const offset = this.lead
    for (const node of event.composedPath()) {
      if (node === this) {
        break
      }
      if (!(node instanceof HTMLElement)) {
        continue
      }
      const index = columns.indexOf(node as HelixHeadlessTableColumn)
      if (index >= 0) {
        const cell = (node as HelixHeadlessTableColumn).cellBox
        return cell ? { cell, column: index + offset, row: -1 } : undefined
      }
      const role = node.getAttribute('role')
      if (
        node.dataset.column !== undefined &&
        (role === 'gridcell' || role === 'columnheader' || role === 'rowheader') &&
        node.getRootNode() === this.renderRoot
      ) {
        const line = node.parentElement?.dataset.row
        return {
          cell: node,
          column: Number(node.dataset.column),
          row: line === undefined ? -1 : Number(line),
        }
      }
    }
    return undefined
  }

  /**
   * Whether a press landed on a control in a cell: anywhere on a component that
   * holds one, its label included, and not only on the stop inside it.
   */
  private onControl(place: { cell: HTMLElement; column: number; row: number }, at: Node): boolean {
    const held =
      place.row === -1
        ? this.controlsIn(place)
        : [...place.cell.querySelectorAll('*')].filter(takesFocus)
    return held.some((one) => deepContains(one, at))
  }

  /**
   * The controls inside a cell, in order: what Enter and F2 move into, and
   * what Tab moves between while focus is in the cell.
   */
  private controlsIn(place: { cell: HTMLElement; column: number; row: number }): HTMLElement[] {
    const offset = this.lead
    if (place.row === -1 && place.column >= offset) {
      return this.shownColumns[place.column - offset]?.controls ?? []
    }
    return controlsIn(place.cell.children, { held: true })
  }

  /**
   * Takes the controls a consumer's `cell` drew out of the tab order, so the
   * grid stays one tab stop. They are reached with Enter or F2.
   */
  private quietControls(late = false): void {
    const offset = this.lead
    const drawn = this.shownColumns
    const read = new Set(drawn.flatMap((column, place) => (column.cell ? [place + offset] : [])))
    if (read.size === 0) {
      return
    }
    const waits: (Promise<unknown> | undefined)[] = []
    for (const cell of this.renderRoot.querySelectorAll<HTMLElement>('[part~="cell"]')) {
      if (!read.has(Number(cell.dataset.column))) {
        continue
      }
      waits.push(late ? undefined : untilRendered(cell))
      for (const control of cell.querySelectorAll<HTMLElement>('*')) {
        if (takesFocus(control) && control.getAttribute('tabindex') !== '-1') {
          control.setAttribute('tabindex', '-1')
        }
      }
    }
    /* A component drawn just now has no control to find until it renders. */
    if (waits.some((one) => one !== undefined)) {
      void Promise.all(waits).then(() => this.quietControls(true))
    }
  }

  /** Moves the tab stop to a cell, and focus with it on the next render. */
  private moveTo(row: number, column: number, inDetail = false): void {
    const page = this.drawnPage
    if (inDetail !== this.inDetail) {
      this.inDetail = inDetail
      this.requestUpdate()
    }
    this.activeRow = row
    this.activeColumn = column
    this.activeKey =
      row >= 0 && this.rowKey && page[row] ? this.rowKeyOf(page[row] as DataRow, row) : undefined
    this.focusWanted = true
  }

  /** How many rows Page Up and Page Down move: those that fit in view, less one. */
  private pageStep(cell: HTMLElement): number {
    return pageRows(
      this.headings.room ??
        scrollRoom(this.partNamed('table'), { covered: this.headHeight() + this.summaryHeight() }),
      cell.getBoundingClientRect().height || this.estimate,
    )
  }

  /** How tall the headings are, which stick over the rows in a windowed table. */
  private headHeight(): number {
    return this.cellAt(-1, 0)?.getBoundingClientRect().height ?? 0
  }

  /** How tall the summary row is, which stays over the rows in a windowed table. */
  private summaryHeight(): number {
    return this.summaryCells[0]?.getBoundingClientRect().height ?? 0
  }

  /** Whether focus is on a cell of the grid, or inside one. */
  private gridHasFocus(): boolean {
    const active = deepActiveElement()
    const grid = this.partNamed('table')
    if (!active || !grid) {
      return false
    }
    return (
      deepContains(grid, active) || this.shownColumns.some((column) => deepContains(column, active))
    )
  }

  /** Whether focus was in the grid before this render, for `placeFocus` to keep it there. */
  private hadFocus = false

  /**
   * Focuses the cell holding the tab stop, where a key asked to move there or
   * a render took focus away from the grid.
   *
   * **A render can take focus away**: a sort moves the row elements, and a
   * moved element loses focus to the body. Put back on the cell the stop is on,
   * which follows the row by its key.
   */
  private placeFocus(): void {
    const lost =
      this.hadFocus &&
      !this.gridHasFocus() &&
      (document.activeElement === null || document.activeElement === document.body)
    if (!this.focusWanted && !lost) {
      return
    }
    const row = this.currentRow(this.drawnPage)
    const target =
      (this.inDetail ? this.detailCell(row) : null) ?? this.cellAt(row, this.currentColumn)
    if (!target) {
      return
    }
    this.focusWanted = false
    if (!this.windowing) {
      target.focus()
      if (row >= 0) {
        this.headings.reveal(target)
      }
      return
    }
    target.focus({ preventScroll: true })
    const kept = this.keptRow(this.drawnPage)
    if (row >= 0 && kept === row) {
      /* Drawn beside the window, away from where it belongs, so its box is
         the wrong place to scroll to: the window is moved to the row, which
         stays the same element when the window arrives. */
      this.virtualize.reveal(row, this.headHeight())
      return
    }
    const box = this.partNamed('table')
    if (!box) {
      return
    }
    const frame = box.getBoundingClientRect()
    const rect = target.getBoundingClientRect()
    const top = row === -1 ? frame.top : frame.top + this.headHeight()
    /* The summary row stays over the rows at the bottom of the box. */
    const bottom = frame.bottom - this.summaryHeight()
    if (row === this.summaryAt) {
      /* In view already, wherever the rows are. */
    } else if (rect.top < top) {
      box.scrollTop -= top - rect.top
    } else if (rect.bottom > bottom) {
      box.scrollTop += rect.bottom - bottom
    }
    if (rect.left < frame.left) {
      box.scrollLeft -= frame.left - rect.left
    } else if (rect.right > frame.right) {
      box.scrollLeft += rect.right - frame.right
    }
  }

  /** A cell, or a control inside one, took focus: the tab stop moves there. */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    const place = this.placeOf(event)
    if (!place) {
      return
    }
    /* Tab back into a grid whose stop was kept outside the window: the window
       moves to the row, which stays the same element when it arrives. */
    if (place.row >= 0 && this.keptRow(this.drawnPage) === place.row) {
      this.virtualize.reveal(place.row, this.headHeight())
    }
    /* A detail is one cell under every column, so the stop keeps its column
       and comes back to it. */
    const inDetail = place.cell.matches('[part="detail-cell"]')
    if (inDetail) {
      place.column = this.currentColumn
    }
    const moved = inDetail !== this.inDetail
    this.inDetail = inDetail
    /* Set even where it is the stop already, which at rest is only where the
       window starts: written down, it stays with the row as the window moves. */
    if (
      moved ||
      this.activeRow === undefined ||
      place.row !== this.currentRow(this.drawnPage) ||
      place.column !== this.currentColumn
    ) {
      if (moved) {
        this.requestUpdate()
      }
      const page = this.drawnPage
      this.activeRow = place.row
      this.activeColumn = place.column
      this.activeKey =
        place.row >= 0 && this.rowKey && page[place.row]
          ? this.rowKeyOf(page[place.row] as DataRow, place.row)
          : undefined
    }
  }

  /**
   * The grid's keys, on a cell and inside one.
   *
   * On a cell, the arrows, Home, End, Page Up and Page Down move between
   * cells, and Enter, Space and F2 act on it. Inside a cell the control has the
   * keys, apart from Escape and F2, which go back to the cell, and Tab, which
   * moves between the cell's controls. A key a control already handled is left
   * alone.
   */
  private readonly handleGridKey = (event: KeyboardEvent): void => {
    /* An open column menu holds its own keys, and its rows sit inside a heading. */
    if (
      event.defaultPrevented ||
      (this.inColumnMenu(event) && !this.partIn(event, 'menu-button'))
    ) {
      return
    }
    if (event.altKey) {
      this.openColumnMenuFrom(event)
      return
    }
    const place = this.placeOf(event)
    if (!place) {
      return
    }
    if (place.cell.matches('[part="detail-cell"]')) {
      this.handleDetailKey(event, place)
      return
    }
    if (this.handleEditKey(event)) {
      return
    }
    if (this.typesOn(event)) {
      event.preventDefault()
      return
    }
    if (event.composedPath()[0] !== place.cell) {
      this.handleControlKey(event, place)
      return
    }
    if (this.handleEditableKey(event, place)) {
      return
    }
    const last = this.drawnPage.length - 1 + this.tail
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'c') {
      /* Text the reader selected in the cell is the browser's to copy. */
      if (!this.range && this.selectedIn(place.cell)) {
        return
      }
      event.preventDefault()
      this.copyCells(place)
      return
    }
    if (event.key === 'Escape' && this.range) {
      event.preventDefault()
      this.selectCells()
      return
    }
    if (!event.shiftKey && selectsAll(event) && this.selectsCells && this.drawnPage.length > 0) {
      event.preventDefault()
      this.selectCells(
        { column: this.lead, row: 0 },
        { column: this.cellCount - 1, row: this.drawnPage.length - 1 },
      )
      return
    }
    if (!event.shiftKey && selectsAll(event) && this.selectable) {
      event.preventDefault()
      this.requestSelected(new Set([...this.chosen, ...this.everyKey]))
      return
    }
    /* A letter searches the row headers. A Space is part of a search under
       way, and otherwise selects. */
    if (typesCharacter(event) && (event.key !== ' ' || this.typeahead.typing())) {
      const found = this.typeahead.match(event.key, this.rowWords, place.row)
      if (found >= 0) {
        event.preventDefault()
        this.selectCells()
        this.moveTo(found, place.column)
      }
      return
    }
    if (isHeldPress(event)) {
      /* A Space on a row that cannot be selected scrolls, and keeps scrolling. */
      if (event.key === 'Enter' || this.selectable || !this.drawnPage[place.row]) {
        event.preventDefault()
      }
      return
    }
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'F2') {
      this.activate(event, place)
      return
    }
    const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    /* Shift grows a range, where cells can be selected. */
    if (sideways && !(event.shiftKey && this.selectsCells) && this.treeKey(event, place)) {
      return
    }
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
      /* An open detail is the row after its own: Down enters the one under
         this row, and Up the one under the row above. */
      const under = event.key === 'ArrowDown' ? place.row : place.row - 1
      if (
        (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
        under >= 0 &&
        this.detailCell(under)
      ) {
        event.preventDefault()
        this.selectCells()
        this.moveTo(under, place.column, true)
        return
      }
    }
    /* The map Table's `grid` reads, with the row of headings always on top. */
    const across = Number(place.cell.getAttribute('aria-colspan')) || 1
    /* A range grows from where it reaches, which is where focus is, but for
       one a drag made, whose focus stayed where it began. */
    const reaches = event.shiftKey && this.range ? this.placeAt(this.range.to) : undefined
    const to = gridMove(
      event.key,
      /* Forward out of the summary row's name is past every column it covers. */
      place.row === this.summaryAt && inlineStep(this, event.key) > 0
        ? { ...place, column: place.column + across - 1 }
        : (reaches ?? place),
      { last, top: -1, width: this.cellCount },
      {
        control: event.ctrlKey || event.metaKey,
        page: event.key.startsWith('Page') ? this.pageStep(place.cell) : 1,
        step: inlineStep(this, event.key),
      },
    )
    if (!to) {
      return
    }
    const { column, row } = to
    event.preventDefault()
    if (event.shiftKey && this.selectsCells && this.isData(place)) {
      const end = {
        column: Math.max(this.lead, column),
        row: Math.max(0, Math.min(row, this.drawnPage.length - 1)),
      }
      this.selectCells((this.range && this.placeAt(this.range.from)) ?? place, end)
      this.moveTo(end.row, end.column)
      return
    }
    this.selectCells()
    /* Shift with Up or Down takes the rows it crosses into the selection.
       Under `replace` a move to another row selects it alone, and Control or
       Command keeps the selection where it was. */
    const onRow = row >= 0 && row < this.drawnPage.length
    if (
      event.shiftKey &&
      this.selectable &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
      place.row >= 0 &&
      onRow
    ) {
      this.selectRange(row, place.row)
    } else if (
      this.replaces &&
      onRow &&
      row !== place.row &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      this.chooseOnly(row)
    }
    if (row !== place.row || column !== place.column) {
      this.moveTo(row, column)
    }
  }

  /**
   * The keys on an open detail, and inside one.
   *
   * The arrows leave it for the rows on either side, in the column the reader
   * came from, and Enter goes to its first control. What is inside keeps its
   * own keys and its own place in the tab order, as the rest of a page does,
   * and Escape comes back to the detail.
   */
  private handleDetailKey(
    event: KeyboardEvent,
    place: { cell: HTMLElement; column: number; row: number },
  ): void {
    if (event.composedPath()[0] !== place.cell) {
      if (event.key === 'Escape') {
        event.preventDefault()
        place.cell.focus()
      }
      return
    }
    if (event.key === 'Escape' && this.range) {
      event.preventDefault()
      this.selectCells()
      return
    }
    if (event.key === 'Enter' || event.key === 'F2') {
      const first = firstControl(place.cell.children, { held: true })
      if (first) {
        event.preventDefault()
        first.focus()
      }
      return
    }
    const last = this.drawnPage.length - 1 + this.tail
    const to =
      event.key === 'ArrowUp'
        ? place.row
        : event.key === 'ArrowDown'
          ? Math.min(place.row + 1, last)
          : undefined
    if (to !== undefined && !event.shiftKey) {
      event.preventDefault()
      this.selectCells()
      if (this.replaces && to < this.drawnPage.length && !event.ctrlKey && !event.metaKey) {
        this.chooseOnly(to)
      }
      this.moveTo(to, this.currentColumn)
    }
  }

  /**
   * Left and Right on a row header of a tree grid: forward opens a closed row,
   * back closes an open one, and back on a child moves to its parent. Says
   * whether it took the key, and the arrows move between cells where it did not.
   */
  private treeKey(
    event: KeyboardEvent,
    place: { cell: HTMLElement; column: number; row: number },
  ): boolean {
    const row = this.drawnPage[place.row]
    const header = this.headerColumn
    if (!this.childField || !row || !header) {
      return false
    }
    if (place.column !== this.shownColumns.indexOf(header) + this.lead) {
      return false
    }
    const placed = this.tree().placed.get(row)
    /* `child` and nothing are the next column, which the caller moves to. */
    const arrow = treeArrow(
      { branch: placed?.branch ?? false, open: placed?.open ?? false },
      inlineStep(this, event.key) > 0 ? 1 : -1,
    )
    if (arrow === 'open' || arrow === 'close') {
      event.preventDefault()
      this.toggleOpen(row, arrow === 'open')
      return true
    }
    const parent = placed?.parent ? this.drawnPage.indexOf(placed.parent) : -1
    if (arrow === 'parent' && parent >= 0) {
      event.preventDefault()
      this.moveTo(parent, place.column)
      return true
    }
    return false
  }

  /** Whether the event came from a heading's menu, its button included. */
  private inColumnMenu(event: Event): boolean {
    return (
      this.columnFrom(event) !== undefined &&
      event.composedPath().some((node) => node instanceof HelixHeadlessMenu)
    )
  }

  /** Alt+Down on a heading opens its menu. */
  private openColumnMenuFrom(event: KeyboardEvent): void {
    const column = event.key === 'ArrowDown' ? this.columnFrom(event) : undefined
    if (column?.drawsMenu) {
      event.preventDefault()
      column.openMenu()
    }
  }

  /** Enter, Space and F2 on a cell. */
  private activate(
    event: KeyboardEvent,
    place: { cell: HTMLElement; column: number; row: number },
  ): void {
    const offset = this.lead
    const heading = place.row === -1 ? this.shownColumns[place.column - offset] : undefined
    if (this.moreDrawn && place.row === this.drawnPage.length && event.key !== 'F2') {
      event.preventDefault()
      this.askForMore()
      return
    }
    if (event.key !== 'F2') {
      if (heading?.canSort) {
        event.preventDefault()
        this.toggleSort(heading.field, this.multipleSort && event.shiftKey)
        return
      }
      if (this.selectable && place.column === this.selectAt && place.row === -1) {
        event.preventDefault()
        this.chooseAll()
        return
      }
      if (this.hasDetails && place.column === offset - 1 && place.row >= 0) {
        event.preventDefault()
        place.cell.querySelector<HTMLElement>('[part="expand-button"]')?.click()
        return
      }
      if (event.key === ' ') {
        const row = this.drawnPage[place.row]
        if (this.selectable && row && event.shiftKey && this.anchorKey !== undefined) {
          event.preventDefault()
          this.selectRange(place.row)
        } else if (this.replaces && row && !event.ctrlKey && !event.metaKey) {
          event.preventDefault()
          this.chooseOnly(place.row)
        } else if (this.selectable && row) {
          event.preventDefault()
          const key = this.keyOf(row, this.rowIndex(place.row) - 2)
          this.chooseRow(key, !this.chosen.has(key))
        }
        return
      }
    }
    const first =
      place.row === -1
        ? this.controlsIn(place)[0]
        : firstControl(place.cell.children, { held: true })
    if (first) {
      event.preventDefault()
      first.focus()
    }
  }

  /** The keys the grid takes while focus is on a control inside a cell. */
  private handleControlKey(
    event: KeyboardEvent,
    place: { cell: HTMLElement; column: number; row: number },
  ): void {
    if (event.key === 'Escape' || event.key === 'F2') {
      event.preventDefault()
      place.cell.focus()
      return
    }
    if (event.key !== 'Tab') {
      return
    }
    const origin = event.composedPath()[0] as Node
    const controls = this.controlsIn(place)
    const at = controls.findIndex((one) => deepContains(one, origin))
    const next = controls[at + (event.shiftKey ? -1 : 1)]
    if (at >= 0 && next) {
      event.preventDefault()
      next.focus()
    }
  }

  /** Whether the event passed through a part of that name on its way here. */
  private partIn(event: Event, name: string): boolean {
    return event
      .composedPath()
      .some((node) => node instanceof Element && node.getAttribute('part') === name)
  }

  /** The arrow keys on a grip move its column a place, along the writing direction. */
  private readonly handleGripKey = (event: KeyboardEvent): void => {
    if (!this.partIn(event, 'grip')) {
      return
    }
    const column = this.columnFrom(event)
    const by = inlineStep(this, event.key)
    if (column && by !== 0) {
      event.preventDefault()
      this.moveColumn(column.field, by)
    }
  }

  /**
   * A column asked for a width. The column keeps its own, so all this does is
   * draw the grid again once it has, a microtask on, when the width has landed.
   */
  private readonly handleResize = (): void => {
    queueMicrotask(() => this.requestUpdate())
  }

  private columnFrom(event: Event): HelixHeadlessTableColumn | undefined {
    const columns = this.tableColumns
    for (const node of event.composedPath()) {
      if (columns.includes(node as HelixHeadlessTableColumn)) {
        return node as HelixHeadlessTableColumn
      }
    }
    return undefined
  }

  /**
   * The composed pagination's notification, stopped for the reason its
   * request is: this element sends its own `helix-navigate` once its own page
   * has moved, and one move is one event.
   */
  private readonly stopPageNotification = (event: Event): void => {
    event.stopPropagation()
  }

  /**
   * The composed pagination's request, relayed as this element's own.
   *
   * Stopped rather than allowed to bubble, because two `helix-before-navigate`
   * events for one click would reach a consumer's handler twice: the pagination's, and
   * this element's after it. The one that leaves carries this element's page
   * bounds rather than the inner component's.
   */
  private readonly handleNavigate = (event: HelixBeforeNavigateEvent): void => {
    event.stopPropagation()
    const wanted = Number(event.detail.value)
    if (!Number.isFinite(wanted) || !this.requestPage(wanted)) {
      event.preventDefault()
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-data-table': HelixHeadlessDataTable
  }
}
