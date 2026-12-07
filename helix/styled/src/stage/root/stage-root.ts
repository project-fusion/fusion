import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessStage } from '@fusion.dev/helix-headless/stage'
import type { CSSResultGroup } from 'lit'
import { styles } from './stage-root.css.js'
import '../../drawer/index.js'

/**
 * @summary A full-bleed canvas, such as a map or a graph, with panels docked over it at its edges and corners.
 *
 * @description
 * The styled stage: a box 32rem tall by default, the canvas covering it, and
 * the regions a small space in from its edge and from each other. Set
 * `--stage-block-size` to `100dvh` for a stage that fills the window.
 *
 * Put each group of controls in a Stage Panel, and set its `material` to
 * `glass` to show the canvas through it.
 *
 * @since 0.254.0
 * @status experimental
 * @category layout
 * @aliases Overlay layout, Map layout, Floating panels, Dock, HUD
 * @use Toolbars, legends, and panels over a full-bleed map, graph, or board.
 * @instead splitter - Panels beside the content, each taking its own share of the width.
 * @instead drawer - One panel that slides in over the page and leaves again.
 * @anatomy canvas
 * @anatomy region
 * @anatomy sheet?
 * @practice Put each group of controls in a Stage Panel with a `label`. - A named panel is a region a screen reader can list and jump to.
 * @practice Connect a map in a stage with connectMap, and leave its camera padding to it. - The connector pads the camera by the map's safe area, and padding added on top would count the panels twice.
 * @practice Set `presentation="auto"` where the stage fills a phone. - The lower panels move into a sheet and the canvas keeps the width.
 * @practice Use `material="glass"` on a panel of controls, navigation, a title, or a status line, and keep a list or long text solid. - Glass marks what floats over the content and reads best with few words on it, and a panel that holds both, such as layers with a checkbox each, sits between the two, so choose by what it mostly holds.
 * @documentation https://fusion.dev/design/components/stage
 *
 * @cssproperty --stage-block-size - The stage's height. 32rem by default.
 * @cssproperty --stage-gap - The space between regions, and between the panels in one region.
 * @cssproperty --stage-padding - The space between the stage's edge and its panels, or the safe area where that is larger.
 */
@customElement('helix-stage')
export class HelixStage extends HelixHeadlessStage {
  static override styles: CSSResultGroup = styles

  static override tier = 'helix-'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-stage': HelixStage
  }
}
