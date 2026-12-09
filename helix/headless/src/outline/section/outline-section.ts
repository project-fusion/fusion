import { customElement, HelixElement, numberConverter } from '@fusion.dev/helix-core'
import { html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { placeSection, removeSection } from './placed.js'

/**
 * @summary A section of the page that an outline draws a link for.
 *
 * @description
 * Outline Section marks one section of a page. It takes `anchor` as its id,
 * so a link to `#install` reaches it. An Outline that holds no links of yours
 * draws a link for each Outline Section in its document, in the order they
 * stand, with `label` as the link's words and `level` as its depth.
 *
 * An id you set on the element yourself stays, and the outline's link goes to
 * it. Give it the same value as `anchor`.
 *
 * @since 0.275.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/outline
 *
 * @slot - The section's content.
 */
@customElement('helix-headless-outline-section')
export class HelixHeadlessOutlineSection extends HelixElement {
  /** The section's id, which a link's fragment names: `install` for `#install`. */
  @property()
  anchor = ''

  /** The words of the section's link in an outline. Empty, the link says the section's id. */
  @property()
  label = ''

  /** The level of the section's heading, from 1, which nests its link in an outline. */
  @property({ converter: numberConverter('level', 1) })
  level = 1

  override connectedCallback(): void {
    super.connectedCallback()
    placeSection(this)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    removeSection(this)
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* The id a link's fragment finds, where the page set none of its own, or
       set the one `anchor` wrote before. */
    if (
      changed.has('anchor') &&
      this.anchor !== '' &&
      (this.id === '' || this.id === changed.get('anchor'))
    ) {
      this.id = this.anchor
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('anchor') || changed.has('label') || changed.has('level')) {
      placeSection(this)
    }
  }

  protected override render(): TemplateResult {
    return html`<slot></slot>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-outline-section': HelixHeadlessOutlineSection
  }
}
