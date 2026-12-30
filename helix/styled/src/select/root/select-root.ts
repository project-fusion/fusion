import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessSelect } from '@fusion.dev/helix-headless/select'
import { type CSSResultGroup, html, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as floatingEntranceStyles } from '../../shared/floating/entrance.css.js'
import { styles as floatingPanelStyles } from '../../shared/floating/panel.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles as wordsStyles } from '../../shared/words/words.css.js'
import { styles } from './select-root.css.js'
/* The list the panel draws. Without it, a consumer importing
   `@fusion.dev/helix/select` alone gets a select whose panel never upgrades.
   The options are the page's to import, from `@fusion.dev/helix/option`. */
import '../../listbox/index.js'

/**
 * @summary A control that opens a list of options to choose from.
 *
 * @description
 * The trigger uses the same frame as `Input`, so it lines up with the fields
 * beside it in a form. A trigger that looked like a button would read as an
 * action.
 *
 * The panel uses an overlay surface. Its shadow shows that it sits over the
 * page and sets it apart from the field it opened from.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Dropdown, Picker
 * @use One value from a short list.
 * @instead combobox - A list long enough that you type to find the value.
 * @instead radio - Up to five options you should see without opening anything.
 * @instead menu - An action that runs when you choose it.
 * @anatomy label
 * @anatomy trigger
 * @anatomy indicator
 * @anatomy surface
 * @practice Import Option beside Select. - An option belongs to the Option family, which Select does not register.
 * @practice Group options with `Option.Group`, and divide them with `Option.Separator`. - The Option import registers all three.
 * @practice {long-list} Set `items` for a list too long to draw whole. - The list draws only the options in sight, and the trigger, its keys, and the form still read the whole set.
 * @documentation https://fusion.dev/design/components/select
 *
 * @cssproperty --field-border-color - Edge of every field at rest, set once for all of them. A hook of the field's own comes first.
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --select-border-color - Color of the panel's edge.
 * @cssproperty --select-border-width - Width of the panel's edge. Defaults to
 *   `--helix-border-floating`, a hairline, so the panel has an edge as well as its shadow over a dark page. Set it to `0` for the shadow alone.
 * @cssproperty --select-field-border-color - Edge of the field at rest, as `--input-border-color` is Input's. Hover, focus and an error still draw their own.
 * @cssproperty --select-ghost-align - Where a `ghost` value sits in its field at rest: `start`, `center`, or `end`. A `DataTable` sets it to its column's edge.
 * @cssproperty --select-ghost-underline - The color of the round dots under a `ghost` value at rest, which say it can be edited. None by default, and the subtle foreground on a touch screen. A `DataTable` sets it on every editable cell.
 * @cssproperty --select-scrim-color - With the sheet imported, the color of the backdrop behind an open sheet. Defaults to `--helix-color-overlay`, as Drawer's scrim does.
 * @cssproperty --select-shadow - Shadow under the panel. Defaults to
 *   `--helix-shadow-floating`, because the panel can sit over any content.
 * @cssproperty --select-surface-max-block-size - Maximum height of the panel. As a sheet, it defaults to the window's height less four steps at the top.
 *
 * @replaces select
 */
@customElement('helix-select')
export class HelixSelect extends HelixHeadlessSelect {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    liveStyles,
    fieldStyles,
    fieldStackedStyles,
    floatingPanelStyles,
    floatingEntranceStyles,
    wordsStyles,
    styles,
  ]

  /**
   * How strongly the trigger is drawn. Leave it unset for a framed field, or
   * set `ghost` for a trigger with no fill or edge.
   *
   * **The first field in this library to take an axis, and the case that asked
   * for it is a control in a row rather than a control on a form.** A chat's
   * composer wants a model picker beside an attachment button and a send button:
   * at the field's own frame it is 40 pixels of bordered well in a line of 28
   * pixel glyphs, and it reads as the composer's subject rather than as one of
   * its tools. The same is true of a select in a toolbar, in a table header, or
   * inside a sentence.
   *
   * - Unset is the frame an `Input` wears, which is what a form wants: a control
   *   that looks like a button among fields reads as an action rather than an
   *   answer.
   * - `ghost` drops the fill and the edge, takes the width of what is in it, and
   *   puts the mark against the value instead of at the far end of the control.
   *
   * **`emphasis` and not `separation`, which the registry decides rather than
   * taste.** Emphasis is asked of controls, how loud this one is; separation is
   * asked of containers, where the surface ends. A trigger is a control, and a
   * family may not declare both. Three of the five values are refused: `solid`
   * and `subtle` are a button's way of being the one thing to press, which is
   * not a thing an answer should ever be, and `muted` is the quiet ink `Text`
   * takes, where a trigger's loudness is its frame rather than its ink.
   * `outlined` is what the unset frame already draws, so writing it would be
   * writing the resting state out.
   *
   * **Every field wearing `field-frame.css` wants this too and does not have it
   * yet**, which this trigger is not one of: it draws its own frame below. An
   * inline number input in a toolbar is as reasonable as an inline select. They
   * are left alone rather than swept, because each has a different thing inside
   * the frame and guessing at a set of them is how an axis ends up meaning four
   * things, which is the fault `appearance` was retired for.
   */
  @property({ reflect: true })
  emphasis?: 'ghost'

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

  /** The trigger in a box that asks for the field's width, with whatever stands beside the answer in it. */
  protected override renderTrigger(): TemplateResult {
    return html`<div class="field">${super.renderTrigger()}</div>`
  }

  /** The answer in a box of its own, which is what ends in an ellipsis. */
  protected override renderValue(): unknown {
    return html`<span class="room"><span class="answer">${super.renderValue()}</span></span>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-select': HelixSelect
  }
}
