import { customElement, HelixElement } from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './pane-bar-root.css.js'

/**
 * @summary The bar across the top of a pane: what the pane shows at the start, and its controls at the end.
 *
 * @description
 * A sidebar's column and the pane beside it each have one, at one height, so
 * the top of a window reads as one line. The start holds what the pane shows,
 * such as a title, a `Breadcrumbs` trail, or a way back, and it ends in an
 * ellipsis when there is no room. The end holds the pane's controls, such as
 * `Icon Button`s, and never shrinks.
 *
 * **Every Icon Button in the bar is one size**, the tight control size, so a
 * bar of several reads as one row. `--pane-bar-control-size` sets another.
 *
 * **It is not a landmark.** A pane bar is chrome inside a page, so it renders
 * no `<header>` or `role`. Where its title is the pane's heading, slot a
 * heading, such as `<helix-text as="h1">`.
 *
 * A hairline under the bar separates it from the pane. `separation="plain"`
 * leaves it out, for a bar over content that draws its own edge.
 *
 * @since 0.293.0
 * @status experimental
 * @category layout
 * @aliases Panel header, Pane header, Top bar, Title bar
 * @use The bar at the top of a sidebar or a pane, with the pane's title and its controls.
 * @instead app-header - The banner at the top of the whole page, with the brand and the main navigation.
 * @instead toolbar - A group of controls that share one tab stop, wherever it sits.
 * @anatomy start
 * @anatomy end
 * @practice Give the sidebar's bar and the pane's bar the same height. - The top of the window then reads as one line across both.
 * @practice Put a pane's controls in `end`, and its title or trail in the default slot. - The title can shrink to an ellipsis, and the controls stay whole.
 * @documentation https://fusion.dev/design/components/pane-bar
 *
 * @slot - What the pane shows: a title, a trail, or a way back. It ends in an ellipsis where there is no room.
 * @slot end - The pane's controls, such as Icon Buttons.
 *
 * @csspart start - The region that holds the default slot.
 * @csspart end - The region that holds the `end` slot.
 *
 * @cssproperty --pane-bar-background-color - Fill behind the bar. None by default.
 * @cssproperty --pane-bar-block-size - The bar's height. A control and a small space by default.
 * @cssproperty --pane-bar-border-color - The hairline under the bar.
 * @cssproperty --pane-bar-control-size - The size of every Icon Button in the bar. The tight control size by default.
 * @cssproperty --pane-bar-gap - The space between items in each region.
 * @cssproperty --pane-bar-padding-end - Space after the end region, small by default for the icon buttons there.
 * @cssproperty --pane-bar-padding-start - Space before the start region, where a pane's content starts below it.
 */
@customElement('helix-pane-bar')
export class HelixPaneBar extends HelixElement {
  static override styles: CSSResultGroup = styles

  /**
   * Whether a hairline separates the bar from the pane below.
   *
   * Absent draws the hairline. `plain` leaves it out, for a bar over content
   * that draws its own edge.
   */
  @property({ reflect: true })
  separation?: 'plain'

  protected override render(): TemplateResult {
    return html`<div part="start"><slot></slot></div><div part="end"><slot name="end"></slot></div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-pane-bar': HelixPaneBar
  }
}
