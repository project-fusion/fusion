import { customElement, HelixElement, numberConverter } from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, isServer, nothing, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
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
 * **It stacks by its own width, not the window's.** Where the section is too
 * narrow for two columns, the name and its line sit over the fields, so a
 * section in a narrow pane stacks as it does on a phone. `stacked` keeps them
 * stacked at every width, for a body that is a wide table.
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
 * @instead card - A bounded surface of its own, for content that stands apart rather than one part of a page.
 * @instead accordion - Sections a reader opens one at a time.
 * @instead description-list - Values to read, each named, rather than fields to change.
 * @anatomy head
 * @anatomy heading
 * @anatomy description
 * @anatomy body
 * @practice Give every section a one-line description of what its fields change. - The column beside the fields is read first, and a heading alone leaves the reader to guess.
 * @practice Put a wide table in a `stacked` section. - Beside the name the table is squeezed into the field column.
 * @documentation https://fusion.dev/design/components/settings-section
 *
 * @slot - The fields, in a column.
 * @slot description - Replaces `description`, for a line with a link or more than one line.
 * @slot heading - Replaces `heading`, for a name with more than words in it.
 *
 * @csspart body - The column that holds the fields.
 * @csspart description - The line under the name.
 * @csspart head - The column that holds the name and its line.
 * @csspart heading - The section's name, a heading at `heading-level`.
 * @csspart section - The section landmark, named by its heading.
 *
 * @cssproperty --settings-section-body-gap - The space between the fields.
 * @cssproperty --settings-section-body-max-inline-size - How wide the fields' column grows. `none` lets a list take the whole column.
 * @cssproperty --settings-section-border-color - The hairline under the section.
 * @cssproperty --settings-section-column-gap - The space between the name's column and the fields'.
 * @cssproperty --settings-section-head-inline-size - The width of the name's column.
 * @cssproperty --settings-section-padding-block - The space above and below the section.
 * @cssproperty --settings-section-stack-below - The section's own width under which it stacks. Read once, as the container query's size.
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

  /** Whether a line of the page's own is in the `description` slot. */
  @state()
  private slottedDescription = false

  /* A slot filled from the start sends no `slotchange`, so the browser reads
     the children once before the first draw. A server draws the line only
     where `description` has words, and the slot is read as it upgrades. */
  protected override willUpdate(): void {
    if (!isServer && !this.hasUpdated) {
      this.slottedDescription = this.querySelector(':scope > [slot="description"]') !== null
    }
  }

  private handleDescriptionChange(event: Event): void {
    this.slottedDescription =
      (event.target as HTMLSlotElement).assignedNodes({ flatten: true }).length > 0
  }

  protected override render(): TemplateResult {
    const level = Math.min(Math.max(Math.round(this.headingLevel) || 2, 1), 6)
    return html`<section part="section" aria-labelledby="heading">
      <div part="head">
        <div part="heading" id="heading" role="heading" aria-level=${level}><slot name="heading">${this.heading}</slot></div>
        <p part="description" ?hidden=${!this.description && !this.slottedDescription}><slot name="description" @slotchange=${this.handleDescriptionChange}>${this.description || nothing}</slot></p>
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
