import {
  customElement,
  formatWords,
  HelixBeforeResizeEvent,
  HelixElement,
  HelixResizedEvent,
  hostAria,
  inlineStep,
  internalsOf,
  isRtl,
  requestChange,
  valueAt,
  words,
} from '@fusion.dev/helix-core'
import { dotsSixVertical, dotsThree } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type ReactiveElement, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import type { ColumnType } from '../column-type.js'
import type {
  ColumnSummaryContext,
  ColumnSummaryName,
  ColumnSummaryReader,
} from './column-summary.js'

export type { ColumnSummaryContext, ColumnSummaryName, ColumnSummaryReader }

/** What a column's `editor` is given to draw a field for an edited cell. */
export interface CellEditorContext {
  /** Puts the old value back and closes the cell. */
  cancel: () => void
  /** Saves a new value, as Enter does on the table's own field. */
  commit: (value: unknown) => void
  /** The row. */
  row: Readonly<Record<string, unknown>>
  /** The value the cell holds now. */
  value: unknown
}

/** Draws the field for an edited cell: anything a Lit template can render. */
export type CellEditor = (context: CellEditorContext) => unknown

/**
 * How a column is read out of a row, once the row is data rather than markup.
 *
 * A function rather than a template, because a `<template>` holding one is what
 * a build step produces and a hand-authored page cannot: the type is the escape
 * hatch and `field` is the path that needs no build. Returning anything Lit can
 * render means a cell can hold a badge, a link or a number, and returning
 * `undefined` falls back to the field.
 */
export type CellReader = (row: Readonly<Record<string, unknown>>) => unknown

/**
 * @internal What a table hands a column to draw its menu: the menu, holding the
 * button the column draws. The table draws the menu, so a page that only uses
 * `Table` carries no menu code.
 */
export type ColumnMenuDrawer = (
  column: HelixHeadlessTableColumn,
  button: TemplateResult,
) => TemplateResult

/* Re-exported, so the family's entry still offers it: Data Table imports it
   from `edge.ts`, which registers nothing. */
export { edgeOf } from '../edge.js'

const SUMMARIES: readonly ColumnSummaryName[] = ['average', 'count', 'max', 'min', 'sum']

/**
 * @summary One column of a table: its heading, its width, and the field it reads from each row.
 *
 * @description
 * Each column provides both its heading and its grid track. Adding a column
 * adds a track, and removing one removes it. `Table`'s `columns` is applied one
 * track at a time to the columns declared under it:
 *
 * - A heading name in the list affects only its own column's width.
 * - A list longer or shorter than the columns is trimmed or shared.
 * - A column's own `width` overrides the track in its place.
 *
 * This protects the table from a track list that contains the headings by
 * mistake, which is invalid CSS that the grid ignores silently, drawing the
 * whole table as one column.
 *
 * Every per-column setting goes on the column, so `DataTable` needs no column
 * configuration object:
 *
 * - `field` names the key the cell reads.
 * - `sortable` lets people sort by the column.
 * - `text-align` sets which edge the values line up against.
 * - `cell` takes a function for anything `field` alone cannot express.
 * - `summary` adds the column up, in a `DataTable`.
 *
 * The same element works in both `Table` and `DataTable`. It is identified by a
 * flag, so the two roots share nothing else.
 *
 * The column generates no box of its own, the same as a row. The heading is a
 * grid item of the table, so it lines up with the cells below it.
 *
 * `hidden` takes the column out of the grid, both its heading and its track, so
 * the other columns keep their widths and every row keeps its cells under their
 * headings. `hidden="until-found"` keeps the track and leaves the heading
 * drawn, as it does on every Helix element. `DataTable` leaves out the cells
 * under a hidden column. In a `Table` the cells are markup you wrote, so hide
 * them with the column: a row with more cells than the table has tracks wraps
 * onto the next line.
 *
 * A heading that does something holds a control. In a `Table` a column
 * header is not focusable, so a sortable heading contains a `<button>`, which
 * is the pattern for a sortable table and the only way to reach the sort by
 * keyboard. In a `DataTable` the heading is a cell of the grid, reached with
 * the arrow keys, and its controls with Enter or F2. A resizable column has a
 * `separator` on its end edge, moved by dragging or with the arrow keys. In a
 * table with reorderable columns, each column has a grip that the table moves.
 *
 * A sortable heading draws two chevrons after its words. The chevron for the
 * current direction takes the heading's ink, so you can see which columns sort
 * and which way the table is sorted.
 *
 * `menu` adds a small button after the chevrons, in a `DataTable`. The button
 * opens a menu of what you can do with the column, and a press anywhere else on
 * the heading still sorts. `DataTable` describes the rows.
 *
 * @since 0.1.0
 * @status stable
 * @aliases Column header, Th
 * @documentation https://fusion.dev/design/components/table
 *
 * @slot - The heading.
 *
 * @event {HelixBeforeResizeEvent} helix-before-resize - The column is about to be resized, with the requested width. Cancelable: cancel it to keep the current width.
 * @event {HelixResizedEvent} helix-resized - Fired after the column is resized, with the new width.
 *
 * @csspart column - The heading cell.
 * @csspart grip - The handle for moving the column, when the table allows it.
 * @csspart grip-mark - The icon on the grip.
 * @csspart menu-button - The button that opens the column's menu, with `menu` in a `DataTable`.
 * @csspart menu-mark - The icon on the menu button.
 * @csspart resizer - The edge that is dragged to change the width, when the column is resizable.
 * @csspart sort - The button that a sortable heading renders as.
 * @csspart sort-down - The lower chevron of `sort-mark`, which shows a descending sort.
 * @csspart sort-order - The heading's place in the order, while the table sorts by several columns.
 * @csspart sort-mark - The two chevrons on a sortable heading. To remove them, set `display: none` on this part.
 * @csspart sort-up - The upper chevron of `sort-mark`, which shows an ascending sort.
 *
 * @cssproperty --table-column-pin-offset - How far a pinned column's heading stays from its end of the row, in pixels: the width of the pinned columns before it. The column writes it on `column` while a `DataTable` pins it.
 *
 * @cssstate has-menu - While the heading draws its menu button.
 * @cssstate pinned-end - While a `DataTable` pins the column to the end of the row.
 * @cssstate pinned-start - While a `DataTable` pins the column to the start of the row.
 * @cssstate sorted-ascending - While the table is sorted by this column, smallest first.
 * @cssstate sorted-descending - While the table is sorted by this column, largest first.
 */
@customElement('helix-headless-table-column')
export class HelixHeadlessTableColumn extends HelixElement {
  /**
   * The key this part's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-table-column': { resizeLabel: '{name} anpassen' } })`.
   */
  static words = 'helix-table-column'

  /**
   * A function that reads the cell's content from a row, for cells that `field`
   * alone cannot read.
   *
   * A property and not an attribute, because it is a function. Set it from a Lit
   * template with `.cell=${...}`, or assign it in script. A column with neither
   * this nor a `field` renders an empty cell rather than the whole row stringified,
   * which is the failure mode of guessing.
   */
  @property({ attribute: false })
  cell: CellReader | undefined = undefined

  /**
   * A function that reads the value used for sorting and filtering, when it
   * differs from the cell.
   *
   * **The one that is easy to leave out and expensive to add later.** A cell
   * showing `2.4 MB` sorts as a string unless something says the underlying value
   * is a number, so `12 kB` sorts above `2.4 MB` and the column looks broken
   * while every value in it is right. Left unset this is the field, which is the
   * correct default: the raw value is what an API sorted by.
   */
  @property({ attribute: false })
  compare: CellReader | undefined = undefined

  /**
   * Lets a reader edit the column's cells, in a `DataTable`.
   *
   * Enter, F2, a double click, or typing opens a cell in the field the
   * column's `type` picks: a text field, a number field, a date field, or a
   * select of an enum column's values. A boolean toggles in place. Enter saves
   * and moves down, Tab saves and moves to the next cell, leaving the cell
   * saves, and Escape puts the old value back. `required`, `min`, `max`,
   * `pattern` and `validate` check the value first. Set `rowEditable` to
   * decide row by row.
   */
  @property({ type: Boolean })
  editable = false

  /**
   * A function that draws your own field for an edited cell, in place of the
   * one the column's `type` picks. It is given the row, the value, and
   * `commit` and `cancel`: call `commit` with the new value to save it, and
   * `cancel` to put the old one back. Enter, Tab and Escape on your field
   * work as they do on the table's own.
   */
  @property({ attribute: false })
  editor: CellEditor | undefined = undefined

  /**
   * The key this column reads out of a row.
   *
   * Dot paths resolve, so `field="owner.name"` reads a nested value: a result
   * from an API arrives shaped the way the API shaped it, and requiring a flat
   * row would push a mapping pass onto every consumer.
   *
   * **It is also the sort and filter identity**, which is why sorting is by
   * field and not by column index: a reordered or hidden column would otherwise
   * change what `sort="2:asc"` means, and a sort that means something different
   * after a column moves is a sort a consumer cannot store in a URL.
   *
   * Empty on a column that is purely presentational, an actions column say, and
   * such a column is never sortable however it is marked.
   */
  @property()
  field = ''

  /**
   * Offers the column as a filter, in a `DataTable` bound to a `FilterInput`.
   * The field lists the column with the comparisons its `type` offers, and an
   * enum column lists its values with how many rows hold each.
   */
  @property({ type: Boolean })
  filterable = false

  /** The largest value an edited cell may hold: a number, or a date as `YYYY-MM-DD`. */
  @property()
  max = ''

  /**
   * Draws a button in the heading that opens a menu of what you can do with the
   * column, in a `DataTable`.
   *
   * The menu offers sorting where the column is `sortable`, moving where the
   * table is `reorderable`, and hiding. It needs a `field`, and a `Table` ignores
   * it.
   */
  @property({ type: Boolean })
  menu = false

  /**
   * The accessible name of the menu button. `{name}` is the heading text, and
   * `{named}` is `no` for a column without one.
   */
  @words
  @property({ attribute: 'menu-label' })
  menuLabel = '{named, select, no {Column menu} other {{name} column menu}}'

  /** The smallest value an edited cell may hold: a number, or a date as `YYYY-MM-DD`. */
  @property()
  min = ''

  /**
   * The narrowest a `DataTable` can be with this column showing, as a length
   * in `px`, `rem` or `em`, such as `40rem`. While the table is narrower, it
   * leaves the column out: its heading, its track and its cells.
   *
   * Give the columns a reader can do without the widest minimums, so they go
   * first as the table narrows. The columns that stay keep their widths and
   * their edges, and every row keeps its cells under their headings, as with
   * `hidden`. A column left out is not in the grid at all, so `aria-colcount`
   * counts the columns that show and a screen reader moves among those alone.
   * Widen the table and the column comes back in its place.
   *
   * The table measures its own box, so a server draws every column and the
   * page leaves out what does not fit once it runs. A percentage or a
   * viewport unit is no width of the table, and leaves the column in. One
   * column always shows. Left unset, the column shows at any width. A `Table`
   * ignores it, since its cells are markup you wrote.
   */
  @property({ attribute: 'min-table-width' })
  minTableWidth = ''

  /**
   * The accessible name of the grip that moves the column. `{name}` is the
   * heading text, and `{named}` is `no` for a column without one, so the
   * sentence for it can name the column another way.
   *
   * **Every word a column speaks is a property**, so a table in another
   * language hears its own rather than English around its own headings.
   */
  @words
  @property({ attribute: 'move-label' })
  moveLabel = '{named, select, no {Move column} other {Move {name}}}'

  /** A pattern an edited text cell matches whole, as an input's `pattern` is matched. */
  @property()
  pattern = ''

  /** Whether an edited cell may be left empty. */
  @property({ type: Boolean })
  required = false

  /**
   * Whether the column can be resized.
   *
   * By dragging the edge at the end of the heading, or with the arrow keys once
   * it has focus, a step at a time and four with Shift. The width lands in
   * `width` as pixels, and `helix-before-resize` asks first, so a consumer who
   * stores the widths can take the decision.
   */
  @property({ type: Boolean })
  resizable = false

  /**
   * The accessible name of the separator that resizes the column. `{name}` is
   * the heading text, and `{named}` is `no` for a column without one.
   */
  @words
  @property({ attribute: 'resize-label' })
  resizeLabel = '{named, select, no {Resize column} other {Resize {name}}}'

  /**
   * A function that decides whether a row's cell in this column can be
   * edited, for a column that is `editable`. Given the row, it returns `true`
   * or `false`. A property only, being a function.
   */
  @property({ attribute: false })
  rowEditable: ((row: Readonly<Record<string, unknown>>) => boolean) | undefined = undefined

  /**
   * Makes this column's cells the headers of their rows, in `DataTable`.
   *
   * A screen reader moving along a row or down a column names the row by its
   * row header, so the cell that identifies a row, a file's name say, is the
   * one to mark. Where no column sets it, `DataTable` makes the first column
   * with a `field` the row header. A `Table`'s cells are your markup, so there
   * a cell is a row header through its own `header` attribute.
   */
  @property({ attribute: 'row-header', type: Boolean })
  rowHeader = false

  /**
   * Searches the column's values, in a `DataTable`. While no column sets it,
   * the search reads every column with a `field`. Once one does, it reads only
   * the columns that set it, so a search for a name does not match an id.
   */
  @property({ type: Boolean })
  searchable = false

  /**
   * Whether the table can be sorted by this column.
   *
   * Ignored without a `field`, and silently: a column with nothing to sort by
   * has no order to offer, and refusing loudly would mean an actions column
   * carrying `sortable` breaks a table rather than doing nothing.
   *
   * **Reflected, because a stylesheet selects on it.** `@fusion.dev/helix`
   * gives a data table's sortable headings a pointer through
   * `::slotted(helix-table-column[sortable])`, and set as a property, which is
   * how React sets it, an unreflected `sortable` left no attribute to match.
   * `false` reflects as no attribute at all, so an unset column writes nothing
   * onto its host.
   */
  @property({ reflect: true, type: Boolean })
  sortable = false

  /**
   * What the column says about many rows at once, in a `DataTable`: `sum`,
   * `average`, `min`, `max`, or `count`, which is how many rows hold a value.
   *
   * It is drawn under the column in a row after the last one, and in the band
   * of each group. It reads the value the column sorts by, so a cell that shows
   * "2.4 MB" adds up its bytes. A value that is no number, such as `1,200`
   * with its comma, is left out of `sum` and `average`.
   *
   * Set a function for a sum of your own, or to write one as the cells do. It
   * is given each of the five, the `rows`, and the `group`'s key, and returns
   * anything a Lit template can render, or nothing to draw nothing there.
   * `sum` and `average` are `undefined` where no value is a number:
   *
   * ```js
   * column.summary = ({ sum }) => money(sum ?? 0)
   * ```
   *
   * A `Table` ignores it, since its cells are markup you wrote.
   */
  @property()
  summary?: ColumnSummaryName | ColumnSummaryReader

  /**
   * Which edge the values line up against.
   *
   * **Text alignment, and the name says so.** `Flex` and `Grid` ask the CSS
   * box-alignment question, where a thing sits in a container, and they are
   * named for the properties they mirror; this is `text-align` down a column of
   * values, and `Dialog` answers the same question under the same name. One
   * word for both questions is how a consumer who learned it on a layout writes
   * it here and gets no error, a value a component does not have leaving the
   * default in place and looking deliberate.
   *
   * `end` is what a column of numbers wants, so digits of the same magnitude
   * sit above each other. Left unset the cell inherits the table's own
   * alignment, which is `start` for text in either writing direction.
   * `DataTable` aligns the cells it draws. A `Table`'s cells are markup the
   * consumer wrote, so the table writes nothing onto them: it publishes the
   * edge to each cell under this column as `--table-cell-align`, which
   * `@fusion.dev/helix` reads. The heading is this element's own, and
   * `@fusion.dev/helix` sets it to the same edge in either table. `end` is the
   * inline end, so in a right-to-left table it is the left.
   *
   * **Reflected, because the heading is drawn by a stylesheet and has no other
   * way to learn it.** Set as a property, which is how React sets it, an
   * unreflected edge left no attribute to select on, so the heading stayed at
   * the start over a column of digits set to the end. It is the author's
   * declaration and nothing moves it afterwards, so an attribute cannot come to
   * disagree with the element, which is the reason `open` records a custom
   * state instead. No default, so an unset column writes nothing onto its host.
   */
  @property({ attribute: 'text-align', reflect: true })
  textAlign?: 'center' | 'end' | 'start'

  /**
   * What the column holds: `text`, `number`, `date`, `enum` or `boolean`.
   *
   * In a `DataTable` the type picks the comparisons the column's filter
   * offers. Text is contains, is, is not and is empty. Numbers compare as
   * numbers, with between. Dates compare by the day, with before, after and
   * between. An enum is any of or none of its values, and the table counts how
   * many rows hold each value. A boolean is yes or no. Left unset, the column
   * holds text.
   */
  @property()
  type?: ColumnType

  /**
   * A function that checks an edited cell's value, after `required`, `min`,
   * `max` and `pattern`. Given the value and the row, it returns a message to
   * refuse the value with, or nothing to accept it, or a promise of either. A
   * property only, being a function.
   */
  @property({ attribute: false })
  validate:
    | ((
        value: unknown,
        row: Readonly<Record<string, unknown>>,
      ) => string | undefined | PromiseLike<string | undefined>)
    | undefined = undefined

  /**
   * Where the content of this column's cells sits from top to bottom, when a
   * row is taller than it: `start`, `center` or `end`.
   *
   * **Unset follows the table**, which centers, so a line of text beside a
   * taller grip, tag or button sits on the row's middle rather than riding at
   * its top. `start` keeps a column of long, wrapping text against the top
   * edge, where a reader begins it. Reflected and written to each cell as
   * `text-align` is, for the same reasons.
   */
  @property({ attribute: 'vertical-align', reflect: true })
  verticalAlign?: 'center' | 'end' | 'start'

  /**
   * The track this column takes, as CSS.
   *
   * A single track value, so anything valid in `grid-template-columns` works:
   * `16rem`, `auto`, `minmax(0, 2fr)`. Left unset the column takes the track in
   * its place in a `Table`'s `columns`, where that table sets one, and
   * otherwise shares what is left over equally, as `minmax(max-content, 1fr)`.
   * Set here, it wins over that list, which is what lets a reader resize a
   * column in a table that set one.
   *
   * **A `Table` fits the columns that set neither to what they hold.** Once
   * any of them holds a sentence, the columns of short values keep
   * `max-content` and the columns of sentences wrap, above a floor of `14ch`,
   * each taking a share of the room in proportion to its text. A table of
   * values alone keeps the default.
   *
   * **The floor is `max-content`, never `0` and never `min-content`.** A zero
   * floor lets a track shrink under its own content: at 375 the columns squeeze
   * to 75px and `eu-central-1` wraps across lines, which reads as corrupt data
   * rather than as a table that ran out of room. A `min-content` floor still
   * breaks it, a hyphen being a wrap opportunity.
   *
   * The overflow has somewhere to go: `@fusion.dev/helix` scrolls the table's
   * own box, so a long value pushes past the container and the table scrolls
   * instead of the value being destroyed. Measured at 375: tracks of 192, 89 and
   * 102 against a 343 box, so the table scrolls 384 and the page does not move.
   *
   * A column of sentences does not pay for this: the table sees the sentences
   * and lets that column wrap. A headless consumer owns the overflow either
   * way, that being paint, and gets the honest track list.
   */
  @property()
  width = ''

  /**
   * The text screen readers announce for the column's width. `{width}` is
   * the width in pixels, written in the locale, and each language writes the
   * forms it has.
   */
  @words
  @property({ attribute: 'width-label' })
  widthLabel = '{width, plural, one {# pixel} other {# pixels}}'

  /**
   * @internal Read by a parent to identify its children across the light DOM,
   * which is cheaper than `instanceof` and is why this is public rather than
   * protected. Not a consumer's to read or set.
   */
  readonly isTableColumn = true

  /**
   * @internal Which way this column is currently ordered, written by the table
   * that owns the sort. Not a consumer's to set: the sort lives on the table,
   * and a column that disagreed with it would announce an order the rows are
   * not in.
   */
  @state()
  sorted: 'ascending' | 'descending' | undefined = undefined

  /**
   * @internal Whether the table this sits in lets a reader move it, written by
   * that table. Not a consumer's to set: the order is the table's, and a grip
   * on a column the table will not move is a control that does nothing.
   */
  @state()
  movable = false

  /**
   * @internal The end of the row this column is pinned to, written by the
   * `DataTable` whose view pins it. Not a consumer's to set: `view.columns`
   * is the setting.
   */
  @state()
  pinned: 'end' | 'start' | undefined = undefined

  /**
   * @internal How far from its end of the row a pinned column stays, in
   * pixels: the width of the pinned columns before it. Written by the table.
   */
  @state()
  pinOffset = 0

  /**
   * @internal Whether the column is a cell of a grid that moves focus between
   * its cells, written by that table. Not a consumer's to set.
   *
   * **The heading's box takes the role and the focus.** The column element has
   * no box, being `display: contents`, and an element with no box cannot be
   * focused, so in a grid the `columnheader` role, `aria-sort` and the focus all
   * go to `[part="column"]`, and the controls on it leave the tab order.
   */
  @state()
  gridCell = false

  /**
   * @internal Whether the heading is the grid's one tab stop, written by the
   * table that sets `gridCell`. Not a consumer's to set.
   */
  @state()
  tabStop = false

  /**
   * @internal Which end of the row the heading is drawn at, written by a
   * `DataTable`: `start` for the first, `end` for the last, `start end` for
   * a heading that is both, and empty between them. A table that puts its
   * columns in order by assigning them has no selector that finds its first
   * heading, so it says so here, and the styled tier draws the row's reach
   * past that heading. Not a consumer's to set.
   */
  @state()
  edge: '' | 'end' | 'start' | 'start end' = ''

  /**
   * @internal The sort said in words on the sort button, written by the table
   * on Android, where TalkBack reads no `aria-sort`. Empty elsewhere. Not a
   * consumer's to set: the table's `sorted-label` holds the words.
   */
  @state()
  sortWords = ''

  /**
   * @internal The heading's place among the columns a `DataTable` sorts by, from
   * 1, and 0 while there is one or none. Not a consumer's to set.
   */
  @state()
  sortOrder = 0

  /**
   * @internal The sort said in words on the heading's cell, for a column that
   * is not the first in the order and so carries no `aria-sort` of its own.
   * Not a consumer's to set.
   */
  @state()
  orderWords = ''

  /**
   * @internal Draws the menu around the button, written by a table that offers
   * one. Not a consumer's to set: `menu` is the setting.
   */
  @state()
  menuDrawer: ColumnMenuDrawer | undefined = undefined

  /**
   * @internal What the menu shows, written by the table that draws it. Not a
   * consumer's to set. The table's own state changes nothing here, and this is
   * what draws the rows again when it does.
   */
  @state()
  menuFacts = ''

  /** How wide the heading drew, for the separator to report. */
  @state()
  private drawn = 0

  /** Where a drag of the separator started, while one is running. */
  private resizing: { from: number; start: number } | undefined

  /** Watches the heading's width, which changes with the table as well as with a drag. */
  private watcher: ResizeObserver | undefined

  /** Watches `hidden`, which is the platform's attribute and no property of this element's. */
  private hiding: MutationObserver | undefined

  /**
   * The narrowest width a column can be dragged to, in pixels.
   *
   * Three characters and the inset around them. Narrower and the heading has
   * nothing left to be read by, and the separator is a grab target with no
   * column beside it.
   */
  static readonly NARROWEST = 48

  /** The step the arrow keys move the separator by, in pixels. */
  static readonly STEP = 16

  /** The track this column contributes, resolved. */
  get track(): string {
    return this.width || 'minmax(max-content, 1fr)'
  }

  /**
   * @internal Whether this column takes a track, read by the table that holds
   * it. Not a consumer's to read: `hidden` is the setting. Read off the
   * attribute the way `HelixElement` hides a host, so the table drops a track
   * exactly when the heading stops being drawn.
   */
  get shown(): boolean {
    const hidden = this.getAttribute('hidden')
    return hidden === null || hidden === 'until-found'
  }

  /**
   * Whether the table can be sorted by this column, which needs `sortable` and
   * a `field`.
   */
  get canSort(): boolean {
    return this.sortable && this.field !== ''
  }

  /**
   * The value this column shows for a row.
   *
   * `cell` first, then the field. An explicit reader that returns `undefined` is
   * treated as declining rather than as an answer, so a formatter can hand the
   * default back for the rows it has nothing to say about.
   */
  read(row: Readonly<Record<string, unknown>>): unknown {
    const rendered = this.cell?.(row)
    return rendered === undefined ? valueAt(row, this.field) : rendered
  }

  /**
   * The value this column sorts and filters by for a row, which can differ from
   * what it shows.
   */
  order(row: Readonly<Record<string, unknown>>): unknown {
    const compared = this.compare?.(row)
    return compared === undefined ? valueAt(row, this.field) : compared
  }

  /** @internal What `summary` says about the rows a table hands it, read by that table. */
  summarize(context: ColumnSummaryContext): unknown {
    const { summary } = this
    if (typeof summary === 'function') {
      return summary(context)
    }
    return summary && SUMMARIES.includes(summary) ? context[summary] : undefined
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* **`aria-sort` is not decoration.** A `columnheader` a reader can reorder
       by has to say which way it is ordered and which headers are orderable at
       all, or the whole affordance exists only for a reader who can see the rows
       move. `none` on the sortable ones that are not currently the sort is the
       part that carries the second half: it is what tells a screen reader this
       column can be sorted, where an absent attribute says nothing.

       Off the internals rather than the attribute, for the same reason the role
       is: it is this element's own semantics rather than markup a consumer
       wrote, and an attribute here is one more thing hydration can disagree
       about. */
    /* **Named by its words alone where it holds controls.** A header takes its
       name from its content, and a grip and a separator are content: "Move File
       File 412 pixels" was the name every cell under it was read with. The
       controls keep their own names. */
    const named = this.movable || this.resizable || this.drawsMenu
    const host = !this.gridCell
    hostAria(internalsOf(this), {
      label: host && named ? this.name : '',
      role: host ? 'columnheader' : '',
    })
    /* Set here rather than through `hostAria`, which carries the four semantics
       every family needs and not this one. */
    internalsOf(this).ariaSort = host && this.canSort ? (this.sorted ?? 'none') : null
    /* And the same fact as a custom state, because ARIA is not a style hook.
       Whoever draws this column draws the caret, and had nothing to draw it
       from: no state and no part told the sorted column from the rest, so the
       only way to it was listening for `helix-before-sort` and reading the order back a
       microtask later, which is a lot of machinery for one glyph. */
    /* Through `toggleState`, which carries the feature test, the way
       `pagination-root.ts` does in this same hook. Safari below 17.4 and
       Firefox below 126 have no `CustomStateSet`, and there
       `internals.states.delete` is a `TypeError` thrown from `willUpdate`: the
       column would fail to render rather than render without a caret. Each
       name written out, since a state is read from the source as a literal. */
    this.toggleState('has-menu', this.drawsMenu)
    this.toggleState('sorted-ascending', this.sorted === 'ascending')
    this.toggleState('sorted-descending', this.sorted === 'descending')
    this.toggleState('pinned-start', this.pinned === 'start')
    this.toggleState('pinned-end', this.pinned === 'end')
  }

  /**
   * @internal The box a grid focuses for this heading, read by the table that
   * sets `gridCell`. Not a consumer's to call.
   */
  get cellBox(): HTMLElement | null {
    return this.partNamed('column')
  }

  /**
   * @internal The controls on the heading, in order, read by the table that
   * sets `gridCell` to move focus into them. Not a consumer's to call.
   */
  get controls(): HTMLElement[] {
    return ['grip', 'sort', 'menu-button', 'resizer'].flatMap((name) => {
      const control = this.partNamed(name)
      return control ? [control] : []
    })
  }

  /**
   * @internal Opens the column's menu with focus on its first row, read by the
   * table that draws it. Not a consumer's to call.
   */
  openMenu(): void {
    const button = this.partNamed('menu-button')
    button?.focus()
    button?.click()
  }

  /** Whether the heading holds a menu button: `menu`, in a table that draws the menu. */
  get drawsMenu(): boolean {
    return this.menu && this.menuDrawer !== undefined
  }

  /** The words of the heading, for naming the controls on it. */
  private get name(): string {
    /* `?? ''` is the server, where the element shim has no text to read. */
    return this.textContent?.trim() ?? ''
  }

  override connectedCallback(): void {
    super.connectedCallback()
    if (typeof ResizeObserver !== 'undefined') {
      this.watcher = new ResizeObserver(([entry]) => {
        this.drawn = Math.round(entry?.borderBoxSize?.[0]?.inlineSize ?? 0)
      })
      /* On a reconnect the heading is already drawn and `firstUpdated` will not
         run again, so the new observer is given it here. */
      this.observeHeading()
    }
    /* `hidden` changes which tracks the table lays out, and nothing here
       renders differently for it, so no property of this element's carries it
       to `updated`. Watched the way `text-align` and `width` are passed on. */
    if (typeof MutationObserver !== 'undefined') {
      this.hiding = new MutationObserver(() => this.tellHolder())
      this.hiding.observe(this, { attributeFilter: ['hidden'] })
    }
  }

  private observeHeading(): void {
    const heading = this.partNamed('column')
    if (heading) {
      this.watcher?.observe(heading)
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.watcher?.disconnect()
    this.hiding?.disconnect()
    this.hiding = undefined
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated?.(changed)
    this.observeHeading()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    /* **The table reads this column in its own render, and a property changing
       here is nothing the table hears.** A resize in a `Table` moved the
       separator and left the track where it was, the track list being composed
       from every column's width once and never again, and the cells under a
       column take their edge from the same render. Asked of whatever holds
       the column rather than of a table by name: both tables are Lit elements
       that read it when they render, and a column held by anything else has
       nobody to tell. */
    if (
      changed.has('menu') ||
      changed.has('minTableWidth') ||
      changed.has('summary') ||
      changed.has('textAlign') ||
      changed.has('verticalAlign') ||
      changed.has('width')
    ) {
      this.tellHolder()
    }
  }

  /** Asks whatever holds this column to render, since it reads the column when it does. */
  private tellHolder(): void {
    ;(this.parentElement as Partial<ReactiveElement> | null)?.requestUpdate?.()
  }

  /**
   * Asks for a width, in pixels, no narrower than a column can be read at.
   *
   * Through the same request every controlled value here uses: announced, and
   * applied only where nobody refused it.
   */
  private resizeTo(px: number): void {
    const next = `${Math.max(HelixHeadlessTableColumn.NARROWEST, Math.round(px))}px`
    if (next === this.width) {
      return
    }
    requestChange({
      apply: (value) => {
        this.width = value
        this.dispatchEvent(new HelixResizedEvent({ value }))
      },
      event: (value) => new HelixBeforeResizeEvent({ value }),
      host: this,
      next,
    })
  }

  /** Which way a drag grows the column, in this writing direction. */
  private get forward(): number {
    return isRtl(this) ? -1 : 1
  }

  private readonly handleResizeStart = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return
    }
    event.preventDefault()
    /* Captured so the drag keeps coming here once the pointer leaves the strip,
       and allowed to fail: a pointer the browser no longer counts as active
       throws, and losing the capture costs a drag that stops at the edge. */
    try {
      ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    } catch {
      /* The drag still works while the pointer stays over the strip. */
    }
    this.resizing = { from: event.clientX, start: this.drawn }
  }

  private readonly handleResizeMove = (event: PointerEvent): void => {
    if (this.resizing) {
      this.resizeTo(this.resizing.start + (event.clientX - this.resizing.from) * this.forward)
    }
  }

  private readonly handleResizeEnd = (): void => {
    this.resizing = undefined
  }

  /**
   * The separator's keys: a step each way, four with Shift, and Home for the
   * narrowest. Arrows follow the writing direction, so the one pointing away
   * from the heading's start always widens it.
   */
  private readonly handleResizeKey = (event: KeyboardEvent): void => {
    const step = HelixHeadlessTableColumn.STEP * (event.shiftKey ? 4 : 1)
    const grow = inlineStep(this, event.key)
    if (grow !== 0) {
      event.preventDefault()
      this.resizeTo(this.drawn + grow * step)
    } else if (event.key === 'Home') {
      event.preventDefault()
      this.resizeTo(HelixHeadlessTableColumn.NARROWEST)
    }
  }

  protected override render(): TemplateResult {
    const name = this.name
    const named = { name, named: name ? 'yes' : 'no' }
    const grid = this.gridCell
    /* In a grid the controls leave the tab order, which has one stop: the cell
       holding them. A reader reaches them with Enter or F2. */
    const control = grid ? '-1' : nothing
    /* The width the separator reports, held to its own range, so the number and
       its words agree for a heading not drawn yet or drawn narrower than the
       floor. */
    const width = Math.min(4096, Math.max(HelixHeadlessTableColumn.NARROWEST, this.drawn))
    const hasMenu = this.drawsMenu
    return html`<span
      part="column"
      style=${this.pinned ? `--table-column-pin-offset: ${this.pinOffset}px` : nothing}
      role=${grid ? 'columnheader' : nothing}
      data-edge=${this.edge || nothing}
      tabindex=${grid ? (this.tabStop ? '0' : '-1') : nothing}
      aria-sort=${grid && this.canSort ? ((this.sortOrder > 1 ? undefined : this.sorted) ?? 'none') : nothing}
      aria-description=${this.orderWords || nothing}
      aria-label=${grid && (this.movable || this.resizable || hasMenu) && name ? name : nothing}
    >${
      this.movable
        ? html`<button part="grip" type="button" tabindex=${control} aria-label=${formatWords(this, 'moveLabel', named)}>
            <svg aria-hidden="true" fill="currentColor" part="grip-mark" viewBox=${dotsSixVertical.viewBox}>
              ${unsafeSVG(dotsSixVertical.content)}
            </svg>
          </button>`
        : nothing
    }${
      this.canSort
        ? html`<button part="sort" type="button" tabindex=${control} aria-description=${this.sortWords || nothing}><slot></slot><svg aria-hidden="true" fill="none" part="sort-mark" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9" viewBox="0 0 18 18">
            <path d="M5.5 7.2 9 3.7l3.5 3.5" part="sort-up" />
            <path d="M5.5 10.8 9 14.3l3.5-3.5" part="sort-down" />
          </svg>${this.sortOrder > 0 ? html`<span aria-hidden="true" part="sort-order">${this.sortOrder}</span>` : nothing}</button>`
        : html`<slot></slot>`
    }${
      hasMenu
        ? this.menuDrawer?.(
            this,
            html`<button
              part="menu-button"
              slot="trigger"
              type="button"
              tabindex=${control}
              aria-label=${formatWords(this, 'menuLabel', named)}
            >
              <svg aria-hidden="true" fill="currentColor" part="menu-mark" viewBox=${dotsThree.viewBox}>
                ${unsafeSVG(dotsThree.content)}
              </svg>
            </button>`,
          )
        : nothing
    }${
      this.resizable
        ? html`<span
            part="resizer"
            role="separator"
            tabindex=${grid ? '-1' : '0'}
            aria-label=${formatWords(this, 'resizeLabel', named)}
            aria-orientation="vertical"
            aria-valuemin=${HelixHeadlessTableColumn.NARROWEST}
            aria-valuemax="4096"
            aria-valuenow=${width}
            aria-valuetext=${formatWords(this, 'widthLabel', { width })}
            @keydown=${this.handleResizeKey}
            @pointerdown=${this.handleResizeStart}
            @pointermove=${this.handleResizeMove}
            @pointerup=${this.handleResizeEnd}
            @pointercancel=${this.handleResizeEnd}
          ></span>`
        : nothing
    }</span>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-table-column': HelixHeadlessTableColumn
  }
}
