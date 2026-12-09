import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessMegamenuItem } from '@fusion.dev/helix-headless/megamenu'
import type { CSSResultGroup } from 'lit'
import { styles } from './megamenu-item.css.js'

/**
 * @summary One destination in a megamenu's panel, a link with a name, a line about it, and an icon.
 *
 * @description
 * Drawn as the `data-megamenu-item` recipe draws a link of your own. With a
 * `description` or an `icon`, it is a row of the icon, or a dot that marks
 * the current page, beside the name and the line under it. With its name
 * alone, it is a plain link of the panel. The shape is read in the browser,
 * so a served item is drawn as a plain link until the script runs.
 *
 * @since 0.273.0
 * @status experimental
 * @aliases Mega menu link
 * @documentation https://fusion.dev/design/components/megamenu
 */
@customElement('helix-megamenu-item')
export class HelixMegamenuItem extends HelixHeadlessMegamenuItem {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-megamenu-item': HelixMegamenuItem
  }
}
