import {
  customElement,
  HelixElement,
  motionPaused,
  numberConverter,
  onMotionChange,
  reducedMotion,
  timeConverter,
} from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styles } from './dot-field-root.css.js'

/** The least time between two frames: 30 a second is smooth for a drift this slow, and half the work of 60. */
const FRAME = 33

/** Eases 0 to 1 in and out, clamped, so a fade has no edge of its own. */
const ease = (t: number): number => {
  const clamped = Math.min(Math.max(t, 0), 1)
  return clamped * clamped * (3 - 2 * clamped)
}

/** One dot: where it sits, how far the field reaches it, and its angle and distance from the origin. */
interface Dot {
  x: number
  y: number
  reach: number
  angle: number
  distance: number
}

/**
 * @summary A quiet field of small dots behind an empty state, with soft arms of light that turn slowly.
 *
 * @description
 * Put an empty state inside, such as an assistant's first screen, and a fine
 * grid of dots fills the top of the box behind it. The dots are in muted
 * ink, never the accent. They are full at the top and fade out in an arc
 * toward the middle, and the outer columns fade in from the sides, so the
 * field never looks cropped.
 *
 * **The motion is Fusion's turbine turning.** Three soft spiral arms of
 * brightness turn about `origin-x` and `origin-y`, by default just above the
 * middle where an empty state's mark sits, one turn every `period`. A dot
 * under an arm brightens and swells a little, by `swell`, and between the
 * arms it rests small and dim.
 *
 * **Cheap, and still when it should be.** One canvas, drawn at most 30 times
 * a second, with no layout. It stops drawing while the tab is hidden, while
 * the field is offscreen, while `Motion Toggle` pauses the page, and where
 * the reader asked for less movement. Still, the arms rest at an even dim
 * level. `motion="none"` keeps it still always.
 *
 * Decoration only: the canvas is hidden from screen readers and takes no
 * pointer, so the content inside reads and works as it would without it.
 *
 * @since 0.286.0
 * @status experimental
 * @category content
 * @aliases Dot grid, Dot background, Dotted backdrop, Particle field
 * @use The background of an empty state that waits for the first thing someone does, such as an assistant's first screen.
 * @instead empty - The empty state's words and action themselves, which this sits behind.
 * @instead border-beam - A light around the edge of something at work.
 * @practice Keep it to one field on a page. - Two moving backgrounds compete, and neither reads as calm.
 * @practice Put the empty state's mark where the arms turn, with `origin-x` and `origin-y`. - The arms read as gathering toward it.
 * @documentation https://fusion.dev/design/components/dot-field
 *
 * @slot - The content the field sits behind, such as an `Empty`.
 *
 * @csspart canvas - The field, drawn behind the content. Hidden from screen readers.
 *
 * @cssproperty --dot-field-color - The dots' color at their brightest. Defaults to the foreground at half strength.
 *
 * @cssstate moving - The arms are turning: the field is on screen, the tab is shown, and motion is on.
 */
@customElement('helix-dot-field')
export class HelixDotField extends HelixElement {
  static override styles: CSSResultGroup = styles

  /** The distance between dots, in pixels. */
  @property({ converter: numberConverter('spacing', 22) })
  spacing = 22

  /** A dot's radius at rest, in pixels. */
  @property({ converter: numberConverter('size', 1.25) })
  size = 1.25

  /** How much a dot under an arm grows, in pixels of radius. */
  @property({ converter: numberConverter('swell', 0.5) })
  swell = 0.5

  /** How far down the box the dots reach at the middle, from 0 to 1 of its height. The fade rises toward the sides in an arc. */
  @property({ converter: numberConverter('fade', 0.62) })
  fade = 0.62

  /** How long one turn of the arms takes, such as `20s` or `20000`. */
  @property({ converter: timeConverter('period', 20_000) })
  period = 20_000

  /** Whether the arms turn: `turn`, or `none` to keep the field still always. Reflected. */
  @property({ reflect: true })
  motion: 'none' | 'turn' = 'turn'

  /** Where the arms turn about, across the box, from 0 to 1. */
  @property({ attribute: 'origin-x', converter: numberConverter('origin-x', 0.5) })
  originX = 0.5

  /** Where the arms turn about, down the box, from 0 to 1. */
  @property({ attribute: 'origin-y', converter: numberConverter('origin-y', 0.46) })
  originY = 0.46

  private dots: Dot[] = []
  private context: CanvasRenderingContext2D | null = null
  private ratio = 1
  private width = 0
  private height = 0
  private frame = 0
  private drawnAt = 0
  private seen = true
  private sizeWatcher: ResizeObserver | undefined
  private viewWatcher: IntersectionObserver | undefined
  private reduced: MediaQueryList | undefined
  private stopHearing: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.stopHearing = onMotionChange(() => this.wake())
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.wake)
    }
    if (typeof matchMedia === 'function') {
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)')
      this.reduced.addEventListener('change', this.wake)
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.sizeWatcher = new ResizeObserver(() => this.layout())
      this.sizeWatcher.observe(this)
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.viewWatcher = new IntersectionObserver(([entry]) => {
        this.seen = entry?.isIntersecting ?? true
        this.wake()
      })
      this.viewWatcher.observe(this)
    }
  }

  override disconnectedCallback(): void {
    this.stopHearing?.()
    this.stopHearing = undefined
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.wake)
    }
    this.reduced?.removeEventListener('change', this.wake)
    this.reduced = undefined
    this.sizeWatcher?.disconnect()
    this.sizeWatcher = undefined
    this.viewWatcher?.disconnect()
    this.viewWatcher = undefined
    this.rest()
    super.disconnectedCallback()
  }

  protected override firstUpdated(): void {
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>('[part="canvas"]')
    this.context = canvas?.getContext?.('2d') ?? null
    this.layout()
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed)
    if (!this.context) {
      return
    }
    if (
      ['spacing', 'fade', 'originX', 'originY'].some((name) =>
        changed.has(name as keyof HelixDotField),
      )
    ) {
      this.layout()
    } else if (changed.size > 0) {
      this.wake()
    }
  }

  /** Whether the arms may turn now. */
  private get moving(): boolean {
    return (
      this.motion !== 'none' &&
      !reducedMotion() &&
      !motionPaused() &&
      this.seen &&
      (typeof document === 'undefined' || !document.hidden)
    )
  }

  /** Places the dots for the box's size: an arc of fade down the middle, and the outer columns faded in from the sides. */
  private layout(): void {
    const canvas = this.context?.canvas
    if (!canvas) {
      return
    }
    const box = this.getBoundingClientRect()
    this.ratio = Math.min(globalThis.devicePixelRatio || 1, 2)
    this.width = box.width
    this.height = box.height
    canvas.width = Math.round(box.width * this.ratio)
    canvas.height = Math.round(box.height * this.ratio)
    const gap = Math.max(this.spacing, 4)
    const columns = Math.floor(box.width / gap)
    const left = (box.width - (columns - 1) * gap) / 2
    const ox = this.originX * box.width
    const oy = this.originY * box.height
    const dots: Dot[] = []
    for (let y = gap / 2; y < box.height * this.fade; y += gap) {
      for (let column = 0; column < columns; column += 1) {
        const x = left + column * gap
        const across = (x - box.width / 2) / (box.width / 2)
        /* The fade line curves, deepest in the middle and rising toward the sides, so the field ends in an arc. */
        const line = box.height * this.fade * (1 - 0.32 * across * across)
        const reach = ease(1 - y / line) * ease(Math.min(x, box.width - x) / (gap * 3.5))
        if (reach > 0.01) {
          dots.push({
            angle: Math.atan2(y - oy, x - ox),
            distance: Math.hypot(x - ox, y - oy),
            reach,
            x,
            y,
          })
        }
      }
    }
    this.dots = dots
    this.wake()
  }

  /** Starts the turn, or draws the field still where it may not move. */
  private readonly wake = (): void => {
    this.rest()
    const moving = this.moving
    this.toggleState('moving', moving)
    if (!moving) {
      this.draw(undefined)
      return
    }
    const tick = (now: number): void => {
      if (now - this.drawnAt >= FRAME) {
        this.drawnAt = now
        this.draw(now)
      }
      if (this.moving) {
        this.frame = requestAnimationFrame(tick)
      } else {
        this.wake()
      }
    }
    this.frame = requestAnimationFrame(tick)
  }

  private rest(): void {
    if (this.frame && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frame)
    }
    this.frame = 0
  }

  /** Draws the field at `now`, or still, its arms at an even dim level. */
  private draw(now: number | undefined): void {
    const context = this.context
    if (!context) {
      return
    }
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    context.clearRect(0, 0, this.width, this.height)
    context.fillStyle = getComputedStyle(context.canvas).color
    const turn = now === undefined ? 0 : (now / Math.max(this.period, 1000)) * Math.PI * 2
    for (const dot of this.dots) {
      /* Three arms, curving as they leave the origin, like the turbine's blades. */
      const arm =
        now === undefined ? 0.35 : 0.5 + 0.5 * Math.cos(3 * (dot.angle - turn) + dot.distance / 90)
      const lit = arm * arm
      const alpha = dot.reach * (0.22 + 0.78 * lit)
      if (alpha < 0.02) {
        continue
      }
      context.globalAlpha = alpha
      context.beginPath()
      context.arc(dot.x, dot.y, this.size + this.swell * lit * dot.reach, 0, Math.PI * 2)
      context.fill()
    }
    context.globalAlpha = 1
  }

  protected override render(): TemplateResult {
    return html`<canvas part="canvas" aria-hidden="true"></canvas><slot></slot>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-dot-field': HelixDotField
  }
}
