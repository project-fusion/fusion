import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessFilterMenu } from '@fusion.dev/helix-headless/filter-input/menu'
import type { CSSResultGroup } from 'lit'
import { styles } from './filter-menu.generated.css.js'
import '../../divider/index.js'
import '../../menu/index.js'

/**
 * @summary A menu for building a filter by picking a field and checking its values.
 *
 * @description
 * Draws nothing of its own. The trigger is yours, and the pages are `Menu`'s,
 * whose reserved tick column keeps ticked and unticked values aligned. The
 * element's stylesheet has one rule: `display: contents`.
 *
 * The headless element documents the model, including why a tick applies a
 * filter immediately and why the menu decides the operator.
 *
 * Imported from its own entry, `@fusion.dev/helix/filter-input/menu`, which registers
 * it with the `Menu` it draws its pages with. The family's entry leaves it out,
 * so a field without a picker does not carry `Menu`.
 *
 * @since 0.25.0
 * @status stable
 * @category forms
 * @aliases FacetPicker, FilterBuilder
 * @documentation https://fusion.dev/design/components/filter-input
 *
 * @event {HelixBeforeFacetEvent} helix-before-facet - Fired when a field's values are about to change, with the field's whole set. Cancelable: call `preventDefault()` to keep the previous values.
 * @event {HelixFacetEvent} helix-facet - Fired after a field's values change, with the field's whole set now in force. Draw the chip from it.
 */
@customElement('helix-filter-menu')
export class HelixFilterMenu extends HelixHeadlessFilterMenu {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-filter-menu': HelixFilterMenu
  }
}
