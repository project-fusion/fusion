import { customElement, MaterialDefaultController } from '@fusion.dev/helix-core'
import { HelixHeadlessTooltip } from '@fusion.dev/helix-headless/tooltip'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './tooltip-root.css.js'

/**
 * @summary A short text that appears next to an element on hover and focus.
 *
 * @description
 * The bubble is in the top layer, so it needs no `z-index` and no container
 * clips it.
 *
 * The arrow is positioned in the same pass as the bubble, so it still points at
 * the trigger after the bubble shifts to stay in view.
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @groups charts
 * @aliases Hint, Popup label
 * @use A short text that names an icon-only control or adds a detail to it.
 * @instead popover - Anything you click, type in, or select, and an explanation with a link in it.
 * @anatomy surface
 * @anatomy arrow?
 * @practice {described} Place the tooltip beside its trigger, name the trigger in `for`, and name the tooltip in the trigger's aria-describedby. - The trigger is then described in the server's HTML and at rest, in every browser, before anyone points at it or focuses it.
 * @practice Write what people need before they act on the page itself, and an extra detail in `content`. - By default the bubble shows only on hover and on focus, and hides at the press.
 * @practice {click} Set `show-on="click"` where the trigger does nothing but explain, such as an info mark. - A touch screen has no hover, so without it a tap shows nothing.
 * @documentation https://fusion.dev/design/components/tooltip
 *
 * @cssproperty --tooltip-arrow-size - The size of the arrow on the bubble's edge.
 * @cssproperty --tooltip-backdrop - The blur behind a `frosted` or `glass` bubble.
 * @cssproperty --tooltip-background-color - The fill of the bubble.
 * @cssproperty --tooltip-border-color - The edge of a `frosted` or `glass` bubble, the only kind that draws one.
 * @cssproperty --tooltip-color - The color of the bubble's words.
 * @cssproperty --tooltip-font-size - The size of the bubble's words.
 * @cssproperty --tooltip-gap - The space between two things slotted into the bubble, such as a glyph and its words.
 * @cssproperty --tooltip-max-inline-size - The widest the bubble grows before its text wraps.
 * @cssproperty --tooltip-move-duration - How long an open bubble takes to follow its anchor to a new place, along `--helix-easing-decelerate`. Defaults to `0s`, which moves it at once. A chart's reading bubble sets it while it glides from reading to reading. Under reduced motion the bubble moves at once.
 * @cssproperty --tooltip-padding - The space between the bubble's edge and its words.
 * @cssproperty --tooltip-radius - The bubble's corner radius.
 *
 * @layer floating
 */
@customElement('helix-tooltip')
export class HelixTooltip extends HelixHeadlessTooltip {
  /**
   * The bubble's surface: `frosted` or `glass`.
   *
   * Absent is the inverse bubble, a dark surface over a light page, which is
   * what a hint over content the theme cannot know has always been here. `glass`
   * makes it the page's own translucent ground instead, for a page whose surfaces
   * are glass, so a hint over a glass header is not the one opaque slab on it.
   *
   * **It flips the ink and adds an edge, which no other family carrying this axis
   * has to do.** A card is already the page's surface, so glass swaps one ground
   * for another; this one starts inverse, and `--helix-material-panel` is the
   * page's ground, so taking it without the foreground would put light ink on
   * a light bubble. The border arrives with the material rather than being there
   * all along, because a glass bubble has to be told from what is behind it while
   * an inverse one is told from the page by being its opposite.
   *
   * The strength is the theme's: `--helix-material-panel` for `glass`,
   * `--helix-material-translucent-strong` for `frosted`, and
   * `--helix-material-backdrop` are what the policy moves.
   *
   * **`emphasis` is not here and that is not an omission.** It says how much ink
   * a *mark* claims, and this is a surface: what varies about a surface is where
   * it ends, which is `separation`, and a bubble in the top layer with a point on
   * it has one answer to that. A quiet tooltip is a tooltip that is not shown.
   *
   * **No `transparent`, deliberately.** A bubble floating over arbitrary page
   * content is only readable because it has a ground; dropping it makes an
   * unreadable tooltip rather than a lighter one. `frosted` and `glass` are the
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

  static override styles: CSSResultGroup = styles
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-tooltip': HelixTooltip
  }
}
