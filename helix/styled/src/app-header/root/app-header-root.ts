import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessAppHeader } from '@fusion.dev/helix-headless/app-header'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as densityStyles } from '../../shared/density/density-sm.css.js'
import { styles } from './app-header-root.generated.css.js'

/**
 * @summary Page-level banner holding brand, navigation, and actions.
 *
 * @description
 * The header is flat, opaque, and in the document flow. Three behaviors are
 * opt-in:
 *
 * - `sticky` keeps the header in view while the page scrolls. Whether it should
 *   follow the page is a decision about the page.
 * - `material` adds a backdrop filter. The filter makes the header a containing
 *   block for `position: fixed` descendants, so an overlay rendered inside a
 *   material header is positioned against the header.
 * - `overlay` stands the header over the top of the page, so the section under
 *   it starts behind it, as a hero under a glass bar does.
 *
 * A separating rule appears once the page has scrolled, so the header sits flat
 * against a hero and lifts off the content afterwards. The header has no
 * shadow.
 *
 * The header pads its top by the window's top safe area,
 * `env(safe-area-inset-top)`, so it stands clear of a notch on a page with
 * `viewport-fit=cover`, as it does on a phone. On any other page that inset
 * is 0.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases Masthead, Navbar, TopBar
 * @use The banner at the top of every page, with the brand, the main navigation, and actions.
 * @instead navigation - A set of destinations on its own, such as in a sidebar or a footer.
 * @instead megamenu - A section of the navigation that opens a panel of links.
 * @instead announcement - A message for the whole site, shown above the header.
 * @anatomy start
 * @anatomy content
 * @anatomy end
 * @practice Set `fold-below` to fold the middle region on a narrow screen. - Below that many pixels of the bar's own width, the middle region is hidden behind a toggle.
 * @practice Set `scroller` in an app shell whose content scrolls inside a container. - The bar reads the window's scroll unless `scroller` names the element that scrolls.
 * @documentation https://fusion.dev/design/components/app-header
 *
 * @slot - The middle region, usually a `Navigation`.
 * @slot end - Trailing content, usually a call to action.
 * @slot start - Leading content, usually a wordmark.
 *
 * @cssproperty --app-header-backdrop - The filter behind the banner. Set it to `none` when you pair the header with a panel.
 * @cssproperty --app-header-background-color - Fill behind the banner.
 * @cssproperty --app-header-block-size - Height of the banner.
 * @cssproperty --app-header-border-color - The line under the bar. None by default.
 * @cssproperty --app-header-max-inline-size - Width the content is centered in. None by default, so the row runs as wide as the banner; set it to your page's measure.
 * @cssproperty --app-header-padding - Inline padding of the banner.
 *
 * @layer floating
 */
@customElement('helix-app-header')
export class HelixAppHeader extends HelixHeadlessAppHeader {
  /**
   * What the banner is made of, which sets how much of the page behind it
   * shows through.
   *
   * One axis, and absent is opaque, per the rule that a reflected property
   * takes no default.
   *
   * - Absent is opaque. The page stops at the bar, which is what an application
   *   wants: the bar is chrome and chrome does not need to be interesting.
   * - `glass` is translucent and blurred, so content passing underneath stays
   *   visible and goes soft. The page reads as one surface with a bar floating
   *   over it.
   * - `frosted` is the same pair turned up: less shows through and the blur is
   *   heavier.
   * - `transparent` has no fill at all until something has scrolled under it,
   *   and then it takes the glass. For a banner over a hero, where the art
   *   should reach the top of the window and the bar should only become a
   *   surface once it has to be legible over moving content.
   *
   * A Megamenu in the bar takes the same material for its panel, so the panel
   * continues the bar. Under `transparent` the panel takes the glass at once,
   * since a panel with no fill would set its links on the page.
   *
   * **This belongs to `material` and not to a shape or an appearance.** The
   * library's test is the one `Card` states: `separation` is where a surface
   * ends, `tone` is what it means, `material` is what it is made of, and a
   * property belongs to `material` when it can be true at the same time as the
   * other two. Every value here varies exactly one quantity, translucency. The
   * proof is inside the component: scrolled, `transparent` emits the same two
   * declarations `glass` does, so two of the points are the same material
   * arriving at different times.
   *
   * **One axis rather than two, and that is the whole reason it stays an
   * enum.** The values are mutually exclusive: a bar cannot be opaque and
   * see-through. Splitting the glass out onto a second property would make
   * `material="glass"` and a transparent flag sayable together, which is a
   * state with nothing to mean, where an enum makes it unsayable.
   *
   * **`material` makes the header a containing block for `position: fixed`
   * descendants**, which is worth knowing and is narrower than it sounds. Every
   * overlay in this library goes into the top layer through the popover API or
   * `<dialog>`, and the top layer is not laid out against its DOM ancestors:
   * measured, a popover inside a blurred bar opens at the window origin while a
   * plain `position: fixed` child of the same bar opens at the bar's. So a
   * menu, a tooltip or a select in a material header is unaffected, and what is
   * caught is a consumer's own hand-positioned element.
   *
   * `clear` is for controls over a photo or a video: the most see-through
   * ground, over a dim that keeps a light icon at 3:1 over a white picture,
   * with light ink. A surface that holds text takes `glass`.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass' | 'transparent'

  /**
   * Whether the bar stands over the top of the page.
   *
   * The bar takes no room in the flow, so the section under it starts behind
   * it, as a hero under a `glass` or `transparent` bar does, and pads its own
   * top by the bar's height. Opt in: absent, the bar is in the flow.
   *
   * It pairs with `material`, which is what lets the section show through. It
   * takes back the top safe area the bar stands clear of too, as a phone does.
   */
  @property({ reflect: true, type: Boolean })
  overlay = false

  /**
   * Whether the banner sticks to the top of the viewport.
   *
   * Opt in, because following the reader is a decision about the page rather
   * than about the bar, and because a reflected `true` writes an attribute the
   * server's markup does not have. Every default here is the absent attribute.
   *
   * It sits at `--helix-layer-sticky`. A `Splitter` pane lowers that token, so a
   * sticky header in a pane stays under the divider.
   *
   * It pairs with `material`: a bar that does not stick is only ever over the
   * top of the page, so `glass` and `transparent` have nothing to be
   * translucent against and the `scrolled` state never lands.
   */
  @property({ reflect: true, type: Boolean })
  sticky = false

  static override styles: CSSResultGroup = [densityStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-app-header': HelixAppHeader
  }
}
