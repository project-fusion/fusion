import { customElement, HelixElement } from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, isServer, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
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
 * **One element in the start, or words alone.** The start ends in an
 * ellipsis as one line. Where it holds more than one thing, such as a trail
 * and a line of the page's own, put them in one `Flex` and give it the room.
 *
 * **It is not a landmark.** A pane bar is chrome inside a page, so it renders
 * no `<header>` or `role`. Where its title is the pane's heading, slot a
 * heading, such as `<helix-text as="h1" lines="1">`, whose `lines` ends it in
 * an ellipsis of its own.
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
 * @practice Give a title that can be cut short its whole text in a `Tooltip` or a `title`. - An ellipsis hides the end of the name from a reader who needs it.
 * @documentation https://fusion.dev/design/components/pane-bar
 *
 * @slot - What the pane shows: a title, a trail, or a way back. It ends in an ellipsis where there is no room.
 * @slot end - The pane's controls, such as Icon Buttons.
 *
 * @csspart start - The region that holds the default slot.
 * @csspart end - The region that holds the `end` slot.
 *
 * @cssproperty --pane-bar-background-color - Fill behind the bar. None by default.
 * @cssproperty --pane-bar-block-size - The bar's height. A control and a step more than a small space by default, 50 pixels at the middle density.
 * @cssproperty --pane-bar-border-color - The hairline under the bar.
 * @cssproperty --pane-bar-control-color - The color of every Icon Button in the bar. Each keeps its own by default, and the bar sets `--icon-button-foreground-color` from this hook, so set the color here rather than on that property above the bar.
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

  /** Whether nothing is in the `end` slot. Filled until the browser has read it, so a server draws the region. */
  @state()
  private endEmpty = false

  private handleEndChange(event: Event): void {
    this.readEnd(event.target as HTMLSlotElement)
  }

  private readEnd(slot: HTMLSlotElement | null): void {
    if (slot) {
      this.endEmpty = slot.assignedNodes({ flatten: true }).length === 0
    }
  }

  /* A slot empty from the start sends no `slotchange`, so the browser reads the
     children once before the first draw, which needs no second update. */
  protected override willUpdate(): void {
    if (!isServer && !this.hasUpdated) {
      this.endEmpty = !this.querySelector(':scope > [slot="end"]')
    }
  }

  protected override render(): TemplateResult {
    return html`<div part="start"><slot></slot></div><div part="end" ?data-empty=${this.endEmpty}><slot name="end" @slotchange=${this.handleEndChange}></slot></div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-pane-bar': HelixPaneBar
  }
}
