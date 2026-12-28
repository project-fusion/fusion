import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessDrawer } from '@fusion.dev/helix-headless/drawer'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as panelStepStyles } from '../../shared/panel/panel-steps.css.js'
import { styles } from './drawer-root.css.js'

/**
 * @summary A panel that slides in from an edge.
 *
 * @description
 * The panel slides and the scrim fades, animating only `transform` and
 * `opacity`. At rest the surface is flat, and the motion shows that the drawer
 * opened or closed.
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @aliases Sheet, Sidebar, Panel, Off-canvas
 * @use Details, filters, or navigation that slide in from an edge, with the page still in view.
 * @instead dialog - A decision you answer before going on.
 * @instead drilldown - Pages you step into and back out of.
 * @anatomy panel
 * @anatomy header
 * @anatomy dismiss?
 * @anatomy content
 * @practice {preview} Open the drawer from a button with `commandfor="<id>"` naming the drawer and `command="--show"`. - The platform's invoker attributes open it with no script.
 * @practice {unsaved} Cancel the before-close event while the drawer holds work not yet saved. - A drag, Escape, and a press on the scrim then leave it open. Your own close button is held too, so give a way to save or discard.
 * @documentation https://fusion.dev/design/components/drawer
 *
 * @slot - The drawer's content.
 * @slot dismiss-icon - Replaces the glyph inside the close control.
 * @slot footer - Content pinned below the scrolling area, such as the drawer's actions. Write the action that dismisses first and the primary one last.
 * @slot header - Content pinned above the scrolling area.
 *
 * @csspart content - The scrolling content region.
 * @csspart dismiss - The close control, drawn when the drawer is `dismissible`, in the corner by the title.
 * @csspart dismiss-mark - The glyph on the close control, where none is slotted.
 * @csspart footer - The footer region.
 * @csspart header - The header region.
 * @csspart panel - The sliding panel.
 *
 * @cssproperty --drawer-backdrop - Filter applied behind a `frosted` or `glass` drawer.
 *   Follows the theme's material policy. Set it to change the strength on one drawer.
 * @cssproperty --drawer-background-color - Surface behind the panel.
 * @cssproperty --drawer-border-color - Color of the panel's edge.
 * @cssproperty --drawer-border-width - Width of the panel's edge. Follows
 *   `--helix-border-floating`, a hairline, so the panel has an edge as well as its shadow over a dark page. Set it to `0` for the shadow alone.
 * @cssproperty --drawer-content-max-inline-size - How wide the content of a `top` or `bottom` drawer grows, centered in the panel. 60rem by default, and `100%` fills the panel.
 * @cssproperty --drawer-padding - Padding inside the panel.
 * @cssproperty --drawer-padding-block-start - Padding above the header. It is one step larger than
 *   the other three sides, so the first line clears the window's edge. Falls back to
 *   `--drawer-padding`, so setting that alone sets all four sides.
 * @cssproperty --drawer-radius - Corner radius on the edges that face the page.
 * @cssproperty --drawer-release-duration - The longest a released panel takes to go off its edge, or to go back to rest. Defaults to `--helix-duration-slow`. `0ms` lands it at once.
 * @cssproperty --drawer-release-easing - The curve a released panel goes back to rest along. Defaults to `--helix-easing-spring`.
 * @cssproperty --drawer-scrim - The tint over the page behind the drawer. Set it on the host, because a `var()` written inside `::backdrop` cannot read a token.
 * @cssproperty --drawer-shadow - Shadow under the panel. Follows `--helix-shadow-floating`. A
 *   floating surface can sit over any content, so it has a shadow by default.
 * @cssproperty --drawer-size - Width or height of the panel.
 *
 * @layer floating
 */
@customElement('helix-drawer')
export class HelixDrawer extends HelixHeadlessDrawer {
  /**
   * Makes the panel translucent, as `frosted` or `glass`. When it is not set,
   * the panel is opaque.
   *
   * **The same pair `Card` and `App Header` draw**, and one attribute for the
   * same reason: a backdrop filter behind an opaque ground filters nothing and a
   * translucent ground with no filter is a tint, so a consumer says what it
   * wants rather than assembling it out of two hooks.
   *
   * Absent is opaque, per the rule that a reflected property takes no default,
   * so the stylesheet only describes the departure.
   *
   * **No `transparent`, deliberately.** A panel floating over arbitrary page
   * content is only readable because it has a ground; dropping it makes an
   * unreadable drawer rather than a lighter one. `frosted` and `glass` are the
   * two honest points here.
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

  static override styles: CSSResultGroup = [panelStepStyles, styles]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-drawer': HelixDrawer
  }
}
