import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessMotionToggle } from '@fusion.dev/helix-headless/motion-toggle'
import type { CSSResultGroup } from 'lit'
import { styles } from './motion-toggle-root.css.js'

/**
 * @summary A button that pauses the page's backgrounds, carousels, and autoplaying videos, and lets them run again.
 *
 * @description
 * A quiet square button, as the controls over a map are, with the pause icon
 * while motion runs and the play icon while it is paused. Text slotted into
 * it stands beside the icon.
 *
 * @since 0.199.0
 * @status experimental
 * @category actions
 * @use A page with motion that starts by itself, such as a carousel that turns or an aura.
 * @instead theme-toggle - A press that switches the page between light and dark.
 * @instead video - One video, which has a pause button of its own.
 * @anatomy button
 * @anatomy icon
 * @practice Put it where people see it at once, such as the page's header. - One press pauses the page's backgrounds, carousels, and autoplaying videos.
 * @documentation https://fusion.dev/design/components/motion-toggle
 *
 * @cssproperty --motion-toggle-background-color - The button's fill. Defaults to the floating overlay surface.
 */
@customElement('helix-motion-toggle')
export class HelixMotionToggle extends HelixHeadlessMotionToggle {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-motion-toggle': HelixMotionToggle
  }
}
