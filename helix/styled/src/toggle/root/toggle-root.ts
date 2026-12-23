import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessToggle } from '@fusion.dev/helix-headless/toggle'
import type { CSSResultGroup } from 'lit'
import { styles } from './toggle-root.generated.css.js'

/**
 * @summary One option in a toggle group.
 *
 * @description
 * Has no background of its own. The selected look comes from the group's
 * indicator behind it, which moves between items.
 *
 * @since 0.1.0
 * @status stable
 * @category actions
 * @aliases Segment, NavItem, Option
 * @use A compact choice of view or mode, such as list or grid, that shows at once.
 * @instead radio - Options that each need a sentence.
 * @instead switch - One setting, on or off.
 * @instead navigation - Links to other pages, with the current one marked.
 * @anatomy group
 * @anatomy item
 * @anatomy label
 * @practice Set `bleed` on a `marker="segmented"` group that starts a line on the content keyline. - The thumb then hangs 12px before the keyline as a selected row's fill does, and the first label lands on it.
 * @practice {even} Set `layout="even"` on two to four choices whose words differ in length. - Every choice is then as wide as the widest, so none looks like the main one.
 * @documentation https://fusion.dev/design/components/toggle
 *
 * @slot - The item's label.
 *
 * @csspart item - The radio button.
 * @csspart label - The words, between the `start` and `end` slots, cut short with an ellipsis where the segment is narrower.
 *
 * @cssproperty --toggle-item-color - Text color of an item that is not chosen. Read by the base
 *   layer, which styles the `item` part.
 * @cssproperty --toggle-item-color-selected - Text color of the chosen item, and of each pressed
 *   item in a group that allows several.
 * @cssproperty --toggle-item-padding-inline - Space either side of an item's label.
 */
@customElement('helix-toggle')
export class HelixToggle extends HelixHeadlessToggle {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-toggle': HelixToggle
  }
}
