import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessCombobox } from '@fusion.dev/helix-headless/combobox'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
/* Inherited from the base along with the template: this file has no
   `<helix-listbox>` in it to remind anyone. */
import '../../listbox/index.js'
import '../../tag/root/index.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldFrameStyles } from '../../shared/field/field-frame.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as floatingEntranceStyles } from '../../shared/floating/entrance.css.js'
import { styles as floatingPanelStyles } from '../../shared/floating/panel.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles as tagRowStyles } from '../../shared/tags/tags.css.js'
import { styles } from './combobox-root.css.js'

/**
 * @summary A text field that filters a list of options as you type.
 *
 * @description
 * The frame is drawn around the field, so the caret, the marks, and the focus
 * ring sit inside one outline around the whole control. Input, Color Input, and
 * Date Input use the same arrangement.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Autocomplete, Typeahead, Search select
 * @use One value from a long list, found by typing.
 * @instead select - A short list you scan.
 * @instead filter-input - Several values that narrow a list.
 * @anatomy label
 * @anatomy field
 * @anatomy hint?
 * @anatomy surface
 * @practice Import Option beside Combobox. - An option belongs to the Option family, which Combobox does not register.
 * @practice {creatable} Add the option yourself when `creatable` sends its create event. - The options are your light DOM, and your framework would render over an option the combobox inserted.
 * @documentation https://fusion.dev/design/components/combobox
 *
 * @cssproperty --combobox-background-color - Fill behind the field.
 * @cssproperty --combobox-border-color - Color of the panel's edge.
 * @cssproperty --combobox-border-width - Width of the panel's edge. Follows
 *   `--helix-border-floating`, a hairline, so the panel has an edge as well as its shadow over a dark page. Set it to `0` for the shadow alone.
 * @cssproperty --combobox-control-size - Smallest the text field shrinks to once tags share its line.
 * @cssproperty --combobox-field-border-color - Edge of the field at rest, as `--input-border-color` is Input's. Hover, focus and an error still draw their own.
 * @cssproperty --combobox-move-duration - How long a tag takes to fade in, to fade as it leaves, or to slide to its new place. Defaults to `--helix-duration-normal`. `0ms` moves nothing.
 * @cssproperty --combobox-move-easing - The curve a tag fades and slides along. Defaults to `--helix-easing-standard`.
 * @cssproperty --combobox-panel-size - Width of the panel. Follows the field by default.
 * @cssproperty --combobox-scrim-color - With the sheet imported, the color of the backdrop under the field while the list is open as a sheet. Defaults to `--helix-color-overlay`, as Drawer's scrim does.
 * @cssproperty --combobox-shadow - Shadow under the panel. Follows `--helix-shadow-floating`.
 *   A floating panel can sit over any content, so it has a shadow by default.
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 */
@customElement('helix-combobox')
export class HelixCombobox extends HelixHeadlessCombobox {
  /**
   * The list's surface: `frosted` or `glass`, as on `Menu` and `Popover`.
   *
   * Absent is the opaque overlay surface. `glass` is the page's translucent
   * ground over the theme's blur, `frosted` the same pair turned up, and
   * `clear` draws `glass`, because the list holds text.
   *
   * Unset, it takes the theme's `--helix-material-default`, when the field
   * connects and each time its list opens, so a theme that names its floating
   * surfaces' material once reaches this list as well.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'

  constructor() {
    super()
    /* The theme's `--helix-material-default` where no `material` is set: see `MaterialDefaultController`. */
    new MaterialDefaultController(this)
  }

  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    liveStyles,
    fieldStyles,
    fieldFrameStyles,
    fieldStackedStyles,
    tagRowStyles,
    floatingPanelStyles,
    floatingEntranceStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-combobox': HelixCombobox
  }
}
