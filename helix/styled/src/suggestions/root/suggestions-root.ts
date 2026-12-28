import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessSuggestions } from '@fusion.dev/helix-headless/suggestions'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
/* Inherited from the base along with the template: this file has no
   `<helix-listbox>` in it to remind anyone. */
import '../../listbox/index.js'
import { styles as floatingEntranceStyles } from '../../shared/floating/entrance.css.js'
import { styles as floatingPanelStyles } from '../../shared/floating/panel.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './suggestions-root.css.js'

/**
 * @summary A list of suggestions for the word being typed in a text field, such as people after `@` or commands after `/`.
 *
 * @description
 * The list opens over the field and is as wide as it. Its rows are the rows of
 * Select and Combobox, and on a touch screen each is at least 44 pixels tall.
 * A description that is too long for its row ends in an ellipsis.
 *
 * @since 0.320.0
 * @status experimental
 * @category forms
 * @aliases Mentions, Slash commands
 * @use People, commands, or emoji to offer while someone writes.
 * @instead combobox - A field whose whole answer is one option.
 * @instead command - Commands you find by typing, from anywhere on the page.
 * @anatomy listbox
 * @anatomy footer?
 * @practice Import Option beside Suggestions. - An option belongs to the Option family, which Suggestions does not register.
 * @practice Set `trigger-at` for commands, so they count only at the start of the text. - A command begins the message, so a slash later in the text is only a slash.
 * @documentation https://fusion.dev/design/components/suggestions
 *
 * @cssproperty --suggestions-border-color - Color of the panel's edge.
 * @cssproperty --suggestions-border-width - Width of the panel's edge. Follows `--helix-border-floating`. Set it to `0` for the shadow alone.
 * @cssproperty --suggestions-max-block-size - Tallest the list grows before it scrolls. Defaults to `15rem`.
 * @cssproperty --suggestions-panel-size - Width of the panel. Follows the field by default.
 * @cssproperty --suggestions-shadow - Shadow under the panel. Follows `--helix-shadow-floating`.
 */
@customElement('helix-suggestions')
export class HelixSuggestions extends HelixHeadlessSuggestions {
  /**
   * The list's surface: `frosted` or `glass`, as on Menu and Popover.
   *
   * Absent is the opaque overlay surface. `clear` draws `glass`, because the
   * list holds text. Unset, it takes the theme's `--helix-material-default`
   * each time the list opens.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'

  constructor() {
    super()
    new MaterialDefaultController(this)
  }

  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    liveStyles,
    floatingPanelStyles,
    floatingEntranceStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-suggestions': HelixSuggestions
  }
}
