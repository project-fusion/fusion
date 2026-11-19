import { customElement, MaterialDefaultController, reducedMotion } from '@fusion.dev/helix-core'
import { HelixHeadlessDialog } from '@fusion.dev/helix-headless/dialog'
import type { CSSResultGroup, PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as panelStepStyles } from '../../shared/panel/panel-steps.css.js'
import { styles } from './dialog-root.generated.css.js'

/**
 * @summary A modal window built on the native `<dialog>` element.
 *
 * @description
 * The panel uses `surface-overlay` with a shadow, because it sits over the
 * page. The scrim is drawn on `::backdrop`, the platform's element for it,
 * which sits in the top layer with the dialog.
 *
 * **The panel grows or shrinks to what it holds while open**, such as a form
 * moving to its next step, over `normal` along `emphasized`, rather than
 * jumping to its new height. A change of width, such as the window
 * narrowing, still lays out at once. Under `prefers-reduced-motion` the
 * height changes at once too.
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @aliases Modal, Sheet
 * @use A decision or a short task that blocks the page until it is done.
 * @instead drawer - Details or settings beside the page's content.
 * @instead popover - Content tied to one trigger, with the page still in use.
 * @anatomy surface
 * @anatomy header
 * @anatomy footer
 * @practice {alert} Under `alert`, put the action that dismisses first in the footer, and give it autofocus. - Focus then starts on the action that destroys nothing.
 * @documentation https://fusion.dev/design/components/dialog
 *
 * @cssproperty --dialog-backdrop - Filter applied behind a `frosted` or `glass` panel. Follows the theme's material policy.
 * @cssproperty --dialog-background-color - The panel's fill. Follows `--helix-color-surface-overlay`.
 * @cssproperty --dialog-border-color - Color of the panel's edge.
 * @cssproperty --dialog-border-width - Width of the panel's edge. Follows
 *   `--helix-border-floating`, a hairline, so the panel has an edge as well as its shadow over a dark page. Set it to `0` for the shadow alone.
 * @cssproperty --dialog-color - Color of the words in the panel. Follows `--helix-color-foreground`.
 * @cssproperty --dialog-icon-size - How big the mark above the title is.
 * @cssproperty --dialog-inline-size - Width of the panel.
 * @cssproperty --dialog-padding - Padding inside the panel.
 * @cssproperty --dialog-radius - The panel's corner radius. Follows `--helix-radii-sm`.
 * @cssproperty --dialog-rise - How far the panel rises as it opens. Follows
 *   `--helix-space-lg`.
 * @cssproperty --dialog-scrim - The tint over the page behind the dialog. Set it on the host, because a `var()` written inside `::backdrop` cannot read a token.
 * @cssproperty --dialog-shadow - Shadow under the panel. Follows `--helix-shadow-floating`. A
 *   floating surface can sit over any content, so it has a shadow by default.
 *
 * @replaces dialog
 * @layer floating
 */
@customElement('helix-dialog')
export class HelixDialog extends HelixHeadlessDialog {
  /**
   * The panel's surface: `frosted` or `glass`.
   *
   * Absent is the opaque overlay surface. `glass` is the page's translucent
   * ground over the theme's blur, and `frosted` the same pair turned up, as
   * on `Popover`, `Menu`, `Drawer` and `Tooltip`, so a page whose panels are
   * frosted has dialogs that match.
   *
   * **No `transparent`, deliberately.** A dialog over arbitrary page content
   * is only readable because it has a ground.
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

  /**
   * How wide the panel is allowed to be.
   *
   * Steps rather than a number, because a dialog's width is a fact about what is
   * in it: a confirmation is narrow, a form is not, and picking pixels per
   * dialog is how a product ends up with nine of them. `full` takes the viewport
   * less the same inset every step already stops short by, so a takeover is one
   * more rung and not a second property.
   *
   * Unset is `md`, read as `:host(:not([size]))` beside `:host([size="md"])`
   * rather than assigned here, for the reason `Drawer.placement` gives: this
   * reflects, and a default would put `size="md"` into markup no consumer wrote.
   *
   * `size` is right despite the rule that controls have no size, because that
   * rule's own test is whether two of them sitting together could legitimately
   * differ, and it is answering "a ragged row is unwritable". Two dialogs never
   * sit together. One is on screen at a time, in the top layer, and it is the
   * region rather than a control in one, which is the other half of the axis's
   * domain: the rest of it is pictures, which are not controls either. Not
   * `appearance`, which says how a thing reads rather than how wide it is.
   */
  @property({ reflect: true })
  size?: 'sm' | 'md' | 'lg' | 'full'

  /**
   * Which way the panel's contents read.
   *
   * **Text alignment, and the name says so.** `Flex` and `Grid` ask the CSS
   * box-alignment question, where things sit in a container, and they are named
   * for the properties they mirror; this one is `text-align` on a panel of
   * prose, and `Table.Column` answers the same question under the same name.
   * One word for both questions is how a consumer who learned it on a layout
   * writes it here and gets no error, a value a component does not have leaving
   * the default in place and looking deliberate.
   *
   * One property for the whole panel rather than one per region. The regions are
   * never mixed in practice: a dialog that asks a short question centers its
   * mark, its title, its sentence and its buttons together, and a dialog holding
   * a form runs all four from the start. Three properties would be three ways to
   * write the same two arrangements, and a fourth way to get one of them wrong.
   *
   * Unset is `start` and stays unset, so a reflected default cannot appear on a
   * host whose server output never had it.
   */
  @property({ attribute: 'text-align', reflect: true })
  textAlign?: 'center' | 'start'

  static override styles: CSSResultGroup = [panelStepStyles, styles]

  /** Hears the panel change size, to move it between the two. */
  private sizes: ResizeObserver | undefined

  /** The panel's size the last time it came to rest while open. */
  private settled: { block: number; inline: number } | undefined

  /** The move from one height to the next, while it runs. */
  private resizing: Animation | undefined

  /** When the panel was first measured open, which is when it began to arrive. */
  private arrived = 0

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.hasUpdated) {
      this.watchSize()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.sizes?.disconnect()
    this.sizes = undefined
    this.settled = undefined
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.watchSize()
  }

  private watchSize(): void {
    const surface = this.partNamed<HTMLDialogElement>('surface')
    if (!surface || this.sizes || typeof ResizeObserver === 'undefined') {
      return
    }
    this.sizes = new ResizeObserver((entries) => {
      const box = entries.at(-1)?.borderBoxSize?.[0]
      if (box) {
        this.resized(surface, { block: box.blockSize, inline: box.inlineSize })
      }
    })
    this.sizes.observe(surface)
  }

  /**
   * **A new height while open moves from the old one**, measured after layout
   * and before the frame is painted, so the panel never shows at its new size
   * first. A new width lays out at once, since that is the window or the page
   * changing rather than what the panel holds, and neither the panel nor its
   * body scrolls while it moves, so a growing panel shows no scroll bar on its
   * way.
   */
  private resized(surface: HTMLDialogElement, size: { block: number; inline: number }): void {
    if (!surface.open) {
      this.settled = undefined
      return
    }
    if (this.resizing) {
      return
    }
    const from = this.settled
    this.settled = size
    if (from === undefined) {
      this.arrived = performance.now()
    }
    if (
      from === undefined ||
      Math.abs(size.inline - from.inline) >= 1 ||
      Math.abs(size.block - from.block) < 1 ||
      typeof surface.animate !== 'function' ||
      reducedMotion()
    ) {
      return
    }
    const style = getComputedStyle(surface)
    const written = style.getPropertyValue('--helix-duration-normal').trim()
    const amount = Number.parseFloat(written)
    const duration = written.endsWith('ms') ? amount : amount * 1000
    /* **A height heard while the panel arrives is its content coming in**, and
       lays out at once. A dialog that starts open was measured before the page
       had put its content in, 50 pixels for a heading, a line and two buttons,
       and moved from there to the 193 they take: a layout shift of 0.07 on the
       preview, and a panel growing under the reader for no reason they gave it.
       Timed rather than read from the panel's transitions, since one that
       starts open runs none. */
    if (!(duration >= 1) || performance.now() - this.arrived < duration) {
      return
    }
    const move = surface.animate(
      [
        { blockSize: `${from.block}px`, overflowY: 'hidden' },
        { blockSize: `${size.block}px`, overflowY: 'hidden' },
      ],
      {
        duration,
        easing: style.getPropertyValue('--helix-easing-emphasized').trim() || 'ease-in-out',
      },
    )
    /* The body gives up its height first, so it holds still for the move too. */
    this.partNamed<HTMLElement>('body')?.animate(
      [{ overflowY: 'hidden' }, { overflowY: 'hidden' }],
      { duration },
    )
    this.resizing = move
    /* **Not watched while it moves.** The move sets the panel's height in the
       frame this answer runs in, and a size the observer still watches that
       changes there is one it cannot deliver until the next frame, which the
       browser reports as a ResizeObserver loop. Watched again once the move
       ends, when the observer reports the size it came to rest at. */
    this.sizes?.unobserve(surface)
    const done = (): void => {
      if (this.resizing === move) {
        this.resizing = undefined
        if (this.isConnected) {
          this.sizes?.observe(surface)
        }
      }
    }
    void move.finished.then(done, done)
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-dialog': HelixDialog
  }
}
