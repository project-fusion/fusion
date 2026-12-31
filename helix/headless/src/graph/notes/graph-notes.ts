import { customElement, HelixElement, SCROLLER_RULE, VIRTUAL_RULE } from '@fusion.dev/helix-core'
import { html, nothing, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { ForBinding } from '../../binding.js'
import type { GraphNotesPlace, HelixHeadlessGraph } from '../root/graph-root.js'
import { drawGraphNotes, filterMark } from './draw-notes.js'

/** Finds the Graph the notes belong to, and takes its search and list while it does. */
class NotesBinding extends ForBinding<HelixHeadlessGraph> {
  protected override accepts(element: Element | null): element is HelixHeadlessGraph {
    return typeof (element as Partial<HelixHeadlessGraph> | null)?.placeNotes === 'function'
  }

  /** The Graph draws the notes in its own update, so there is nothing to ask for. */
  protected override changed(): void {
    this.target?.placeNotes(this.host as unknown as GraphNotesPlace)
  }

  protected override followed(
    next: HelixHeadlessGraph | null,
    before: HelixHeadlessGraph | null,
  ): void {
    const place = this.host as unknown as GraphNotesPlace
    before?.placeNotes(place, false)
    next?.placeNotes(place)
  }
}

/**
 * @summary A Graph's search and list of notes, placed outside its frame, such as in a Stage's panel.
 *
 * @description
 * Set `for` to the id of a `Graph`, and put this in a Stage Panel over it. The
 * frame then leaves out its own list, and its Notes button with `no-panel`,
 * and the drawing takes the whole frame.
 *
 * ```html
 * <helix-stage>
 *   <helix-graph id="notes" label="Research notes" no-panel>
 *     <div></div>
 *   </helix-graph>
 *   <helix-stage-panel label="Notes" slot="end">
 *     <helix-graph-notes for="notes"></helix-graph-notes>
 *   </helix-stage-panel>
 * </helix-stage>
 * ```
 *
 * It is the same list with the same keys and words. The search, the selection,
 * and every label stay the Graph's, so set them there. Keep `no-panel` on the
 * Graph, so the server does not draw a list there first.
 *
 * One of these holds a Graph's list at a time. A second one for the same Graph
 * is empty until the first leaves the page.
 *
 * @since 0.327.0
 * @status experimental
 * @category media
 * @aliases Graph list, Graph search, Notes panel
 * @documentation https://fusion.dev/design/components/graph
 *
 * @slot empty - What is shown when the list holds no notes. Defaults to the Graph's `empty-text`.
 * @slot filter-icon - The icon in the search field. Defaults to a magnifying glass.
 * @slot loading - What is shown while the Graph is `loading` and the list holds no notes. Defaults to the Graph's `loading-text`.
 *
 * @csspart after - The room the notes after those drawn would take, so the list scrolls its whole length.
 * @csspart before - The room the notes before those drawn would take.
 * @csspart count - How many notes the list holds, which a search narrows, at the end of the search bar.
 * @csspart empty - The box in place of the list when it holds no notes, holding the `empty` slot.
 * @csspart filter-icon - The icon beside the search field.
 * @csspart filter-mark - The default icon beside the search field, shown when none is slotted.
 * @csspart list - The list of notes, which draws only the rows in view.
 * @csspart loading - The box in place of the list while the Graph is `loading` and the list holds no notes.
 * @csspart note - One note in the list.
 * @csspart note-cursor - The note the keyboard is on in the list.
 * @csspart note-linked - A note linked to or from the selected one.
 * @csspart note-name - A note's name in the list.
 * @csspart note-relation - How a note stands to the selected one, such as "Linked from Alpha".
 * @csspart note-selected - The selected note, first in the list.
 * @csspart panel - The search field and the list.
 * @csspart search - The bar holding the icon, the search field and the count.
 * @csspart search-field - The field that finds a note by its name.
 */
@customElement('helix-headless-graph-notes')
export class HelixHeadlessGraphNotes extends HelixElement {
  protected static override markRules = [SCROLLER_RULE, VIRTUAL_RULE]

  /** The `id` of the Graph whose notes these are, in the same document or shadow root. */
  @property()
  for = ''

  protected readonly binding = new NotesBinding(this)

  /** @internal Draws now, in the Graph's own update. */
  draw(): void {
    this.requestUpdate()
    this.performUpdate()
  }

  /** The mark in the search field: a slot for the page, and a method for the tier above. */
  protected renderFilterIcon(): TemplateResult {
    return html`<slot name="filter-icon">${filterMark()}</slot>`
  }

  protected override render(): TemplateResult {
    const view = this.binding.target?.notesFor(this)
    return html`<div part="panel">${view ? drawGraphNotes(view, this.renderFilterIcon()) : nothing}</div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-graph-notes': HelixHeadlessGraphNotes
  }
}
