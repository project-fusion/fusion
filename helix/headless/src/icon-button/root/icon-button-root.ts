import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessButton } from '../../button/root/button-root.js'

/**
 * @summary A button whose content is an icon, named by its `label`.
 *
 * @description
 * A button with an icon for its content. Always set `label`: an icon-only
 * control has no accessible name unless you give it one, and a button whose
 * content is a glyph is announced as "button" and nothing else. A separate
 * component with a `label` makes the name something a review can check.
 *
 * The element is registered, so other headless components can render
 * `helix-headless-icon-button`, for example as an announcement's dismiss
 * control. They do not depend on a styled tag, which would never upgrade in
 * this tier.
 *
 * Icon Button is a top-level component. A namespace such as `Button.Icon` would
 * mean a part of a button, and an icon-only button is a complete button with
 * different content and a different shape.
 *
 * **Keyboard.** Enter and Space press the button, as `Button`'s do.
 *
 * @since 0.1.0
 * @status stable
 * @category actions
 * @aliases Icon button, Square button
 * @use An action shown as an icon alone, such as Settings in a toolbar or Close on a panel.
 * @instead button - An action named in words, such as Save changes.
 * @instead copy-button - An icon that copies a value to the clipboard.
 * @practice {shape} Set `raised` on a button that floats over the page, such as one over a map or a board. - A raised button takes the theme's floating edge and shadow, as a popover does.
 * @practice {why-disabled} Set `focusable-when-disabled` on a disabled button whose tooltip says why. - It then takes hover and focus, so the tooltip can open. A tap does not show it, so write a reason people need on the page as well.
 * @documentation https://fusion.dev/design/components/icon-button
 *
 * @slot - The icon.
 *
 * @csspart button - The inner button.
 */
@customElement('helix-headless-icon-button')
export class HelixHeadlessIconButton extends HelixHeadlessButton {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-icon-button': { pendingLabel: 'Wird geladen' } })`.
   */
  static override words = 'helix-icon-button'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-icon-button': HelixHeadlessIconButton
  }
}
