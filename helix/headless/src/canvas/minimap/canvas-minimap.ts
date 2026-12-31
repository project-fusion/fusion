import { customElement, HelixElement } from '@fusion.dev/helix-core'
import { html, nothing, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { ForBinding } from '../../binding.js'
import type { HelixHeadlessCanvas } from '../root/canvas-root.js'
import { drawMinimap } from './draw-minimap.js'

/** Finds the Canvas the minimap shows. */
class MinimapBinding extends ForBinding<HelixHeadlessCanvas> {
  protected override accepts(element: Element | null): element is HelixHeadlessCanvas {
    return typeof (element as Partial<HelixHeadlessCanvas> | null)?.minimapView === 'function'
  }
}

/**
 * @summary A picture of a whole Canvas, placed outside its frame, such as in a region of a Stage.
 *
 * @description
 * Set `for` to the id of a `Canvas`. It shows every card and a frame around
 * what is on screen, and a press or a drag on it moves the view there, as the
 * minimap in the board's own corner does with `controls="minimap"`. Use this
 * one in a `Stage`, where it stacks with the panels in its region. Leave
 * `minimap` out of the Canvas's `controls`, or the board draws both.
 *
 * ```html
 * <helix-stage>
 *   <helix-canvas controls="zoom" id="plan" label="Release plan">…</helix-canvas>
 *   <helix-canvas-minimap for="plan" slot="bottom-end"></helix-canvas-minimap>
 * </helix-stage>
 * ```
 *
 * It draws its own surface, so it goes straight into a region. **It is a
 * picture for a pointer**: hidden from screen readers and no tab stop, and F6
 * on the stage passes over it. The arrow keys on the Canvas move the view.
 *
 * @since 0.327.0
 * @status experimental
 * @category media
 * @aliases Overview, Bird's eye view, Navigator
 * @documentation https://fusion.dev/design/components/canvas
 *
 * @csspart minimap - The picture of the whole board.
 * @csspart minimap-node - One card in the minimap.
 * @csspart minimap-view - The frame in the minimap around what is on screen.
 *
 * @cssstate empty - The board has no cards, or `for` names no Canvas, so there is no picture.
 */
@customElement('helix-headless-canvas-minimap')
export class HelixHeadlessCanvasMinimap extends HelixElement {
  /** The `id` of the Canvas it shows, in the same document or shadow root. */
  @property()
  for = ''

  /** @internal Tells a Stage that F6 has nothing to land on here. */
  readonly pointerOnly = true

  protected readonly binding = new MinimapBinding(this)

  protected override render(): TemplateResult {
    const view = this.binding.target?.minimapView()
    this.toggleState('empty', view === undefined)
    return html`${view ? drawMinimap(view) : nothing}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-canvas-minimap': HelixHeadlessCanvasMinimap
  }
}
