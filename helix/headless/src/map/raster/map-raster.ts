import {
  customElement,
  HelixElement,
  motionPaused,
  numberConverter,
  onMotionChange,
  reducedMotion,
  timeConverter,
  words,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import { HelixMapPartChangeEvent } from '../events/index.js'

/** Reads a list of tile URLs separated by spaces, and writes it back the same way. */
const framesConverter = {
  fromAttribute: (value: string | null): string[] | undefined =>
    value === null ? undefined : value.split(/\s+/).filter((one) => one !== ''),
  toAttribute: (value: string[] | undefined): string | null => value?.join(' ') ?? null,
}

/**
 * @summary Map tiles laid over a map, such as weather radar.
 *
 * @description
 * `connectMap` draws the tiles over the map's land and roads, and under its
 * routes, areas, and place names. Set `ground` to draw them under the roads
 * as well, for imagery of the ground, such as satellite or aerial photographs.
 * Set `max-zoom` to the deepest zoom the provider has tiles for, and the map
 * enlarges those tiles past it. Set `min-zoom` to the shallowest, and the map
 * draws none of the layer farther out than that. Set `src` to one tile URL with `{z}`, `{x}`,
 * and `{y}` in it, or set `frames` to several, such as the last hour of radar.
 * While `playing` is set, the layer shows the frames in order, `interval`
 * milliseconds each, and starts again from the first.
 *
 * The frames do not play while the user has asked for reduced motion, or
 * while the page has paused its motion, through `pauseMotion` or `Motion
 * Toggle`, and the layer holds the frame it shows. Content that moves for more
 * than five seconds needs a way to pause it, which `Motion Toggle` gives the
 * whole page, or give `playing` a control of its own.
 *
 * Put the tile provider's credit in `attribution`. The frame shows it beside
 * the map's own credit.
 *
 * @since 0.105.0
 * @status stable
 * @category media
 * @aliases Weather radar, Tile overlay, Raster layer
 * @documentation https://fusion.dev/design/components/map
 *
 * @event {HelixMapPartChangeEvent} helix-map-part-change - The tiles, the frame shown, the opacity, or where the tiles are drawn changed. Used by `connectMap`; pages do not need to listen for it.
 */
@customElement('helix-headless-map-raster')
export class HelixHeadlessMapRaster extends HelixElement {
  /**
   * The key this part's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-map-raster': { fallbackLabel: 'Überlagerung' } })`.
   */
  static words = 'helix-map-raster'

  /** The tile provider's credit, shown in the frame's footer. Links in it stay links. */
  @property()
  attribution?: string

  /** More about the layer. Read after the label in the frame's list. */
  @property()
  description?: string

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Overlay'

  /** Which of `frames` shows, counting from `0`. Starts at the last frame. */
  @property({ converter: numberConverter('frame', undefined) })
  frame?: number

  /** Tile URLs to show in order, one per frame, as a list separated by spaces. */
  @property({ converter: framesConverter })
  frames?: string[]

  /**
   * Draws the tiles as the ground, under the map's roads and place names, for
   * imagery such as satellite photographs.
   */
  @property({ type: Boolean })
  ground = false

  /**
   * A name this layer shares with other layers, such as a route and its
   * dotted legs. The layers menu shows layers in the same group as one entry,
   * named by the first of them, and its checkbox shows or hides them all.
   */
  @property()
  group?: string

  /** Marks this as a layer for the frame and the connector, whatever its tag. */
  readonly isMapLayer = true

  /** @internal Which kind of layer, which is how the connector draws it. */
  readonly layerKind = 'raster' as const

  /**
   * How long each frame shows while `playing`, in milliseconds. The attribute
   * also takes a CSS time, such as `0.6s`.
   */
  @property({ converter: timeConverter('interval', 600) })
  interval = 600

  /**
   * The layer's name in the frame's list and its tile in the layers menu.
   * Defaults to "Overlay", so neither is ever a control with no name.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * The deepest zoom the provider has tiles for. The map enlarges those tiles
   * at deeper zooms, where it would otherwise ask for tiles that do not exist.
   */
  @property({ attribute: 'max-zoom', converter: numberConverter('max-zoom', undefined) })
  maxZoom?: number

  /**
   * The shallowest zoom the provider has tiles for. Farther out, the map draws
   * none of the layer, where it would otherwise ask for tiles that do not exist
   * and keep the closer ones it had already drawn.
   */
  @property({ attribute: 'min-zoom', converter: numberConverter('min-zoom', undefined) })
  minZoom?: number

  /** How opaque the tiles are, from `0` to `1`. */
  @property({ converter: numberConverter('opacity', 0.7) })
  opacity = 0.7

  /** Whether the frames play in order. Has no effect with one frame, or under reduced motion. */
  @property({ type: Boolean })
  playing = false

  /** One tile URL with `{z}`, `{x}`, and `{y}` in it, for a layer of one frame. */
  @property()
  src?: string

  /** The timer that moves to the next frame while playing. */
  private timer: ReturnType<typeof setInterval> | undefined

  /* **Moved in the page, it plays on.** A move is a disconnect and a connect,
     and only an update restarted the timer, which a move does not cause, so
     radar moved into a new panel stood still on whichever frame it had. */
  override connectedCallback(): void {
    super.connectedCallback()
    this.unpaused ??= onMotionChange(() => this.schedule())
    if (this.hasUpdated) {
      this.schedule()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.unpaused?.()
    this.unpaused = undefined
    this.stopTimer()
  }

  /** What stops hearing the page's pause, which stops the frames and starts them again. */
  private unpaused: (() => void) | undefined

  private stopTimer(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  /** Starts or stops the timer when the frames, the interval, or `playing` change. */
  private schedule(): void {
    this.stopTimer()
    const count = this.frames?.length ?? 0
    if (!this.playing || count < 2 || reducedMotion() || motionPaused()) {
      return
    }
    this.timer = setInterval(
      () => {
        const at = this.frame ?? count - 1
        this.frame = (at + 1) % count
      },
      Math.max(100, this.interval),
    )
  }

  /** Tells the frame and the connector the layer changed, and keeps the timer in step. */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('playing') || changed.has('frames') || changed.has('interval')) {
      this.schedule()
    }
    this.dispatchEvent(new HelixMapPartChangeEvent({ kind: 'layer' }))
  }

  protected override render(): typeof nothing {
    return nothing
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-map-raster': HelixHeadlessMapRaster
  }
}
