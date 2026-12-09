import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessVideoEmbed } from '@fusion.dev/helix-headless/video-embed'
import type { CSSResultGroup } from 'lit'
import { styles as glyphStyles } from '../../shared/glyph/glyph.css.js'
import { styles } from './video-embed-root.css.js'

/**
 * @summary A YouTube or Vimeo video that loads nothing from the provider until it is pressed.
 *
 * @description
 * The frame from the headless tier, drawn as a Video is before it plays: a
 * dark well with an edge, your poster filling it, and Video's round start
 * control in the middle. The provider's player takes the frame's place once
 * the control is pressed.
 *
 * @since 0.270.0
 * @status experimental
 * @category media
 * @use A YouTube or Vimeo video on a page, such as a product overview.
 * @instead video - A video file you host, played with Helix's own controls.
 * @anatomy poster
 * @anatomy play
 * @anatomy player
 * @practice Give every embed a `poster` of your own. - A frame with no picture in it reads as a gap, and the provider's thumbnail would load from the provider before anyone asked for the video.
 * @documentation https://fusion.dev/design/components/video-embed
 *
 * @cssproperty --video-embed-aspect-ratio - The frame's shape. Defaults to `16 / 9`.
 * @cssproperty --video-embed-background-color - The well behind the poster, and the whole frame without one. Defaults to the page's background in the frame's dark scheme, which is black.
 * @cssproperty --video-embed-radius - The frame's corner. Defaults to `--helix-radii-md`, as Video's.
 */
@customElement('helix-video-embed')
export class HelixVideoEmbed extends HelixHeadlessVideoEmbed {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [super.styles, glyphStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-video-embed': HelixVideoEmbed
  }
}
