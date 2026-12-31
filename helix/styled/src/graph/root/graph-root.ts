import { customElement, type ViewportControlAxes } from '@fusion.dev/helix-core'
import { HelixHeadlessGraph } from '@fusion.dev/helix-headless/graph'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles as viewportStyles } from '../../shared/viewport/viewport.css.js'
import { styles as listStyles } from '../notes/list.css.js'
import { styles } from './graph-root.css.js'
/* The panel `legend-overflow="more"` opens composes these. */
import '../../button/index.js'
import '../../checkbox/index.js'
import '../../icon-button/index.js'
import '../../tooltip/index.js'

/**
 * @summary A frame around a graph of notes drawn by another library, and the list that makes it readable.
 *
 * @description
 * The styled frame: the drawing with its zoom and fullscreen buttons, and the
 * list of notes beside it, which moves below the drawing where the frame is
 * narrower than 40rem. The selected note leads the list on a surface of its
 * own, and the notes linked to it are named by how they link. With
 * `no-panel`, the drawing takes the whole frame, and a button among the
 * controls opens the search and the list over its end.
 *
 * The [Graphs](https://fusion.dev/design/docs/graphs) guide connects a
 * renderer, lists the keys and what a screen reader hears, and describes the
 * methods of a driver for another renderer.
 *
 * @since 0.116.0
 * @status stable
 * @category media
 * @aliases Knowledge graph, Network, Note graph, Second brain
 * @use Notes and the links between them, such as a knowledge base, with a list of every note.
 * @instead canvas - Cards and arrows that you place by hand.
 * @instead tree - Items in a hierarchy, each inside one parent.
 * @anatomy viewport
 * @anatomy controls
 * @anatomy search
 * @anatomy list
 * @practice Set `nodes` and `links` as properties, from a script. - A graph of ten thousand notes as ten thousand elements would cost what the renderer exists to save.
 * @practice On the headless tier, give the `list` part a block size. - Without one, the list grows to hold every row.
 * @documentation https://fusion.dev/design/components/graph
 *
 * @cssproperty --graph-background-color - The color behind the drawing while it loads.
 * @cssproperty --graph-block-size - The frame's height, as a length.
 * @cssproperty --graph-border-color - The frame's border color.
 * @cssproperty --graph-controls-border-width - The edge of the column the zoom and full screen buttons sit in. Defaults to the theme's floating edge.
 * @cssproperty --graph-controls-shadow - The lift of the column the zoom and full screen buttons sit in. Defaults to the theme's floating shadow.
 * @cssproperty --graph-legend-find-background-color - The fill of the field in the panel `legend-overflow="more"` opens. Defaults to the page's color.
 * @cssproperty --graph-legend-panel-background-color - The fill of the panel the legend's "+N more" opens. Defaults to the surface a menu opens on.
 * @cssproperty --graph-legend-panel-size - The width of the panel the legend's "+N more" opens. Defaults to 18rem, and never wider than the window.
 * @cssproperty --graph-legend-scrim-color - With the legend's sheet imported, the color of the scrim behind its open sheet. Defaults to `--helix-color-overlay`, as Menu's scrim does.
 * @cssproperty --graph-note-hover-color - The wash over a note in the list while the pointer is over it, and over the note the keyboard is on.
 * @cssproperty --graph-note-padding-inline - The space at either end of a note in the list.
 * @cssproperty --graph-note-relation-color - The color of how a note stands to the selected one, such as "Linked from Alpha".
 * @cssproperty --graph-note-selected-background-color - The fill behind the selected note, which leads the list.
 * @cssproperty --graph-note-selected-weight - The weight of the selected note's name.
 * @cssproperty --graph-note-text - The size of a note's name in the list.
 * @cssproperty --graph-panel-background-color - The fill behind the search and the list.
 * @cssproperty --graph-panel-color - The text color of the search and the list.
 * @cssproperty --graph-panel-size - The list's width beside the drawing, or over it when opened with `no-panel`.
 * @cssproperty --viewport-control-background-color - The background of the zoom and fullscreen buttons. Map and Canvas use the same property.
 * @cssproperty --viewport-edge - How far in from the frame's edge its controls sit. A Stage sets it to its own padding, so the controls line up with its panels.
 * @cssproperty --viewport-inset-bottom - The space a Stage's panels take at the bottom edge, which the legend and the floating list sit clear of, and which the controls move by where no Stage writes the corner figures. The stage writes it, or a page sets it by hand.
 * @cssproperty --viewport-inset-bottom-end-block - How far the controls in the bottom end corner move up from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-bottom-end-inline - How far the controls in the bottom end corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-bottom-start-block - How far the controls in the bottom start corner move up from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-bottom-start-inline - How far the controls in the bottom start corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-end - The space a Stage's panels take at the inline end, which the legend and the floating list sit clear of, and which the controls move by where no Stage writes the corner figures. The stage writes it, or a page sets it by hand.
 * @cssproperty --viewport-inset-start - The space a Stage's panels take at the inline start, which the legend and the floating list sit clear of, and which the controls move by where no Stage writes the corner figures. The stage writes it, or a page sets it by hand.
 * @cssproperty --viewport-inset-top - The space a Stage's panels take at the top edge, which the legend and the floating list sit clear of, and which the controls move by where no Stage writes the corner figures. The stage writes it, or a page sets it by hand.
 * @cssproperty --viewport-inset-top-end-block - How far the controls in the top end corner move down from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-top-end-inline - How far the controls in the top end corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-top-start-block - How far the controls in the top start corner move down from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-top-start-inline - How far the controls in the top start corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-room-bottom-end - The same room for the bottom end corner, where the controls take the start one.
 * @cssproperty --viewport-room-bottom-start - How far the legend may reach along the bottom edge from its corner before a Stage's next bottom panel, less the gap. The stage writes it; the whole width where there is none.
 */
@customElement('helix-graph')
export class HelixGraph extends HelixHeadlessGraph {
  static override tier = 'helix-'

  /**
   * The background of the zoom, zoom out and fit buttons. Leave unset for
   * solid. `glass` shows the drawing through a blur, `frosted` blurs more,
   * and `transparent` has no background. Your theme sets how see-through
   * each one is. A page whose floating surfaces are glass gives its graph
   * `glass`, so the buttons match its other controls.
   *
   * `clear` is for controls over a photo or a video: the most see-through
   * ground, over a dim that keeps a light icon at 3:1 over a white picture,
   * with light ink.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass' | 'transparent'

  /** The controls float over the drawing, so they are raised in its `material`. */
  protected override get controlAxes(): ViewportControlAxes {
    return { material: this.material, raised: true }
  }

  /* The live region's clip first, as that sheet asks, then the surface's,
     then this family's, so a graph's own rules win where they meet. */
  static override styles: CSSResultGroup = [liveStyles, viewportStyles, listStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-graph': HelixGraph
  }
}
