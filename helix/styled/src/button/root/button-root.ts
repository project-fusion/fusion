import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessButton } from '@fusion.dev/helix-headless/button'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { MixinControlSurface } from '../../shared/mixin-control-surface/mixin-control-surface.js'
import { styles } from './button-root.generated.css.js'

/**
 * @summary Triggers an action, submits a form, or navigates.
 *
 * @description
 * Four appearances, all drawn on the same control, so a link styled as a button
 * looks the same as a real button.
 *
 * There are no sizes. A control takes its height from the `data-density` of the
 * region it is in, so a row of controls lines up. `data-density` is the only
 * size setting in the library.
 *
 * The focus ring is declared in the component's styles, because the base
 * layer's `:focus-visible` rule applies to the light DOM and stops at the
 * shadow boundary.
 *
 * @since 0.1.0
 * @status stable
 * @category actions
 * @use An action on the page or a form's submit, such as Save, Delete, or Open settings.
 * @instead icon-button - An action shown as an icon alone, such as Settings in a toolbar.
 * @instead copy-button - A value you copy to the clipboard, such as an install command.
 * @anatomy button
 * @anatomy text
 * @practice {as-link} Draw a link that looks like a button on your own anchor, with the base layer's recipe. - Button never renders an anchor, because a router renders its own to intercept a click.
 * @practice {pending} Set `pending` while the action a press started is still running. - The button keeps focus and refuses presses, and a screen reader on it hears `pending-label`.
 * @practice Set `bleed` on an `emphasis="ghost"` button that starts a line on the content keyline. - Its words then sit on the keyline, and its hover fill hangs 12px before it as a selected row's fill does.
 * @documentation https://fusion.dev/design/components/button
 *
 * @slot - The button's label.
 * @slot end - Content after the label.
 * @slot start - Content before the label, usually an icon.
 *
 * @csspart button - The inner control.
 * @csspart live - The live region that says `pending-label` when the button becomes pending under focus. It is clipped out of view and still read.
 * @csspart spinner - The ring a pending button turns over its words, sized and colored by the `--button-spinner-*` hooks.
 *
 * @cssproperty --button-background-color - Fill behind the button, in every state.
 * @cssproperty --button-background-color-hover - Fill behind the button under the pointer. Without it, `--button-background-color` also applies on hover.
 * @cssproperty --button-border-color - Edge color of an outlined button. The other emphases draw no edge.
 * @cssproperty --button-foreground-color - Label and icon color.
 * @cssproperty --button-gap - Space between the label and the content on either side of it.
 * @cssproperty --button-inline-size - Minimum width. It inherits, so you can set it once on a section for every button inside it.
 * @cssproperty --button-padding-inline - Inline padding, for a container with spacing of its own.
 * @cssproperty --button-radius - Corner radius of the control.
 * @cssproperty --button-radius-end - Trailing corners, which a group flattens.
 * @cssproperty --button-radius-end-end - The bottom trailing corner, for a group stacking down.
 * @cssproperty --button-radius-end-start - The bottom leading corner, for a group stacking down.
 * @cssproperty --button-radius-start - Leading corners, which a group flattens.
 * @cssproperty --button-radius-start-end - The top trailing corner, for a group stacking down.
 * @cssproperty --button-radius-start-start - The top leading corner, for a group stacking down.
 * @cssproperty --button-size - Height of the control, for a row height outside the density steps.
 * @cssproperty --button-spinner-color - Color of the ring a pending button turns. It follows the label's color.
 * @cssproperty --button-spinner-duration - How long the ring takes to turn once.
 * @cssproperty --button-spinner-size - Size of the ring a pending button turns. Defaults to the size of its icons.
 *
 * @cssstate pending - The button is pending: `pending` is set. A ring turns over its hidden words.
 * @cssstate pressed - A Button Group in a selection mode has this button pressed.
 *
 * @replaces button, input[type=submit], input[type=button], input[type=reset]
 */
@customElement('helix-button')
export class HelixButton extends MixinControlSurface(HelixHeadlessButton) {
  /**
   * Sets a `ghost` button's words on its own edge, with its hover fill hanging
   * past it.
   *
   * A ghost button draws no edge, so where it starts a line its words are what
   * line up with the content around it. Under `bleed` its inset is
   * `--helix-space-fill-outdent`, 12px, less its clear edge, and it is pulled
   * back by the outdent, so the words sit on the keyline and the hover or the
   * press fill starts 12px before it, as a selected row's fill does. Toggle
   * Group, Tabs, and Navigation take the same `bleed`.
   *
   * **Off by default**, because only you know that the button starts a line on
   * the keyline. The parent leaves the room. A button with an edge puts that
   * edge on the keyline, so `bleed` changes nothing under another `emphasis`.
   */
  @property({ reflect: true, type: Boolean })
  bleed = false

  /**
   * How much of the available width the button takes.
   *
   * - `auto` is the default and is never written: the button is as wide as its
   *   label, which is what a control in a toolbar or beside a field should be.
   * - `full` fills the container, for a single action at the foot of a form or
   *   a card, and on a phone where a control is a target before it is a label.
   *
   * For a row that should line up rather than follow the length of each word,
   * set `--button-inline-size` on the container. It inherits, and it reaches a
   * plain anchor wearing `data-button` as well as this element.
   *
   * A consumer's own anchor takes this attribute as `data-button-width`:
   *
   * ```html
   * <a data-button="solid" data-button-width="full" data-button-tone="primary" href="/save">Save</a>
   * ```
   *
   * **Not `fill`, and not `size`.** `fill` means a surface's own color
   * everywhere else in the library, so it cannot also mean geometry beside an
   * `emphasis` documented as "How filled it is drawn". `size` fails the rule's
   * own test, which is whether two of them sitting together could legitimately
   * differ: two buttons can, because this is a width *policy* rather than a
   * scale.
   */
  @property({ reflect: true })
  width?: 'auto' | 'full'

  static override styles: CSSResultGroup = [liveStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-button': HelixButton
  }
}
