import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessStagePanel } from '@fusion.dev/helix-headless/stage'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './stage-panel.css.js'

/**
 * @summary A named panel docked in one of a stage's regions, such as a toolbar, a legend, or a list of layers.
 *
 * @description
 * The styled panel: the corner, edge, and shadow of every panel over content,
 * on the overlay surface. Set `material` to `glass` or `frosted` to show the
 * canvas through it. In the stage's sheet on a phone, the panel draws no box
 * of its own, since the sheet is the surface there.
 *
 * @since 0.254.0
 * @status experimental
 * @category layout
 * @aliases Overlay panel, Floating panel, HUD panel
 * @documentation https://fusion.dev/design/components/stage
 *
 * @cssproperty --stage-panel-backdrop - The filter behind a glass or frosted panel.
 * @cssproperty --stage-panel-background-color - The panel's fill.
 * @cssproperty --stage-panel-border-color - The color of the panel's edge.
 * @cssproperty --stage-panel-border-width - The width of the panel's edge. Set it to 0 to set the panel apart by its shadow alone.
 * @cssproperty --stage-panel-inline-size - The panel's width. Unset, it takes the width of what it holds.
 * @cssproperty --stage-panel-padding - The space inside the panel's edge.
 * @cssproperty --stage-panel-shadow - The panel's shadow, and the light along a glass panel's edge.
 *
 * @layer floating
 */
@customElement('helix-stage-panel')
export class HelixStagePanel extends HelixHeadlessStagePanel {
  static override styles: CSSResultGroup = styles

  static override tier = 'helix-'

  /**
   * What the panel is made of. Unset is the solid overlay surface. `glass`
   * shows the canvas through a blur, and `frosted` blurs more. Your theme
   * sets how see-through each one is.
   *
   * Glass suits a panel of controls, navigation, a title, or a status line,
   * and a list or long text reads best solid, since each line is read
   * against whatever shows through. A panel that holds both, such as layers
   * with a checkbox each, sits between the two: choose by what it mostly
   * holds.
   *
   * `clear` is for controls over a photo or a video: the most see-through
   * ground, over a dim that keeps a light icon at 3:1 over a white picture,
   * with light ink. A surface that holds text takes `glass`.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-stage-panel': HelixStagePanel
  }
}
