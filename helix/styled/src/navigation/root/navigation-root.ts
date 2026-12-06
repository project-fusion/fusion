import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessNavigation } from '@fusion.dev/helix-headless/navigation'
import type { CSSResultGroup } from 'lit'
import { styles } from './navigation-root.generated.css.js'
import '../../menu/index.js'

/**
 * @summary A set of destinations, with a marker on the current one.
 *
 * @description
 * One marker moves to the current destination. A moving marker is easier to
 * follow than a background that switches from one item to another, and the
 * movement shows which page you came from as well as which one is current.
 *
 * The marker depends on `marker`, as `Tabs`' mark does:
 *
 * - Unset, it is a pill on the current destination, with nothing behind the
 *   row.
 * - `underlined` makes it a bar along the bottom of the row, on a rule.
 * - `segmented` makes it a raised pill inside a sunken track.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases Nav, NavList, Tabs
 * @use Links to the sections of a site or an app, with the current page marked.
 * @instead tabs - Panels on one page that a row of tabs switches between.
 * @instead megamenu - A section of a site's navigation that opens a panel of links.
 * @instead app-header - The banner at the top of the page that holds the navigation.
 * @anatomy nav
 * @anatomy indicator
 * @practice Mark the current link with `aria-current`. - The marker reads it, so the attribute a screen reader announces also places the marker.
 * @documentation https://fusion.dev/design/components/navigation
 *
 * @cssproperty --navigation-block-size - Height of the bar in a row. Each destination fills it.
 * @cssproperty --navigation-gap - Space between destinations.
 * @cssproperty --navigation-indicator-color - Fill of the marker on the current destination: the bar under `underlined`, and the pill otherwise.
 * @cssproperty --navigation-indicator-radius - Corner radius of the marker.
 * @cssproperty --navigation-indicator-shadow - Shadow under the marker, for a marker that sits
 *   raised on the bar, as `segmented` draws it.
 * @cssproperty --navigation-indicator-thickness - Height of the bar under `underlined`, and its width down a column.
 * @cssproperty --navigation-item-color - Text color of a destination that is not the current one. Read by the page's stylesheet, which styles the links you slot.
 * @cssproperty --navigation-item-current-color - Text color of the current destination, the one marked `aria-current="page"`.
 * @cssproperty --navigation-item-current-font-weight - Weight of the current destination's text.
 * @cssproperty --navigation-item-font-size - Size of a destination's text.
 * @cssproperty --navigation-item-font-weight - Weight of a destination's text.
 * @cssproperty --navigation-item-hover-background-color - Background of a destination under the pointer.
 * @cssproperty --navigation-item-hover-color - Text color of a destination under the pointer.
 * @cssproperty --navigation-item-padding-inline - Space either side of a destination's text.
 * @cssproperty --navigation-item-radius - Corner radius of a destination, which its hover background follows.
 * @cssproperty --navigation-rule-color - Color of the rule under the row in `underlined`.
 */
@customElement('helix-navigation')
export class HelixNavigation extends HelixHeadlessNavigation {
  static override styles: CSSResultGroup = styles
  static override tier = 'helix-'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-navigation': HelixNavigation
  }
}
