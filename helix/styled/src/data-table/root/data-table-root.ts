import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessDataTable } from '@fusion.dev/helix-headless/data-table'
import type { CSSResultGroup, PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as collectionErrorStyles } from '../../shared/collection/error.css.js'
import { styles as collectionStateStyles } from '../../shared/collection/state.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles as recipeStyles } from '../recipes.css.js'
import { styles } from './data-table-root.css.js'
import '../../checkbox/index.js'
import '../../date-input/index.js'
import '../../divider/index.js'
import '../../input/index.js'
import '../../menu/index.js'
import '../../number-input/index.js'
import '../../option/index.js'
import '../../pagination/index.js'
import '../../select/index.js'

/**
 * @summary A table drawn from an array of rows, with sorting, filtering, and paging.
 *
 * @description
 * Rows have hairline rules between them and no fill, and the headings are set
 * apart by weight and color. Helix shows depth with a single border and no
 * elevation, and a header band would be elevation.
 *
 * The grid scrolls in its own box, and the toolbar and footer sit outside it,
 * so the search field stays in place when the columns scroll sideways.
 *
 * `windowed` draws only the rows in view, for a result too long to lay out at
 * once, and the headings stay in place while the rows scroll. It works with or
 * without `paginated` and with either `mode`, so a page or a chunk from a
 * server can be windowed.
 *
 * **The served first page.** `@fusion.dev/helix-styles/helix.css` lays its
 * rows out as the table draws them before it upgrades, and the table shows them until `rows` holds a
 * row. It holds the checkbox column and the pagination's row from the first
 * paint, and takes the widths from `columns`, so nothing moves when the table
 * upgrades or draws its own rows.
 *
 * **Grouped rows** draw each band as a quiet fill across every column, the
 * group's name in the headings' weight and its count muted after it. The
 * headings stick to the top of the box that scrolls the rows, as they do
 * while `windowed`. The `table` part scrolls the columns sideways, so it is
 * that box. Give it a height to scroll in:
 *
 * ```css
 * helix-data-table::part(table) {
 *   max-block-size: 70vh;
 * }
 * ```
 *
 * Where a pane around the table scrolls the rows, set `overflow: visible` on
 * the part, and the headings stick to the pane. The columns then do not
 * scroll sideways. Set `--data-table-heading-position` to `static` to let the
 * headings scroll away with the rows.
 *
 * @since 0.1.0
 * @status stable
 * @category data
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
 * @slot toolbar - Content above the grid, such as a search field or actions.
 *
 * @csspart cell - One cell.
 * @csspart cell-selected - Added to `cell` in a selected row.
 * @csspart drag-preview - A copy of the row a pointer drags by its grip, which follows the pointer in the top layer until the row is let go, with `reorderable-rows`. Hidden from assistive technology.
 * @csspart live - A copy of the empty and loading messages, which screen readers announce when they change. Visually hidden in the styled tier.
 * @csspart table - The grid.
 *
 * @cssproperty --data-table-band-background-color - The fill of the band that leads a group of rows. The faintest wash of the text color by default.
 * @cssproperty --data-table-band-count-color - The color of the count after a group's name in its band.
 * @cssproperty --data-table-bleed - How far a row's fill reaches past its words. Defaults to `--helix-space-row-bleed`, which follows the density, and `--helix-space-fill-outdent`, which does not, inside a `data-keyline` region. No effect with `bleed="none"`.
 * @cssproperty --data-table-block-size - The height of the scrolling box while `windowed`.
 * Ignored otherwise, where the grid is as tall as its rows. It is a fixed height, so a
 * short result keeps the full box with space below it.
 * @cssproperty --data-table-color - The text color of a cell.
 * @cssproperty --data-table-columns - The grid track list for the columns. It overrides the list worked out from the columns.
 * @cssproperty --data-table-detail-padding-block - The space above and below an open row's detail.
 * @cssproperty --data-table-detail-padding-inline - The space at the start and the end of an open row's detail.
 * @cssproperty --data-table-drag-preview-background-color - The fill behind the copy of a row a pointer drags.
 * @cssproperty --data-table-drag-preview-border-color - The color of the edge around the copy of a row a pointer drags.
 * @cssproperty --data-table-drag-preview-border-width - The width of the edge around the copy of a row a pointer drags. None by default, where the shadow lifts it.
 * @cssproperty --data-table-drag-preview-opacity - The opacity of the copy of a row a pointer drags.
 * @cssproperty --data-table-drag-preview-radius - The corner radius of the copy of a row a pointer drags.
 * @cssproperty --data-table-drag-preview-shadow - The shadow that raises the copy of a row a pointer drags over the page.
 * @cssproperty --data-table-dragging-opacity - The opacity of a row being moved, with `reorderable-rows`.
 * @cssproperty --data-table-drop-indicator-color - The color of the line where a moved row would land.
 * @cssproperty --data-table-drop-indicator-size - The thickness of the line where a moved row would land.
 * @cssproperty --data-table-editable-hover-background-color - The fill of an editable cell under the pointer. The well by default.
 * @cssproperty --data-table-editing-background-color - The ground under an open cell's field, which covers the cell beside it where the field needs more room than its column. The page's background by default.
 * @cssproperty --data-table-error-color - The color of the words in the line shown while `error-text` is set.
 * @cssproperty --data-table-flash-color - The wash a row takes when it changes, with `flash-changes`, at its strongest. Defaults to `--helix-color-changed`, the wash every live-update highlight takes.
 * @cssproperty --data-table-footer-gap - The space between the grid and the footer below it.
 * @cssproperty --data-table-footer-item-gap - The space between the pieces of the footer, such as a summary and the pagination.
 * @cssproperty --data-table-grip-color - The color of a row's grip, with `reorderable-rows`.
 * @cssproperty --data-table-grip-disabled-opacity - The opacity of a row's grip while a sort decides the order.
 * @cssproperty --data-table-heading-background-color - The fill behind a heading while `windowed` or grouped.
 * It is opaque, because rows scroll under the sticky heading. Unset otherwise.
 * @cssproperty --data-table-heading-color - The text color of a heading.
 * @cssproperty --data-table-heading-inset - The room above the headings while `sticky-headings` holds them, for a header of the page's own. `0px` by default.
 * @cssproperty --data-table-heading-position - How the headings sit while `windowed` or grouped: `sticky`, the default, keeps them at the top of the box that scrolls the rows, and `static` lets them scroll away.
 * @cssproperty --data-table-indent - How far a tree grid's row header steps in for each level. It defaults to the width of the mark that opens a row.
 * @cssproperty --data-table-message-border-color - The edge of the message under a cell whose value a rule refused. The danger color by default.
 * @cssproperty --data-table-message-border-width - The width of that message's edge.
 * @cssproperty --data-table-message-shadow - The shadow under that message.
 * @cssproperty --data-table-more-border-color - The color of the edge around the button in the `load-more` row.
 * @cssproperty --data-table-more-hover-background-color - The fill behind the button in the `load-more` row while the pointer is over it.
 * @cssproperty --data-table-more-padding-block - The space above and below the words of the button in the `load-more` row.
 * @cssproperty --data-table-more-padding-inline - The space either side of the words of the button in the `load-more` row.
 * @cssproperty --data-table-more-radius - The corner radius of the button in the `load-more` row.
 * @cssproperty --data-table-move-duration - How long a row takes to slide to its new place, or to fade in. Defaults to `--helix-duration-normal`. `0ms` moves nothing.
 * @cssproperty --data-table-move-easing - The curve a row slides and fades in along. Defaults to `--helix-easing-standard`.
 * @cssproperty --data-table-padding-block - The space above and below a cell's content.
 * @cssproperty --data-table-padding-inline - The space on either side of a cell's content.
 * @cssproperty --data-table-pinned-background-color - The fill behind a pinned column's cells, which covers the cells that scroll under them. The page's background by default.
 * @cssproperty --data-table-row-background-color - The fill across a row. A row generates no box, so a `::part(row)` rule sets this for its cells, as `::part(row):hover` does for a hover.
 * @cssproperty --data-table-row-hover-background-color - The fill across a row while the pointer is over it.
 * @cssproperty --data-table-rule-color - The color of the line between rows. It takes a
 * color only, because it fills the color in a border shorthand, and a full border value
 * makes the rule invalid. It is drawn on the cells, because the row is `display: contents`.
 * @cssproperty --data-table-selected-background-color - The fill across a selected row.
 * @cssproperty --data-table-summary-background-color - The fill behind the summary row while `windowed` or grouped, and behind its cells in a pinned column. It is opaque, because rows scroll under it. The page's background by default.
 * @cssproperty --data-table-text - The font size of headings and cells.
 * @cssproperty --data-table-toggle-color - The color of the mark that opens and closes a row of a tree grid.
 * @cssproperty --data-table-toggle-gap - The space between the mark that opens a row of a tree grid and the row's name, also kept by a row with no children.
 * @cssproperty --data-table-toggle-size - The size of the mark that opens and closes a row of a tree grid, and of the room a row with no children keeps for it.
 * @cssproperty --data-table-toolbar-gap - The space between the toolbar and the grid below it.
 * @cssproperty --data-table-unsaved-background-color - The fill of a cell whose change is held unsaved, under `batch-edits`.
 */
@customElement('helix-data-table')
export class HelixDataTable extends HelixHeadlessDataTable {
  /**
   * How far a row's fill reaches past the words, at both ends of the row.
   *
   * By default the words, the headings and the rules stay on the table's own
   * edge, which lines them up with a divider or a heading beside the table, and
   * a band, a hover, a selection or a changed row is drawn `--data-table-bleed`
   * wider on each side, by a negative margin and the same padding, so nothing
   * moves. The parent has to leave that room: inside `overflow: hidden` with no
   * inline padding, the fill is cut at the table's edge.
   *
   * - `inset` keeps the fill off the rules, a gap above and below it, rounded at
   *   both ends as a menu draws its highlight: for a table set inside a card or
   *   a panel of its own, where a fill meeting the lines reads as a band.
   * - `none` ends the fill at the words, for a table set flush in a box with no
   *   room around it.
   *
   * Chosen rows next to each other read as one block in the default and the
   * `inset` form, with no rule across it and no corners inside it.
   */
  @property({ reflect: true })
  bleed?: 'inset' | 'none'

  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    liveStyles,
    collectionStateStyles,
    collectionErrorStyles,
    recipeStyles,
    styles,
  ]

  /**
   * Draws every editable cell's field in the inline look, `emphasis="ghost"`:
   * it reads as text, takes a well under the pointer, and rings inside its own
   * box when it is reached, so the row keeps its height. The headless tier
   * draws the fields and carries no look, so this tier sets the axis on each
   * one it drew.
   */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    for (const editor of this.renderRoot.querySelectorAll<HTMLElement>('[part="editor"]')) {
      if ('emphasis' in editor && !editor.hasAttribute('emphasis')) {
        ;(editor as HTMLElement & { emphasis: string }).emphasis = 'ghost'
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-data-table': HelixDataTable
  }
}
