import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessFilterInput } from '@fusion.dev/helix-headless/filter-input'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as collectionStateStyles } from '../../shared/collection/state.css.js'
import { styles as dictationStyles } from '../../shared/dictation/dictation.css.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldFrameStyles } from '../../shared/field/field-frame.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as floatingEntranceStyles } from '../../shared/floating/entrance.css.js'
import { styles as floatingPanelStyles } from '../../shared/floating/panel.css.js'
import { styles as glyphStyles } from '../../shared/glyph/glyph.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles as tagRowStyles } from '../../shared/tags/tags.css.js'
import { styles } from './filter-input-root.css.js'
import '../../voice-level/index.js'

/**
 * @summary A text field for filters, with the active filters shown in it as tokens.
 *
 * @description
 * The frame is drawn around the field, so the tokens sit in the same box as the
 * text and one focus ring surrounds the whole control. The field grows one line
 * at a time as tokens are added, as Combobox does when it holds a selection.
 *
 * Tokens are your own elements, so the only rule for them keeps their size and
 * stops them running past the field. A `Tag` slotted into `tags` already looks
 * like a token.
 *
 * The suggestion panel is this element's own box with `role="listbox"`, and the
 * options pass their own `helix-before-select` through it. Combobox puts a
 * `helix-listbox` in its panel, which scrolls, because Combobox owns the
 * selection. This panel has no list inside it, so the panel itself scrolls.
 *
 * Height comes from the region, like every other control. Set `data-density` on
 * a container. The element has no `size`.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases SearchField, FacetInput, TokenInput
 * @use Several filters that narrow a list or a table, each shown in the field as a token.
 * @instead combobox - One value from a long list, found by typing.
 * @instead input - A single line of text, such as a search term.
 * @instead find - Words you find in content, moving among the matches.
 * @anatomy label
 * @anatomy chip
 * @anatomy control
 * @practice {suggesting} Import Option beside Filter Input for anything in `suggestions`. - A suggestion is an option, the Option family's, which the field does not register.
 * @practice {picking} Import the Filter Input `menu` entry to write a `FilterMenu`. - `FilterMenu` draws its pages with Menu, which the family's own entry leaves out.
 * @practice {dismissing} Remove a token in `tags` from your markup when it asks to go. - The field only sends the request, from the remove button or from Backspace.
 * @documentation https://fusion.dev/design/components/filter-input
 *
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --filter-input-action-padding-inline - The space on either side of a slotted control's label. It follows `--helix-space-xs`, the space a token uses.
 * @cssproperty --filter-input-action-size - The height of a control slotted at either end. It follows `--helix-size-tag`, so it matches the height of the tokens beside it.
 * @cssproperty --filter-input-background-color - The fill behind the field.
 * @cssproperty --filter-input-border-color - The color of the suggestion panel's border.
 * @cssproperty --filter-input-border-width - The width of the suggestion panel's border. It follows `--helix-border-floating`.
 * @cssproperty --filter-input-clear-color - The clear button's icon at rest.
 * @cssproperty --filter-input-clear-color-hover - The clear button's icon under the pointer.
 * @cssproperty --filter-input-control-size - The smallest width the text keeps as tokens fill the line. Below it, the text wraps to its own line.
 * @cssproperty --filter-input-field-border-color - The field's edge at rest. Hover, focus, and an error still draw their own.
 * @cssproperty --filter-input-lead-border-color - The color of the line between the leading box and the text.
 * @cssproperty --filter-input-move-duration - How long a filter takes to fade in, to fade as it leaves, or to slide to its new place. Defaults to `--helix-duration-normal`. `0ms` moves nothing.
 * @cssproperty --filter-input-move-easing - The curve a filter fades and slides along. Defaults to `--helix-easing-standard`.
 * @cssproperty --filter-input-padding-inline - Space at each side of the field, inside its edge.
 * @cssproperty --filter-input-panel-size - The width of the suggestion panel. It matches the field by default.
 * @cssproperty --filter-input-radius - Corner radius of the field.
 * @cssproperty --filter-input-shadow - The shadow under the panel. It follows
 *   `--helix-shadow-floating`. The panel can sit over any content, so it has a
 *   shadow by default.
 * @cssproperty --filter-input-size - The height of the empty field. The field grows from this height.
 */
@customElement('helix-filter-input')
export class HelixFilterInput extends HelixHeadlessFilterInput {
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

  /* So the chips `chips` writes are this tier's `helix-filter-chip`. */
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    liveStyles,
    glyphStyles,
    fieldStyles,
    fieldFrameStyles,
    fieldStackedStyles,
    tagRowStyles,
    floatingPanelStyles,
    floatingEntranceStyles,
    collectionStateStyles,
    styles,
    dictationStyles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-filter-input': HelixFilterInput
  }
}
