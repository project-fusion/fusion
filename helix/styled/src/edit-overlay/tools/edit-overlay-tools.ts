import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessEditOverlayTools } from '@fusion.dev/helix-headless/edit-overlay'
import type { CSSResultGroup } from 'lit'
import { styles } from './edit-overlay-tools.css.js'
/* Side-effect, for the controls the headless template renders under this
   tier's tags. */
import '../../icon-button/index.js'
import '../../toolbar/index.js'

/**
 * @summary The tools of a chosen block, on one strip: move up, move down, duplicate, hide, and your own.
 *
 * @description
 * A strip of small icon buttons on the one glass, at the block's top right
 * corner.
 *
 * @since 0.274.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @cssproperty --edit-overlay-tools-background-color - The strip's fill. Defaults to the glass panel's material.
 *
 * @layer floating
 */
@customElement('helix-edit-overlay-tools')
export class HelixEditOverlayTools extends HelixHeadlessEditOverlayTools {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-edit-overlay-tools': HelixEditOverlayTools
  }
}
