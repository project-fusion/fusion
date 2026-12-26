import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessNumberInput } from '@fusion.dev/helix-headless/number-input'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldFrameStyles } from '../../shared/field/field-frame.css.js'
import { styles as fieldGhostStyles } from '../../shared/field/field-ghost.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles } from './number-input-root.css.js'

/**
 * @summary A field for a number, typed or changed with step buttons.
 *
 * @description
 * Uses the same frame as `Input`, so the two line up in a form. A button sits
 * at each end inside the box, so the whole control reads as one field.
 *
 * The number is centered and set in tabular figures, which no other field in
 * the library does. The digits change under repeated presses, and proportional
 * figures would make the number shift as it counts.
 *
 * The stepper buttons are out of the tab order. The field already has four keys
 * for keyboard users, and two more tab stops per number would make a form three
 * times as long to cross.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases NumberField, Stepper, InputNumber
 * @use A number you type or nudge with step buttons, such as a quantity.
 * @instead slider - A value picked from a range by eye.
 * @instead steps - Progress through stages.
 * @anatomy label
 * @anatomy decrement
 * @anatomy control
 * @anatomy increment
 * @practice {formatted} Set `value` as a plain number, such as `1200` for $1,200.00, whatever `format-options` shows. - The format is only what the field shows while it is not being edited, and the form receives the plain number.
 * @practice {steps} Set `step` to the smallest change you accept. - A number typed between two steps moves to the nearest one when you leave the field.
 * @documentation https://fusion.dev/design/components/number-input
 *
 * @slot decrement-icon - Replaces the icon on the step down button.
 * @slot end - Content after the number, such as a unit.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - Help under the control, for content richer than the `hint` text.
 * @slot increment-icon - Replaces the icon on the step up button.
 * @slot label - The label, for content richer than the `label` text.
 * @slot start - Content before the number, such as a unit or an icon.
 *
 * @csspart control - The input that holds the number.
 * @csspart decrement - The button that steps the value down.
 * @csspart field - The box that holds the whole control.
 * @csspart increment - The button that steps the value up.
 *
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --number-input-background-color - The fill behind the number.
 * @cssproperty --number-input-border-color - Edge of the field at rest. Hover, focus and an error still draw their own.
 * @cssproperty --number-input-ghost-align - Where a `ghost` value sits in its field at rest: `start`, `center`, or `end`. A `DataTable` sets it to its column's edge.
 * @cssproperty --number-input-ghost-underline - The color of the round dots under a `ghost` value at rest, which say it can be edited. None by default, and the subtle foreground on a touch screen. A `DataTable` sets it on every editable cell.
 * @cssproperty --number-input-padding-inline - Space at each side of the number, inside the steppers.
 * @cssproperty --number-input-radius - Corner radius of the field.
 * @cssproperty --number-input-size - Height of the field.
 * @cssproperty --number-input-stepper-background-color - Fill behind each stepper button at rest.
 * @cssproperty --number-input-stepper-background-color-hover - Fill behind a stepper button under the pointer.
 * @cssproperty --number-input-stepper-border-color - The rule between each stepper button and the number.
 * @cssproperty --number-input-stepper-color - Icon color of the stepper buttons at rest.
 * @cssproperty --number-input-stepper-color-hover - Icon color of a stepper button under the pointer.
 * @cssproperty --number-input-stepper-icon-size - Width and height of the stepper icons, drawn or slotted.
 * @cssproperty --number-input-stepper-size - Width of each stepper button.
 *
 * @replaces input[type=number]
 */
@customElement('helix-number-input')
export class HelixNumberInput extends HelixHeadlessNumberInput {
  /**
   * How loud the field is. `ghost` is the inline field: it reads as text at
   * rest, takes a well and a text cursor under the pointer, and draws a ring
   * inside its own box while it is edited, so a row it sits in keeps its
   * height. A `DataTable` opens its edited cells in it, and a details list can
   * use it outside a table. An error rings it in the danger color.
   */
  @property({ reflect: true })
  emphasis?: 'ghost'
  static override styles: CSSResultGroup = [
    fieldStyles,
    fieldFrameStyles,
    fieldGhostStyles,
    fieldStackedStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-number-input': HelixNumberInput
  }
}
