import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessToggleGroup } from '@fusion.dev/helix-headless/toggle'
import type { CSSResultGroup, PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as focusRingStyles } from '../../shared/focus-ring/focus-ring.css.js'
import { styles } from './toggle-group.generated.css.js'

/**
 * @summary A row of joined options with the selection marked by a moving indicator.
 *
 * @description
 * The items are joined in one frame, and the indicator, a quiet fill with an
 * ink underline, moves between them, so a change of selection is one moving
 * object the eye can follow. `marker="segmented"` draws a groove with a
 * raised thumb instead.
 *
 * Each item is as wide as its own words. `layout="even"` makes them all as
 * wide as the widest.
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
 * @cssproperty --toggle-group-background-color - Behind the items: the groove under `marker="segmented"`, and nothing by default.
 * @cssproperty --toggle-group-border-color - The group's frame and the hairlines between joined segments, and the groove's edge under `marker="segmented"`.
 * @cssproperty --toggle-group-hover-background-color - The wash under the pointer, which glides from item to item.
 * @cssproperty --toggle-group-indicator-color - The fill of the moving marker, and of each pressed item under `selection-mode="multiple"`.
 * @cssproperty --toggle-group-indicator-shadow - The shadow of the moving marker and of each pressed item.
 * @cssproperty --toggle-group-item-radius - Corner radius of each item, the marker, and a pressed item's fill. Without it, the curve stays concentric with the groove.
 * @cssproperty --toggle-group-radius - Corner radius of the group's frame, or of the groove under `marker="segmented"`.
 */
@customElement('helix-toggle-group')
export class HelixToggleGroup extends HelixHeadlessToggleGroup {
  /**
   * Sets the first item's words on the group's own edge, with the thumb
   * hanging past it, under `marker="segmented"`.
   *
   * The thumb, which is the state fill, starts `--helix-space-fill-outdent`,
   * 12px, before the group's edge, and each item's inset is the outdent, so
   * the first label lands on the keyline the content around it starts on, and
   * the thumb hangs as a selected row's fill below it does. The groove keeps
   * its padding and its edge, drawn clear, and starts that much further out,
   * and its corner is the thumb's plus that inset, so the two nest.
   *
   * **Off by default**, because only you know that the group starts a line on
   * the keyline. The parent leaves the room. The joined form is a bordered
   * control, which puts its outer edge on the keyline, so `bleed` changes
   * nothing there.
   */
  @property({ reflect: true, type: Boolean })
  bleed = false

  /**
   * How the items share the row. Unset, each is as wide as its own words.
   * `even` gives every item the width of the widest one, with its words
   * centered.
   *
   * Use `even` for two to four short words of different lengths, where uneven
   * items read as uneven weight. The group is then as wide as its items need,
   * and a group you stretch shares the row equally. Where the row is too
   * narrow for every item at that width, the items take their own widths
   * and wrap, as they do with no `layout`.
   *
   * It applies to a row. A column of items is one width whatever `layout` says.
   */
  @property({ reflect: true })
  layout?: 'even'

  /**
   * How the chosen item is marked: unset, joined segments with a quiet fill
   * and an ink underline along the chosen one's foot; `segmented`, a groove with a
   * raised thumb that slides to it.
   *
   * **Joined is the resting form**: it tells
   * the choice by a fill, an underline and the label's strength, never by hue,
   * and its hairline frame matches a field's. `segmented` is the groove this
   * group drew until then, the same word and the same groove as `Tabs`'
   * `marker="segmented"`, offered for a softer look.
   *
   * Reflected and left unset by default, so the host carries nothing a
   * consumer's server markup does not already have.
   */
  @property({ reflect: true })
  marker?: 'segmented'

  /**
   * How the group is set apart from the page.
   *
   * Separation rather than emphasis, because what `plain` drops is the
   * background *and* the border: the question is where the group ends, not how
   * much ink it claims. Unset, the group is framed: joined segments in a
   * hairline frame, or under `marker="segmented"` a groove with a fill and an
   * edge. `plain` drops the frame and keeps the hairlines between joined
   * segments. There is no `outlined`: with no fill, a white thumb on a white
   * page disappears.
   *
   * **The track itself is not on this axis.** Which marker the group draws
   * is `marker`; `segmented` there is the same groove `Tabs` opts into with
   * its own `marker="segmented"`.
   */
  @property({ reflect: true })
  separation?: 'plain'

  static override styles: CSSResultGroup = [focusRingStyles, styles]
}

/** How wide a box is laid out, which a group drawn turned or scaled keeps. */
const widthOf = (box: Element): number => Number.parseFloat(getComputedStyle(box).inlineSize) || 0

declare global {
  interface HTMLElementTagNameMap {
    'helix-toggle-group': HelixToggleGroup
  }
}
