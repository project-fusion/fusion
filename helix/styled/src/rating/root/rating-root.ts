import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessRating } from '@fusion.dev/helix-headless/rating'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles } from './rating-root.css.js'

/**
 * @summary A row of marks, such as stars, for giving or showing a score.
 *
 * @description
 * Draws the marks and the clip that fills them partway. The value and how it is
 * chosen come from the headless base class.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Stars, Score, Review score
 * @use A score given or shown as a row of marks, such as stars on a review.
 * @instead slider - A value picked from a long range by dragging.
 * @instead meter - A measurement in a known range, such as storage used.
 * @anatomy label
 * @anatomy fill
 * @anatomy track
 * @practice {halves} Set `step` to `0.5` for half marks. - Five marks at a half step give ten places to press.
 * @practice {review-summary} Set `readonly` to show a score. - A read-only rating is announced as a displayed value and does not look disabled.
 * @documentation https://fusion.dev/design/components/rating
 *
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - Help under the control, for content richer than the `hint` text.
 * @slot label - The label, for content richer than the `label` text.
 * @slot mark - The shape of a mark, copied into every position. When the slot is
 * empty, the stylesheet draws a mark, and `--rating-mark` changes its shape.
 *
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --rating-color - The color of a filled mark.
 * @cssproperty --rating-empty-color - The color of an unfilled mark.
 * @cssproperty --rating-gap - The space between marks.
 * @cssproperty --rating-mark - The shape of one mark, as a mask image.
 * @cssproperty --rating-size - The size of one mark.
 */
@customElement('helix-rating')
export class HelixRating extends HelixHeadlessRating {
  static override styles: CSSResultGroup = [fieldStyles, fieldStackedStyles, styles]

  /**
   * The shape of each mark. `dots` draws plain circles.
   *
   * The registry's word, because the question is the registry's: `Avatar`,
   * `Skeleton`, `IconButton`, `Meter` and `Progress` each ask what geometry
   * their own thing is cut to under this name, and `dots` is already a value
   * the axis holds. What is picked here is the outline of one mark and nothing
   * else, which is a shape and not a component-specific choice.
   *
   * `dots` drops the glyph for a plain circle, which says how much rather than
   * how good: a star carries a judgment that a level of spice, a difficulty or
   * a confidence has not earned. Either way it is one shape repeated and
   * clipped to the score, so halves work in both. A scale whose marks are
   * *different* drawings is a set of choices rather than a quantity: that is
   * `Radio.Group`, whose options already carry a value and a name each.
   *
   * **The star is the resting one and has no word**, which is the rule every
   * axis follows and is also what this family needed anyway: it reflects, so a
   * default would write the resting value onto every server-rendered rating,
   * an attribute React holds no prop for and so a hydration mismatch for each
   * one. The stylesheet names only `dots`, so an unset one draws the star by
   * landing on the base rule.
   */
  @property({ reflect: true })
  shape?: 'dots'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-rating': HelixRating
  }
}
