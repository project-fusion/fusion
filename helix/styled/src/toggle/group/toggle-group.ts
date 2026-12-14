import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessToggleGroup } from '@fusion.dev/helix-headless/toggle'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as focusRingStyles } from '../../shared/focus-ring/focus-ring.css.js'
import { styles } from './toggle-group.generated.css.js'

/**
 * @summary A row of options with the selection marked by a moving indicator.
 *
 * @description
 * The indicator moves between items, so a change of selection is one moving
 * object the eye can follow.
 *
 * It animates `translate` and `inline-size`. Animating width is an exception to
 * the transform and opacity rule, and it is safe because the indicator is out
 * of flow and its width reflows nothing else. Scaling would distort the corner
 * radius.
 *
 * **Toggle Group or Button Group.** A Toggle Group is a segmented control: one
 * track, a marker on the choice, and Toggle items. For a row of joined Buttons
 * and Icon Buttons that stay pressed, such as a formatting toolbar, with
 * Button's tones, emphasis, sizes, and icon-only buttons, use a Button Group
 * with `selection-mode`.
 *
 * @since 0.1.0
 * @status stable
 * @aliases Segmented, Segmented picker, SegmentedControl
 * @documentation https://fusion.dev/design/components/toggle
 *
 * @slot - The group's items.
 * @slot end - Content after the track, on the same line, such as a count or a reset.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - Help under the control, for content richer than the `hint` text.
 * @slot label - The label, for content richer than the `label` text.
 * @slot start - Content before the track, on the same line, such as an icon or a caption.
 *
 * @csspart indicator - The moving marker behind the selected item.
 *
 * @cssproperty --toggle-group-background-color - The groove behind the items, when the group is framed.
 * @cssproperty --toggle-group-border-color - The edge of the groove, when the group is framed.
 * @cssproperty --toggle-group-hover-background-color - The wash under the pointer, which glides from item to item.
 * @cssproperty --toggle-group-indicator-color - The fill of the moving marker, and of each pressed item under `selection-mode="multiple"`.
 * @cssproperty --toggle-group-indicator-shadow - The shadow of the moving marker and of each pressed item.
 * @cssproperty --toggle-group-item-radius - Corner radius of each item, the marker, and a pressed item's fill. Without it, the curve stays concentric with the groove.
 * @cssproperty --toggle-group-radius - Corner radius of the groove, when the group is framed.
 */
@customElement('helix-toggle-group')
export class HelixToggleGroup extends HelixHeadlessToggleGroup {
  /**
   * How the group is set apart from the page.
   *
   * Separation rather than emphasis, because what `plain` drops is the
   * background *and* the border: the question is where the group ends, not how
   * much ink it claims. Unset, the track has a fill and an edge. There is no
   * `outlined`: with no fill, a white thumb on a white page disappears.
   *
   * **The track itself is not on this axis, and `Tabs` reaches the same one
   * from the other side.** There it is `marker="segmented"`, opted into,
   * because a row of tabs is a row until asked; here it is the resting state,
   * because a group of toggles is one control. Same groove, opposite polarity,
   * and what decides the polarity is which reading is ordinary for the family.
   */
  @property({ reflect: true })
  separation?: 'plain'

  static override styles: CSSResultGroup = [focusRingStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-toggle-group': HelixToggleGroup
  }
}
