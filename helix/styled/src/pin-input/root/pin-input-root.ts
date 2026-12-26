import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessPinInput } from '@fusion.dev/helix-headless/pin-input'
import type { CSSResultGroup } from 'lit'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles } from './pin-input-root.css.js'

/**
 * @summary A field for a short code, with one box for each character.
 *
 * @description
 * Square boxes at the control height, with space between them so the code reads
 * as separate characters.
 *
 * The focus ring is on the box the caret is in, so you can see which character
 * comes next, and the caret is drawn there while it is empty.
 *
 * Figures are tabular, so every digit takes the same width and the row does not
 * shift as you type.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases PinField, OTP, One-time code, Verification code, InputPin
 * @use A short code typed one character to a box, such as a verification code.
 * @instead input - A password, or any text of no fixed length.
 * @instead number-input - A number, such as a quantity.
 * @anatomy label
 * @anatomy cell
 * @anatomy hint?
 * @practice {length-and-type} Set `type="alphanumeric"` for a code with letters. - The default keeps digits alone, and drops a letter typed or pasted.
 * @practice Set `case="upper"` where your service reads a code in capitals. - Letters are then turned to capitals as they are typed or pasted.
 * @documentation https://fusion.dev/design/components/pin-input
 *
 * @csspart caret - The caret, drawn in the empty box it is in while the field has focus.
 * @csspart cell - One box.
 * @csspart cell-active - The box the caret is in, while the field has focus. Set together with `cell`.
 * @csspart cell-filled - A box that holds a character. Set together with `cell`.
 * @csspart field - The row of boxes.
 * @csspart placeholder - The `placeholder` text in an empty box.
 * @csspart separator - The text `format` draws between two boxes.
 *
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --pin-input-caret-color - The color of the caret drawn in an empty box. Without it, the character color applies.
 * @cssproperty --pin-input-cell-background-color - Fill behind each box.
 * @cssproperty --pin-input-cell-border-color - Edge of each box at rest. Hover, focus and an error still draw their own.
 * @cssproperty --pin-input-cell-border-color-focus - Edge of the box the caret is in.
 * @cssproperty --pin-input-cell-color - The color of a typed character.
 * @cssproperty --pin-input-cell-font-size - The size of a typed character.
 * @cssproperty --pin-input-cell-radius - Corner radius of each box.
 * @cssproperty --pin-input-cell-size - Width and height of each box.
 * @cssproperty --pin-input-gap - The space between one box and the next.
 * @cssproperty --pin-input-placeholder-color - The color of the `placeholder` text in an empty box.
 * @cssproperty --pin-input-separator-color - The color of the text `format` draws between boxes.
 */
@customElement('helix-pin-input')
export class HelixPinInput extends HelixHeadlessPinInput {
  static override styles: CSSResultGroup = [fieldStyles, fieldStackedStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-pin-input': HelixPinInput
  }
}
