import { customElement, HelixElement, numberConverter } from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './settings-section-root.css.js'

/**
 * @summary One section of a settings page: its name and a line of what it holds beside its fields, and a hairline under it.
 *
 * @description
 * A settings page is a run of these. Each puts its `heading` and its
 * `description` in a column at the start, and its fields in a column beside
 * them, at most a field's comfortable width. A hairline separates it from the
 * next, and the last on a page draws none, since nothing follows it.
 *
 * **It stacks by its own width, whatever the window's.** Where the section is too
 * narrow for two columns, the name and its line sit over the fields, so a
 * section in a narrow pane stacks as it does on a phone. `stacked` keeps them
 * stacked at every width, for a body that is a wide table.
 *
 * **Its width comes from where it sits**, since the
 * host is the container it stacks by. Give it a block's width, as a column of
 * a settings page does; inside a flex row or a grid track sized to content it
 * has no width of its own to measure.
 *
 * **A setting with a short control goes in a `helix-settings-section-row`**: its
 * name and a line of what it changes at the start, and the control, such as a
 * switch or a select, at the end, with a hairline between two rows. A field
 * with a label of its own goes in the section as it is.
 *
 * The last section draws no hairline when it is its parent's last child, so
 * end a settings column with its last section.
 *
 * **It is a section landmark named by its heading**, so a screen reader lists
 * each section by its name, and its heading is at `heading-level`, 2 unless
 * set, under the page's own title.
 *
 * @since 0.293.0
 * @status experimental
 * @category layout
 * @aliases Form section, Settings group, Preference section, Setting row
 * @use A section of a settings page or a long form, its name and its purpose beside the fields it holds.
 * @instead card - A bounded surface of its own, for content that stands apart from the page.
 * @instead accordion - Sections a reader opens one at a time.
 * @instead description-list - Values to read, each named, with no fields to change.
 * @anatomy head
 * @anatomy heading
 * @anatomy description
 * @anatomy body
 * @anatomy row?
 * @practice Give every section a one-line description of what its fields change. - The column beside the fields is read first, and a heading alone leaves the reader to guess.
 * @practice {stacked} Put a wide table in a `stacked` section. - Beside the name the table is squeezed into the field column.
 * @practice {rows} Put a `<label for>` in a row's `label` slot. - It names the control for a screen reader, and a press on the words acts on it.
 * @documentation https://fusion.dev/design/components/settings-section
 *
 * @slot - The fields, in a column, or `helix-settings-section-row`s, one a setting.
 * @slot description - Replaces `description`, for a line with a link or more than one line.
 * @slot heading - Replaces `heading`, for a name with more than words in it. Inline content only, since it already sits in a heading.
 *
 * @csspart body - The column that holds the fields.
 * @csspart description - The line under the name.
 * @csspart head - The column that holds the name and its line.
 * @csspart heading - The section's name, a heading at `heading-level`.
 * @csspart section - The section landmark, named by its heading.
 *
 * @cssproperty --settings-section-body-gap - The space between the fields, and on each side of the hairline between two rows.
 * @cssproperty --settings-section-body-max-inline-size - How wide the fields' column grows. `none` lets a list take the whole column.
 * @cssproperty --settings-section-border-color - The hairline under the section, and between its rows.
 * @cssproperty --settings-section-column-gap - The space between the name's column and the fields'.
 * @cssproperty --settings-section-head-inline-size - The width of the name's column.
 * @cssproperty --settings-section-heading-font-size - The size of the section's name.
 * @cssproperty --settings-section-padding-block - The space above and below the section.
 */
@customElement('helix-settings-section')
export class HelixSettingsSection extends HelixElement {
  static override styles: CSSResultGroup = styles

  /** The line under the name, of what the section's fields change. */
  @property()
  description = ''

  /** The section's name, which names its landmark. */
  @property()
  heading = ''

  /** The level of the section's heading, from 1 to 6. Unset is 2, under the page's own title. */
  @property({ attribute: 'heading-level', converter: numberConverter('heading-level', 2) })
  headingLevel = 2

  /** Keeps the name over the fields at every width, for a body that is a wide table. */
  @property({ reflect: true, type: Boolean })
  stacked = false

  /**
   * Whether the line under the name is drawn: where `description` has words,
   * or a line of the page's own is slotted. **Not knowing is not "none"**, so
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
    const level = Number.isFinite(this.headingLevel)
      ? Math.min(Math.max(Math.round(this.headingLevel), 1), 6)
      : 2
    return html`<section part="section" aria-labelledby="heading">
      <div part="head">
        <div part="heading" id="heading" role="heading" aria-level=${level}><slot name="heading">${this.heading}</slot></div>
        <p part="description" ?hidden=${!this.describes}><slot name="description" @slotchange=${() => this.requestUpdate()}>${this.description || nothing}</slot></p>
      </div>
      <div part="body"><slot></slot></div>
    </section>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-settings-section': HelixSettingsSection
  }
}
