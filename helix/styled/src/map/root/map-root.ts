import {
  cornerBoxOf,
  customElement,
  type ViewportControlAxes,
  type ViewportCornerBox,
} from '@fusion.dev/helix-core'
import { HelixHeadlessMap } from '@fusion.dev/helix-headless/map/root'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles as viewportStyles } from '../../shared/viewport/viewport.css.js'
import { styles } from './map-root.generated.css.js'
import '../../icon-button/index.js'
import '../../tooltip/index.js'

/**
 * @summary A frame around a map drawn by another library.
 *
 * @description
 * The styled frame: a bordered box with the pan and zoom buttons in its top
 * corner. The buttons stay visible when the header and footer fade.
 *
 * Set `credit-placement` to draw the map's credit compact in a corner over
 * the map, which suits a map the width of the page.
 *
 * The [Maps](https://fusion.dev/design/docs/maps) guide connects a renderer,
 * lists the keys and what a screen reader hears, and describes every method
 * a driver for another renderer can have.
 *
 * @since 0.100.0
 * @status stable
 * @category media
 * @aliases Map frame, Map container, Geo
 * @use Places, routes, and areas on a map drawn by MapLibre, Leaflet, or your own renderer.
 * @instead image - A picture of a map that you do not pan or zoom.
 * @anatomy viewport
 * @anatomy controls
 * @anatomy attribution
 * @practice Import the entry of each layer you write beside `map/root`, such as `map/marker`. - A map draws the layers it is given, so `map/root` registers the frame alone.
 * @practice Add pan and rotate to `controls` where the map has to be usable without dragging. - Dragging is otherwise the only way a pointer moves the map, and WCAG 2.2 asks for another way at level AA.
 * @practice {behind-content} Set `fill` to lay the map behind a page's own content, and give its container a position, such as relative. - The frame covers its container.
 * @documentation https://fusion.dev/design/components/map
 *
 * @cssproperty --map-attribution-border-color - The rule above the map credit, under the map.
 * @cssproperty --map-attribution-color - The color of the map credit.
 * @cssproperty --map-attribution-font-size - The size of the map credit's text.
 * @cssproperty --map-background-color - The color behind the map while tiles load.
 * @cssproperty --map-block-size - The frame's height, as a length. Ignored with `fill`, where the container decides it.
 * @cssproperty --map-border-color - The frame's border color.
 * @cssproperty --map-chosen-color - The fill of the pressed 3D button and the ring around the chosen map type and each shown layer in the layers menu.
 * @cssproperty --map-layers-menu-gap - The space between the map types and the layers in the layers menu.
 * @cssproperty --map-layers-menu-inline-size - The width of the layers menu.
 * @cssproperty --map-layers-menu-padding - The space inside the edge of the layers menu.
 * @cssproperty --map-needle-north-color - The north half of the compass needle.
 * @cssproperty --map-needle-south-color - The south half of the compass needle.
 * @cssproperty --map-radius - The frame's corners.
 * @cssproperty --viewport-control-background-color - The background of the pan and zoom buttons. Canvas uses the same property.
 * @cssproperty --viewport-edge - How far in from the frame's edge its controls sit. A Stage sets it to its own padding, so the controls line up with its panels.
 * @cssproperty --viewport-inset-bottom - The space to keep clear at the bottom edge, which the controls and the credit move by where no Stage writes the corner figures, such as a page's own panels. Set it by hand.
 * @cssproperty --viewport-inset-bottom-end-block - How far the controls and the credit in the bottom end corner move up from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-bottom-end-inline - How far the controls in the bottom end corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-bottom-start-block - How far the controls and the credit in the bottom start corner move up from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-bottom-start-inline - How far the controls in the bottom start corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-end - The space to keep clear at the inline end, which the controls and the credit move by where no Stage writes the corner figures, such as a page's own panels. Set it by hand.
 * @cssproperty --viewport-inset-start - The space to keep clear at the inline start, which the controls and the credit move by where no Stage writes the corner figures, such as a page's own panels. Set it by hand.
 * @cssproperty --viewport-inset-top - The space to keep clear at the top edge, which the controls and the credit move by where no Stage writes the corner figures, such as a page's own panels. Set it by hand.
 * @cssproperty --viewport-inset-top-end-block - How far the controls in the top end corner move down from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-top-end-inline - How far the controls in the top end corner move in from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-top-start-block - How far the controls in the top start corner move down from where they rest to clear a Stage's panels. The stage writes it.
 * @cssproperty --viewport-inset-top-start-inline - How far the controls in the top start corner move in from where they rest to clear a Stage's panels. The stage writes it.
 *
 * @layer floating
 */
@customElement('helix-map')
export class HelixMap extends HelixHeadlessMap {
  static override tier = 'helix-'

  /**
   * Where the map's credit is drawn. Unset, it is a strip under the map.
   * `bottom-end` or `bottom-start` draws it in that corner over the map, on
   * one line that shows the whole credit on hover or focus, the form
   * OpenStreetMap's attribution guidance accepts for a small credit. Keep it
   * clear of a corner the controls are in.
   */
  @property({ attribute: 'credit-placement', reflect: true })
  creditPlacement?: 'bottom-end' | 'bottom-start'

  /**
   * Covers the container instead of taking a height of its own, for a map
   * behind a page's content. The container needs a position, such as
   * `position: relative`. The frame draws no border or corners then, since
   * the container's edge is the map's.
   */
  @property({ reflect: true, type: Boolean })
  fill = false

  /**
   * The background of the pan and zoom buttons. Leave unset for solid. `glass`
   * shows the map through a blur, `frosted` blurs more, and `transparent` has
   * no background. Your theme sets how see-through each one is.
   *
   * `clear` is for controls over a photo or a video: the most see-through
   * ground, over a dim that keeps a light icon at 3:1 over a white picture,
   * with light ink. A surface that holds text takes `glass`.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass' | 'transparent'

  /** The controls float over the map, so they are raised in its `material`. */
  protected override get controlAxes(): ViewportControlAxes {
    return { material: this.material, raised: true }
  }

  /** The controls, and the credit where it is drawn in a corner. */
  override cornerBoxes(): ViewportCornerBox[] {
    const credit = this.creditPlacement
      ? cornerBoxOf(this.partNamed('attribution'), this.creditPlacement)
      : undefined
    return credit ? [...super.cornerBoxes(), credit] : super.cornerBoxes()
  }

  /* The surface's sheet first, this family's after, so a map's own rules win
     where the two speak about the same box. The live region's clip first of
     all, as that sheet asks. */
  static override styles: CSSResultGroup = [liveStyles, viewportStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-map': HelixMap
  }
}
