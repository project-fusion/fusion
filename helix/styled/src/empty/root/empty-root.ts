import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessEmpty } from '@fusion.dev/helix-headless/empty'
import type { CSSResultGroup } from 'lit'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './empty-root.generated.css.js'

/**
 * @summary A message that a region has nothing in it, and the next step to take.
 *
 * @description
 * Centered with space around it. An empty view is the only thing on screen, and
 * pressed against the top edge it looks broken.
 *
 * @since 0.1.0
 * @status stable
 * @category feedback
 * @aliases Placeholder, NoResults, Blank
 * @use A region with nothing in it, and the next step to take.
 * @instead skeleton - Content that has not arrived yet.
 * @anatomy icon?
 * @anatomy heading
 * @anatomy actions?
 * @practice {heading} Set `heading` for a view rendered from data or on a server. - It draws a heading at `heading-level` that you find in the outline, with no element of yours to write.
 * @documentation https://fusion.dev/design/components/empty
 *
 * @cssproperty --empty-action-min-inline-size - The least width of a Button in the actions, 8rem by default. A label longer than that keeps its own width, and a `--button-inline-size` set on the Empty wins.
 * @cssproperty --empty-actions-gap - Space added above the actions.
 * @cssproperty --empty-gap - Space between the icon, the heading, the message and the actions.
 * @cssproperty --empty-heading-color - Color of the heading.
 * @cssproperty --empty-heading-size - Size of the heading.
 * @cssproperty --empty-icon-color - Color of the icon.
 * @cssproperty --empty-icon-size - Size of the icon.
 * @cssproperty --empty-message-color - Color of the message.
 * @cssproperty --empty-message-measure - Widest the message runs before it wraps.
 * @cssproperty --empty-message-size - Size of the message.
 * @cssproperty --empty-padding - Space around the whole block.
 */
@customElement('helix-empty')
export class HelixEmpty extends HelixHeadlessEmpty {
  static override styles: CSSResultGroup = [liveStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-empty': HelixEmpty
  }
}
