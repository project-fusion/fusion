import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessEditOverlayFormatBar } from '@fusion.dev/helix-headless/edit-overlay'
import type { CSSResultGroup } from 'lit'
import { styles } from './edit-overlay-format-bar.css.js'
/* Side-effect, for the controls the headless template renders under this
   tier's tags. */
import '../../icon-button/index.js'
import '../../toolbar/index.js'

/**
 * @summary A bar over selected text that offers the marks its field allows, such as bold, italic, and link.
 *
 * @description
 * Small icon buttons on the one glass, centered over the selection. A mark
 * the selection carries takes the selected fill.
 *
 * @since 0.274.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @cssproperty --edit-overlay-format-bar-background-color - The bar's fill. Defaults to the glass panel's material.
 *
 * @layer floating
 */
@customElement('helix-edit-overlay-format-bar')
export class HelixEditOverlayFormatBar extends HelixHeadlessEditOverlayFormatBar {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-edit-overlay-format-bar': HelixEditOverlayFormatBar
  }
}
