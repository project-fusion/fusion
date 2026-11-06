import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessMegamenu } from '@fusion.dev/helix-headless/megamenu'
import type { CSSResultGroup } from 'lit'
import { styles } from './megamenu-root.generated.css.js'

/**
 * @summary A section of a navigation with a trigger that opens a panel of links.
 *
 * @description
 * Styles the trigger and lays out the panel it opens as a grid of columns. What
 * opens and closes the panel comes from the base class.
 *
 * **The panel holds `MegamenuGroup`s of `MegamenuItem`s**, which draw as the
 * recipes below draw your own markup, and which a page that shares its code
 * with a phone app writes. On a phone the panel is the band whatever the
 * width.
 *
 * **Your own markup is laid out by `helix.css`**, through attributes you
 * write on it: `data-megamenu-group` on each column,
 * `data-megamenu-heading` on a column's heading, and `data-megamenu-item` on a
 * link that carries a title in `<strong>` and a line of description in `<span>`
 * or `<p>`, with an icon before them. A plain `<a>` in a group is drawn as a
 * navigation item. Without the attributes the panel holds your markup as you
 * styled it.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases Mega menu, Flyout, Nav panel
 * @use A section of a site's main navigation that opens a panel of links.
 * @instead popover - Content other than navigation.
 * @instead navigation - Links that fit in one row.
 * @anatomy trigger
 * @anatomy surface
 * @practice Write the panel's links and headings yourself, in its default slot. - A router renders its own anchors and cannot render them inside the megamenu's shadow root.
 * @practice {preview} Mark the panel's columns, headings, and links with their data-megamenu attributes. - `helix.css` lays out the panel through them, and without them the panel holds your markup as you styled it.
 * @documentation https://fusion.dev/design/components/megamenu
 *
 * @cssproperty --megamenu-backdrop - The filter behind the panel. Inside an App Header it is the
 *   bar's own filter, so a glass bar's panel is glass too, and elsewhere `none`. This family has no
 *   `material` property, so this and `--megamenu-background-color` set the panel's material.
 * @cssproperty --megamenu-background-color - The panel's fill. Inside an App Header it is the bar's
 *   fill, the page's ground under an opaque bar and the bar's glass under a glass one, and
 *   elsewhere the page's ground.
 * @cssproperty --megamenu-border-color - The color of the panel's edge. Follows
 *   `--helix-color-border-floating`, as every floating panel's edge does.
 * @cssproperty --megamenu-border-width - The width of the panel's edge. Follows
 *   `--helix-border-floating`, a hairline. Set it to `0` for the shadow alone.
 * @cssproperty --megamenu-column-size - The minimum width of a column before the grid wraps.
 * @cssproperty --megamenu-duration - How long the panel takes to open and close.
 * @cssproperty --megamenu-full-size - The maximum width of the band's contents, which are centered in it.
 * @cssproperty --megamenu-gap - The space between the panel's columns.
 * @cssproperty --megamenu-padding - The space inside the card's edge.
 * @cssproperty --megamenu-shadow - The shadow under the panel. Follows `--helix-shadow-floating`,
 *   so the panel has a shadow by default, because it sits over content you cannot predict.
 * @cssproperty --megamenu-size - The maximum width of the panel.
 * @cssproperty --megamenu-trigger-color - The trigger's text color at rest.
 * @cssproperty --megamenu-trigger-font-size - The size of the trigger's text.
 * @cssproperty --megamenu-trigger-font-weight - The weight of the trigger's text.
 * @cssproperty --megamenu-trigger-hover-color - The trigger's text color under the pointer.
 * @cssproperty --megamenu-trigger-open-background-color - The trigger's fill while its panel is open.
 * @cssproperty --megamenu-trigger-open-color - The trigger's text color while its panel is open.
 * @cssproperty --megamenu-trigger-padding-inline - The space either side of the trigger's text.
 * @cssproperty --megamenu-trigger-radius - The trigger's corners.
 */
@customElement('helix-megamenu')
export class HelixMegamenu extends HelixHeadlessMegamenu {
  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-megamenu': HelixMegamenu
  }
}
