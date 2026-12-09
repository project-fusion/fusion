import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessEditOverlayOutline } from '@fusion.dev/helix-headless/edit-overlay'
import type { CSSResultGroup } from 'lit'
import { styles } from './edit-overlay-outline.css.js'

/**
 * @summary One outline over a block or a field of content the editor does not own, with its name on a tag.
 *
 * @description
 * A hovered outline is a hairline, and a chosen one a firm line in one color
 * with a soft glow beside it, so it reads over a photo or the site's own
 * brand color. A
 * field's outline stands a little off its text with rounded corners; a
 * block's is its own box. Another person's outline is their color, and a
 * proposal is the theme's success green with a faint wash.
 *
 * @since 0.274.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @cssproperty --edit-overlay-field-padding-block - The room between a field's text and its outline, above and below. Defaults to `--helix-space-2xs`.
 * @cssproperty --edit-overlay-field-padding-inline - The room between a field's text and its outline, at either side. Defaults to `--helix-space-xs`.
 * @cssproperty --edit-overlay-outline-radius - The corners of the outline. A block's are square and a field's `--helix-radii-sm` unless set.
 * @cssproperty --edit-overlay-proposed-color - The color of a proposal. Defaults to the theme's success green.
 */
@customElement('helix-edit-overlay-outline')
export class HelixEditOverlayOutline extends HelixHeadlessEditOverlayOutline {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-edit-overlay-outline': HelixEditOverlayOutline
  }
}
