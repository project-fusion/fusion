import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessDescriptionList } from '@fusion.dev/helix-headless/description-list'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './description-list-root.generated.css.js'

/**
 * @summary A list of labels and their values, such as a details panel.
 *
 * @description
 * Labels are muted and values use the style of the surrounding text, so the
 * values stand out and the labels help you find them. With `direction="row"`,
 * the labels share one column as wide as the longest label, and the values
 * start on one line beside it.
 *
 * **Below about 22rem of its own width, the row layout stacks** each label
 * above its value. The width is measured on the list, because a details panel
 * can be a sidebar on a wide screen or the whole of a narrow one. Below that
 * width the label column leaves too little room for the values.
 *
 * **For a summary, set `width="auto"` and `justify="between"`.** The list is as
 * wide as its widest pair, labels sit on the start edge, and values sit on the
 * end edge in tabular figures, as in a set of totals.
 *
 * **For a rule between pairs, set `divided`.** The rule sits in the middle of
 * the gap, so the pairs keep the same room on either side of it.
 *
 * @since 0.1.0
 * @status stable
 * @category data
 * @aliases Data list, Key-value list, Details, Properties
 * @use One record's fields, each label beside its value, such as a details panel.
 * @instead table - Several records compared field by field, in columns.
 * @instead object-inspector - A nested value, such as an API response, that you open as a tree.
 * @anatomy item
 * @anatomy label
 * @anatomy value
 * @documentation https://fusion.dev/design/components/description-list
 *
 * @cssproperty --description-list-column-gap - The space between the column of labels and the column of values, with `direction="row"`.
 * @cssproperty --description-list-divider-color - The color of the rule between pairs, with `divided`.
 * @cssproperty --description-list-divider-width - The thickness of the rule between pairs, with `divided`.
 * @cssproperty --description-list-gap - Space between one pair and the next. The default is smaller with `direction="row"` than when stacked. Setting this property replaces both defaults.
 * @cssproperty --description-list-label-width - The width of the column of labels, with `direction="row"`. Defaults to the width of the longest label, up to two fifths of the list; set a length such as `10rem` to line up several lists.
 */
@customElement('helix-description-list')
export class HelixDescriptionList extends HelixHeadlessDescriptionList {
  static override styles: CSSResultGroup = styles

  /**
   * Draws a rule between one pair and the next, in the middle of the gap, as
   * a details panel with many rows often does. Off by default, where space
   * alone separates the pairs.
   */
  @property({ reflect: true, type: Boolean })
  divided = false

  /**
   * Where the values sit, beside their labels.
   *
   * Absent, each value starts right after the label column. `between` sets it on
   * the end edge instead, with the label on the start one, and in figures of one
   * width so a column of numbers lines up by its digits. Only with
   * `direction="row"`: stacked, a label and its value share one edge already.
   *
   * Flex's value for the same idea, under a shorter name than Flex's own:
   * there it is `justify-content`, the CSS property it sets, and here the
   * underlying layout is a grid handing an edge down to each item as a custom
   * property, so the labels still share one column while the values share an
   * end. Naming a property this does not set after it would be the wrong kind
   * of precision.
   */
  @property({ reflect: true })
  justify?: 'between'

  /**
   * How wide the list is.
   *
   * Absent, it fills the row it is in. `auto` is as wide as its widest pair,
   * which is what a summary beside other content wants.
   *
   * **At `auto` the list does not stack when narrow.** The fallback measures the
   * list's own width, and a list sized by its content has no width of its own to
   * measure: containment would size it to nothing. It is capped at its container
   * instead, and a long value wraps inside its column.
   */
  @property({ reflect: true })
  width?: 'auto'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-description-list': HelixDescriptionList
  }
}
