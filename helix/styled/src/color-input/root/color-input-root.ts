import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessColorInput } from '@fusion.dev/helix-headless/color-input'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
/* Inherited from the base along with the template: this file has no
   `<helix-color-picker>` in it to remind anyone. */
import '../../color-picker/index.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldFrameStyles } from '../../shared/field/field-frame.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as floatingEntranceStyles } from '../../shared/floating/entrance.css.js'
import { styles as floatingPanelStyles } from '../../shared/floating/panel.css.js'
import { styles } from './color-input-root.css.js'

/**
 * @summary A field for a color, typed in any syntax or picked from a panel.
 *
 * @description
 * The frame wraps the whole field, so the trigger sits inside the same box as
 * the text and one focus ring surrounds the control.
 *
 * The trigger fills the trailing end of the field. It is a swatch of the
 * current color at the full height of the control. Date Input's calendar
 * trigger stays icon-sized, because it stands for an action.
 *
 * The panel has no padding and clips its content, so the square runs to the
 * panel's edges and takes its rounded corners. The picker pads its own lower
 * rows.
 *
 * With `inline`, the picker sits in the page under the field with no panel
 * around it, as wide as the field up to 28rem. Set `--color-picker-grid-ratio`
 * for a shorter square, such as `5 / 2` on a phone.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases ColorField, ColourInput, InputColor
 * @use A color in a form, typed in any syntax or picked from a panel that opens.
 * @instead color-picker - A picker that stays open on the page, such as in a theme editor.
 * @anatomy label
 * @anatomy field
 * @anatomy trigger
 * @anatomy hint?
 * @anatomy surface
 * @practice {swatch-only} Set `trigger="swatch"` where the color is one setting among many, such as in a toolbar. - A swatch cannot be read or pasted into until the panel is open, so keep the field where the color is the answer.
 * @documentation https://fusion.dev/design/components/color-input
 *
 * @cssproperty --color-input-background-color - Fill behind the field.
 * @cssproperty --color-input-border-color - Color of the panel's edge.
 * @cssproperty --color-input-border-width - Width of the panel's edge. Defaults to `--helix-border-floating`, a hairline, so the panel has an edge as well as its shadow over a dark page. Set it to `0` for the shadow alone.
 * @cssproperty --color-input-panel-size - Width of the panel, and so of the square. Defaults to 264px, and to the field's width with `inline`.
 * @cssproperty --color-input-shadow - Shadow under the panel. Defaults to `--helix-shadow-floating`, so the panel keeps a shadow over any content below it.
 *   `--helix-shadow-floating`: a floating surface sits over content nobody can predict, so it
 *   keeps a lift by default.
 * @cssproperty --color-input-swatch-radius - Corner radius of the swatch in `trigger="swatch"`.
 * @cssproperty --color-input-swatch-size - Edge length of the swatch in `trigger="swatch"`.
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 *
 * @replaces input[type=color]
 */
@customElement('helix-color-input')
export class HelixColorInput extends HelixHeadlessColorInput {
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
    fieldStyles,
    fieldFrameStyles,
    fieldStackedStyles,
    floatingPanelStyles,
    floatingEntranceStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-color-input': HelixColorInput
  }
}
