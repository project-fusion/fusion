import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessList } from '@fusion.dev/helix-headless/list'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as collectionErrorStyles } from '../../shared/collection/error.css.js'
import { styles as collectionStateStyles } from '../../shared/collection/state.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './list-root.css.js'

/**
 * @summary A set of rows, announced as a list.
 *
 * @description
 * `divided` draws rules between rows, so the list reads as one object with
 * divisions. It is off by default, and space alone separates the rows.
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
 * @practice {selectable} Leave `selection-mode` unset for a list you read, and set it for one you choose from or act on. - The rows of an interactive list are grid rows, which hold controls as a list box option cannot.
 * @practice {reordering} In a `reorderable` list, put your rows in the order a reorder reports. - The list moves no element of yours, so your framework keeps the order it rendered.
 * @practice Set `loading` while you fetch the rows `load-more` asks for. - The list asks for nothing more until `loading` clears.
 * @documentation https://fusion.dev/design/components/list
 *
 * @cssproperty --list-bleed - How far a row's fill reaches past its words with `bleed`. Defaults to `--helix-space-row-bleed`, which follows the density, and `--helix-space-fill-outdent`, which does not, inside a `data-keyline` region.
 * @cssproperty --list-drag-preview-background-color - The fill behind the copy of a row a pointer drags.
 * @cssproperty --list-drag-preview-border-color - The color of the edge around the copy of a row a pointer drags.
 * @cssproperty --list-drag-preview-border-width - The width of the edge around the copy of a row a pointer drags. None by default, where the shadow lifts it.
 * @cssproperty --list-drag-preview-opacity - The opacity of the copy of a row a pointer drags.
 * @cssproperty --list-drag-preview-radius - The corner radius of the copy of a row a pointer drags.
 * @cssproperty --list-drag-preview-shadow - The shadow that raises the copy of a row a pointer drags over the page.
 * @cssproperty --list-empty-color - The color of the text in the row shown while the list has no rows.
 * @cssproperty --list-empty-padding - The space around the text in the row shown while the list has no rows.
 * @cssproperty --list-error-color - The color of the text in the row drawn while `error-text` is set.
 * @cssproperty --list-gap - The space between rows.
 * @cssproperty --list-loading-color - The color of the text in the row drawn while `loading` is set.
 * @cssproperty --list-loading-padding - The space around the text in the row drawn while `loading` is set.
 * @cssproperty --list-marker-gutter - The space that the markers of ordered and unordered lists sit in.
 * @cssproperty --list-move-duration - How long a row takes to slide to its new place, or to fade in. Defaults to `--helix-duration-normal`. `0ms` moves nothing.
 * @cssproperty --list-move-easing - The curve a row slides and fades in along. Defaults to `--helix-easing-standard`.
 * @cssproperty --list-rail-inline-size - The width of the rail's track.
 * @cssproperty --list-rail-style - The counter style of the rail's numbers. Takes any `list-style-type`.
 *
 * @replaces ul, ol
 */
@customElement('helix-list')
export class HelixList extends HelixHeadlessList {
  /**
   * Sets the words of its rows on the list's own edge, with each fill reaching past it.
   *
   * The words line up with a divider or a heading beside the list, and a hover, a
   * selection or the current row is drawn `--list-bleed` wider on each side,
   * by a negative margin and the same padding, so nothing moves.
   *
   * **Asked for rather than the default**, because the list is often set flush in
   * a pane that scrolls or clips, a sidebar or a transcript, and there the fill
   * and the focus ring are cut at the pane's edge. The parent leaves the room.
   *
   * Off for an ordered or unordered list, whose marker hangs in the room the
   * bleed would take.
   */
  @property({ reflect: true, type: Boolean })
  bleed = false

  /**
   * Draws a line between rows.
   */
  @property({ reflect: true, type: Boolean })
  divided = false

  /**
   * Where the marker sits.
   *
   * On the styled tier because it is decoration: *that* a list is numbered is a
   * fact about the content, which `kind` carries on the headless tier, and
   * *where the numbers are drawn* is not.
   *
   * - unset draws the platform's marker beside the row, which is what a list of
   *   short rows wants.
   * - `rail` draws the ordinal in a track of its own at the start edge of the
   *   block, so the numbers read as a column and every row's text begins at one
   *   measure, which is how a numbered argument is set.
   *
   * A rail replaces the marker rather than joining it, so it applies to
   * `unordered` too, where it numbers what a bullet did not.
   */
  @property({ reflect: true })
  marker?: 'rail'

  static override styles: CSSResultGroup = [
    liveStyles,
    collectionStateStyles,
    collectionErrorStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-list': HelixList
  }
}
