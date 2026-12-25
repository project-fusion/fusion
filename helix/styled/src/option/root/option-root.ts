import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessOption } from '@fusion.dev/helix-headless/option/root'
import type { CSSResultGroup } from 'lit'
import { styles as rowStyles } from '../../shared/row/row.css.js'
import { styles as wordsStyles } from '../../shared/words/words.css.js'
import { styles } from './option-root.css.js'

/**
 * @summary One choice in a listbox.
 *
 * @description
 * Selected and active look different. Selected is the value, and active is
 * where the keyboard is. If both looked the same, you could not tell what you
 * picked from where you are while moving through the list with the arrow keys.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Item
 * @use A choice you write inside a Select, a Listbox, or a Combobox.
 * @instead radio - One choice from a group of radios on the page.
 * @instead toggle - One option in a group of toggles, such as list or grid.
 * @instead menu - A command that runs when you choose it.
 * @anatomy item
 * @anatomy label
 * @practice Put a tile's image in `media`, with empty alternative text. - The row stays the option, and its label stays its name.
 * @practice Set `text-value` on an option whose content is a picture, or more than its name. - Typing in the list matches those words.
 * @documentation https://fusion.dev/design/components/option
 *
 * @cssproperty --option-active-background-color - The background of the option the keyboard is on.
 * @cssproperty --option-block-padding - The space above and below the option. `Command` increases it for its longer list of rows.
 * @cssproperty --option-hover-background-color - The background of an option under the pointer that is not the active one. A listbox clears it, since its highlight follows the pointer.
 * @cssproperty --option-media-aspect-ratio - The shape of the image in `media`, as a width over a height. Defaults to `4 / 3`.
 * @cssproperty --option-media-radius - The corner radius of the image in `media`.
 * @cssproperty --option-padding - The space before the label, shared with a group heading.
 * @cssproperty --option-radius - The corner radius of the row. A listbox and a select remove it.
 */
@customElement('helix-option')
export class HelixOption extends HelixHeadlessOption {
  static override styles: CSSResultGroup = [rowStyles, wordsStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-option': HelixOption
  }
}
