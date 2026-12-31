import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessGraphNotes } from '@fusion.dev/helix-headless/graph'
import type { CSSResultGroup } from 'lit'
import { styles } from './graph-notes.css.js'
import { styles as listStyles } from './list.css.js'

/**
 * @summary A Graph's search and list of notes, placed outside its frame, such as in a Stage's panel.
 *
 * @description
 * The styled notes: the same search and list the Graph draws beside itself,
 * with no box of their own. In a Stage Panel they reach the panel's edges, and
 * the list scrolls under the search where the panel is shorter than it.
 *
 * @since 0.327.0
 * @status experimental
 * @category media
 * @aliases Graph list, Graph search, Notes panel
 * @documentation https://fusion.dev/design/components/graph
 *
 * @cssproperty --graph-note-hover-color - The wash over a note in the list while the pointer is over it, and over the note the keyboard is on.
 * @cssproperty --graph-note-padding-inline - The space at either end of a note in the list.
 * @cssproperty --graph-note-relation-color - The color of how a note stands to the selected one, such as "Linked from Alpha".
 * @cssproperty --graph-note-selected-background-color - The fill behind the selected note, which leads the list.
 * @cssproperty --graph-note-selected-weight - The weight of the selected note's name.
 * @cssproperty --graph-note-text - The size of a note's name in the list.
 * @cssproperty --graph-notes-block-size - The height of the search and the list together, or less where there is less room.
 * @cssproperty --graph-panel-color - The text color of the search and the list.
 * @cssproperty --graph-panel-size - The width the notes ask for. They fill a wider box.
 */
@customElement('helix-graph-notes')
export class HelixGraphNotes extends HelixHeadlessGraphNotes {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [listStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-graph-notes': HelixGraphNotes
  }
}
