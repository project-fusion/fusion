import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessMenu } from '@fusion.dev/helix-headless/menu'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as collectionStateStyles } from '../../shared/collection/state.css.js'
import { styles as floatingEntranceStyles } from '../../shared/floating/entrance.css.js'
import { styles as floatingPanelStyles } from '../../shared/floating/panel.css.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './menu-root.css.js'

/**
 * @summary A menu of commands that opens from a trigger.
 *
 * @description
 * The surface is in the top layer, so it needs no `z-index` and its container
 * cannot clip it.
 *
 * A submenu replaces the current page, so the menu stays one panel and works
 * the same on a phone as on a desktop.
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @aliases Dropdown, Action menu
 * @use Commands that act at once, such as Rename, Duplicate, and Delete.
 * @instead select - A value a form submits.
 * @instead command - Commands you find by typing, from anywhere on the page.
 * @anatomy trigger
 * @anatomy surface
 * @anatomy item
 * @practice Put each row directly in the menu, in a `Menu.Section`, or in another row's `submenu` slot. - The menu reads rows in those places only.
 * @practice {sections} Group rows under a heading with `Menu.Section`, and divide runs of rows with Divider. - A section is a group named by its heading, and a divider is a separator a screen reader announces.
 * @practice {sheet} Import `@fusion.dev/helix/menu/filter` beside Menu to set `filterable`, and `@fusion.dev/helix/menu/sheet` to set `presentation`. - Each is a separate import, so a menu that never filters or never opens as a sheet carries none of that code.
 * @documentation https://fusion.dev/design/components/menu
 *
 * @cssproperty --menu-backdrop - Filter applied behind a `frosted` or `glass` panel.
 *   Follows the theme's material policy.
 * @cssproperty --menu-background-color - Fill of the surface.
 * @cssproperty --menu-bleed - How far a item's fill reaches past its words unless `bleed` is `none`. Defaults to `--helix-space-row-bleed`, which follows the density.
 * @cssproperty --menu-border-color - Color of the panel's edge.
 * @cssproperty --menu-border-width - Width of the panel's edge. Defaults to `--helix-border-floating`, a hairline, so the panel has an edge as well as its shadow over a dark page. Set it to `0` for the shadow alone.
 * @cssproperty --menu-max-block-size - The tallest the menu grows before it scrolls. As a sheet, it defaults to the window's height less a step at the top.
 * @cssproperty --menu-min-inline-size - The narrowest the menu gets.
 * @cssproperty --menu-scrim-color - With the sheet imported, the color of the scrim behind an open sheet. Defaults to `--helix-color-overlay`, as Drawer's scrim does.
 * @cssproperty --menu-shadow - Shadow under the panel. Defaults to `--helix-shadow-floating`, so the panel keeps a shadow over any content below it.
 *
 * @layer floating
 */
@customElement('helix-menu')
export class HelixMenu extends HelixHeadlessMenu {
  /**
   * Whether a highlighted row is drawn as a fill inset from the panel's edge.
   *
   * By default the words stay on the column the section headings are set on,
   * and the fill reaches `--menu-bleed` past them on each side, rounded, rather than
   * running across the panel edge to edge. `none` draws the band edge to edge,
   * as before.
   */
  @property({ reflect: true })
  bleed?: 'none'

  /**
   * The panel's surface: `frosted` or `glass`.
   *
   * Absent is the opaque overlay surface. `glass` is the page's translucent
   * ground over a blur, for a page whose surfaces are glass, so a panel opened
   * over a glass window is not the one opaque slab on it. `frosted` is the same
   * pair turned up, a ground that admits less and a heavier blur.
   *
   * The strength is the theme's: `--helix-material-panel` for `glass`,
   * `--helix-material-translucent-strong` for `frosted`, and
   * `--helix-material-backdrop` are what the policy moves. `Drawer` and `Tooltip` carry the same attribute.
   *
   * **No `transparent`, deliberately.** A panel floating over arbitrary page
   * content is only readable because it has a ground.
   *
   * `clear` is for controls over a photo or a video: the most see-through
   * ground, over a dim that keeps a light icon at 3:1 over a white picture,
   * with light ink. It holds text, so given `clear` it draws `glass`,
   * and a development build says so.
   *
   * Unset, it takes the theme's `--helix-material-default`, when the
   * surface connects and each time it opens, so a theme names its floating
   * surfaces' material once.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'

  constructor() {
    super()
    /* The theme's `--helix-material-default` where no `material` is set: see `MaterialDefaultController`. */
    new MaterialDefaultController(this)
  }

  static override styles: CSSResultGroup = [
    liveStyles,
    collectionStateStyles,
    floatingPanelStyles,
    floatingEntranceStyles,
    styles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-menu': HelixMenu
  }
}
