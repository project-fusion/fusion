import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessSkipLink } from '@fusion.dev/helix-headless/skip-link'
import type { CSSResultGroup } from 'lit'
import { styles } from './skip-link-root.generated.css.js'

/**
 * @summary A link at the start of a page that moves keyboard focus past the
 * header to the main content.
 *
 * @description
 * Hidden until it receives keyboard focus, then shown in the corner of the
 * viewport. Its own stylesheet hides it with the visually hidden recipe the
 * base layer uses, so it stays in the tab order and the accessibility tree,
 * and is hidden with or without the base layer.
 *
 * It is fixed to the viewport, because the page may already be scrolled when
 * focus arrives, from a restored position or an anchor in the address.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases Skip navigation, Skip to content
 * @use A page with a header or a navigation before its main content.
 * @practice {custom-target} Put it first inside the body, and give the content region the id its `href` names. - A press moves focus past the header to that region.
 * @documentation https://fusion.dev/design/components/skip-link
 *
 * @cssproperty --skip-link-background-color - The background of the link while it is shown.
 * @cssproperty --skip-link-border-color - The border color of the link while it is shown.
 * @cssproperty --skip-link-border-width - The border width of the link while it is shown. Follows
 *   `--helix-border-floating`, a hairline. Set it to `0` for the shadow alone.
 * @cssproperty --skip-link-color - The text color of the link while it is shown.
 * @cssproperty --skip-link-font-size - The size of the link's text.
 * @cssproperty --skip-link-inset-block - How far the shown link sits from the top of the viewport.
 * @cssproperty --skip-link-inset-inline - How far the shown link sits from the start edge of the
 *   viewport.
 * @cssproperty --skip-link-padding-block - The space above and below the link's text.
 * @cssproperty --skip-link-padding-inline - The space either side of the link's text.
 * @cssproperty --skip-link-radius - The corner radius of the link.
 * @cssproperty --skip-link-shadow - The shadow under the link while it is shown. Follows
 *   `--helix-shadow-floating`, because the link sits over the corner of the page.
 */
@customElement('helix-skip-link')
export class HelixSkipLink extends HelixHeadlessSkipLink {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-skip-link': HelixSkipLink
  }
}
