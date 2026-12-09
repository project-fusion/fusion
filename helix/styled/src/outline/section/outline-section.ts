import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessOutlineSection } from '@fusion.dev/helix-headless/outline'
import type { CSSResultGroup } from 'lit'
import { styles } from './outline-section.css.js'

/**
 * @summary A section of the page that an outline draws a link for.
 *
 * @description
 * The section has no look of its own. It lays out what it holds as a block,
 * so it can stand where a `<section>` stood.
 *
 * @since 0.275.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/outline
 *
 * @slot - The section's content.
 */
@customElement('helix-outline-section')
export class HelixOutlineSection extends HelixHeadlessOutlineSection {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-outline-section': HelixOutlineSection
  }
}
