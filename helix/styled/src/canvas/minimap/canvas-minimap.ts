import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessCanvasMinimap } from '@fusion.dev/helix-headless/canvas'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './canvas-minimap.css.js'
import { styles as pictureStyles } from './picture.css.js'

/**
 * @summary A picture of a whole Canvas, placed outside its frame, such as in a region of a Stage.
 *
 * @description
 * The styled minimap: the surface, edge, and shadow a Stage Panel takes, so it
 * matches the panels beside it, and the width of the region it is in. In the
 * stage's sheet on a phone it draws no box of its own.
 *
 * @since 0.327.0
 * @status experimental
 * @category media
 * @aliases Overview, Bird's eye view, Navigator
 * @documentation https://fusion.dev/design/components/canvas
 *
 * @cssproperty --canvas-minimap-background-color - The minimap's fill. A Stage clears it in its sheet.
 * @cssproperty --canvas-minimap-block-size - The minimap's height.
 * @cssproperty --canvas-minimap-border-color - The color of the minimap's edge. A Stage clears it in its sheet.
 * @cssproperty --canvas-minimap-inline-size - The minimap's width where nothing beside it is wider.
 * @cssproperty --canvas-minimap-shadow - The minimap's shadow. A Stage clears it in its sheet.
 *
 * @layer floating
 */
@customElement('helix-canvas-minimap')
export class HelixCanvasMinimap extends HelixHeadlessCanvasMinimap {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [pictureStyles, styles]

  /**
   * How the minimap is set apart from what is behind it. `plain` draws no box,
   * for a minimap inside a Stage Panel, which is the box.
   */
  @property({ reflect: true })
  separation?: 'plain'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-canvas-minimap': HelixCanvasMinimap
  }
}
