import { customElement, HelixElement } from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './settings-section-row.css.js'

/**
 * @summary One setting in a section: its name and a line of what it changes at the start, and its control at the end.
 *
 * @description
 * For a setting whose control is short, such as a switch, a select, or a
 * group of toggles. Put rows in a `helix-settings-section`, which spaces them,
 * and a hairline is drawn between two. A field with a label of its own, such
 * as an input, goes in the section without a row.
 *
 * **The control moves under the words where the two do not fit on a line.** A
 * switch keeps its place at the end on a phone, and a wide select does not.
 * `stacked` puts the control under the words at every width, for one that
 * takes the whole column, such as a slider or a list.
 *
 * **Name the control itself.** The control is yours, in the page, so the row's
 * words cannot name it from inside the row. Put a `<label for="…">` in the
 * `label` slot: it names the control, and a press on the words acts on it. For
 * a group of controls, which a label cannot name, set `label` on the row and
 * the same words as the group's `aria-label`.
 *
 * @since 0.317.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/settings-section
 *
 * @slot - The control, or a few of them.
 * @slot description - Replaces `description`, for a line with a link, or one that says for a moment that the setting is saved.
 * @slot label - Replaces `label`, for a `<label>` that names the control.
 *
 * @csspart control - The box around the control.
 * @csspart description - The line under the name.
 * @csspart label - The setting's name.
 * @csspart row - The words and the control.
 * @csspart text - The name and its line, as one column.
 *
 * @cssproperty --settings-section-body-gap - The space between the hairline and the row under it. Set it on the section, which spaces its rows by the same length.
 * @cssproperty --settings-section-border-color - The hairline between two rows.
 * @cssproperty --settings-section-row-text-inline-size - The room the words keep before the control moves under them.
 */
@customElement('helix-settings-section-row')
export class HelixSettingsSectionRow extends HelixElement {
  static override styles: CSSResultGroup = styles

  /** The line under the name, of what the setting changes. */
  @property()
  description = ''

  /** The setting's name. */
  @property()
  label = ''

  /** Puts the control under the words at every width, as wide as the row. */
  @property({ reflect: true, type: Boolean })
  stacked = false

  /**
   * Whether the line under the name is drawn, as the section decides its own:
   * a server, and a render hydrating what it sent, draw it, and only a render
   * that can see the children leaves it out.
   */
  private get describes(): boolean {
    return (
      Boolean(this.description) ||
      !this.childrenKnown ||
      this.knownChildren.some((child) => child.slot === 'description')
    )
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  protected override render(): TemplateResult {
    return html`<div part="row">
      <div part="text">
        <div part="label"><slot name="label">${this.label}</slot></div>
        <p part="description" ?hidden=${!this.describes}><slot name="description" @slotchange=${() => this.requestUpdate()}>${this.description || nothing}</slot></p>
      </div>
      <div part="control"><slot></slot></div>
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-settings-section-row': HelixSettingsSectionRow
  }
}
