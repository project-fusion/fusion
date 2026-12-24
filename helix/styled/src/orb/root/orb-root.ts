import {
  type ColorBytesAlpha,
  customElement,
  HelixElement,
  hostAria,
  internalsOf,
  PaintGateController,
  readColorAlpha,
  slotFilled,
  words,
  wordsConverter,
} from '@fusion.dev/helix-core'
import type { CSSResultGroup, PropertyValues, TemplateResult } from 'lit'
import { html, nothing } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import {
  blendStaged,
  evenSphere,
  fibonacci,
  meshFor,
  ORB_STATES,
  type OrbParams,
  type OrbState,
  orbPoint,
  paramsFor,
  project,
  smoother,
  stateDistance,
  TRAIL,
} from '../shapes.js'
import { styles } from './orb-root.css.js'

/** The shortest change of state, in ms, and what the longest adds to it. */
const MORPH_NEAR = 380
const MORPH_REACH = 580

/** Whether two read colors are the same, channel for channel. */
const sameColor = (a: ColorBytesAlpha, b: ColorBytesAlpha): boolean =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]

/**
 * A color `t` of the way from `a` to `b`, each weighted by its alpha, as a dot
 * is mixed toward the ground, so a clear end fades the other out and does not
 * pass through black.
 */
const mixColor = (a: ColorBytesAlpha, b: ColorBytesAlpha, t: number): ColorBytesAlpha => {
  const alpha = a[3] + (b[3] - a[3]) * t
  if (alpha <= 0) {
    return [b[0], b[1], b[2], 0]
  }
  const channel = (at: 0 | 1 | 2): number =>
    (a[at] * a[3] + (b[at] * b[3] - a[at] * a[3]) * t) / alpha
  return [channel(0), channel(1), channel(2), alpha]
}

/** The first duration a computed `transition-duration` lists, in milliseconds. */
const millisecondsOf = (duration: string): number => {
  const first = duration.split(',')[0]?.trim() ?? ''
  const value = Number.parseFloat(first)
  if (!Number.isFinite(value)) {
    return 0
  }
  return first.endsWith('ms') ? value : value * 1000
}

/** How far above the equator the traveling light sits. */
const LIGHT_Y = 0.36

/** The frame the still orb is drawn at: far enough in to have a shape. */
const STILL_PHASE = 1.4

/** A dot, ready to sort and draw. */
interface Dot {
  alpha: number
  radius: number
  shade: number
  x: number
  y: number
  z: number
}

/** What an unreadable color answers with, mid gray in both modes. */
const GRAY: ColorBytesAlpha = [128, 128, 128, 1]

/**
 * @summary An animated shape that shows what an agent is doing.
 *
 * @description
 * A cloud of dots drawn to a canvas, with one shape per state:
 *
 * - `connecting` and `thinking`: the same leaning sash, differing in how
 *   agitated it is.
 * - `waiting` and `done`: the same settled ball at different tempos.
 * - `fetching`: a globe with a light moving around it.
 * - `listening`: a closed sphere with a ripple crossing it.
 * - `working`: a ring.
 *
 * Every state is the same banded grid with different parameters. Changing state
 * interpolates the parameters, so every frame in between is a complete shape. A
 * small change gets less time than a large one, such as a sash becoming a ring.
 * The outline changes first, so the light starts orbiting only after the shape
 * is round.
 *
 * The cloud does not rotate, and all movement happens inside it. The exception
 * is the light, which travels because a ring of evenly spaced dots looks the
 * same when rotated, so a turning state needs something fixed passing over it.
 *
 * Colors come from `--orb-color` and `--orb-ground`. Each dot's color is mixed
 * toward the ground color by its depth, so depth holds when the theme changes.
 * A color your stylesheet sets per state, such as
 * `helix-orb:state(done) { --orb-color: green }`, crosses with the shape and
 * lands with it.
 *
 * The animation stops when the orb is off screen or in a background tab. With
 * `prefers-reduced-motion`, it draws one still frame.
 *
 * The orb is styled only and has behavior, which the tier split does not
 * otherwise allow. Its role, name and busy state follow `state`, unless
 * `announce` makes it a status region, and the rest is drawing dots to a
 * canvas.
 *
 * **A shape of your own goes in the default slot**, such as an SVG, an
 * image, or an animation. The orb draws it over its box in place of the dots
 * and stops drawing them, and keeps its role, name, busy state and custom
 * states, so your stylesheet can change what you slotted by state, such as
 * `helix-orb:state(working) svg { animation-duration: 1s }`. What you slot is
 * for the eye: a screen reader hears the orb's name.
 *
 * `--orb-speed` scales how fast the dots move, so `0.5` is a calmer orb at
 * half the tempo.
 *
 * Each state is also a custom state, such as `:state(thinking)` or
 * `:state(done)`, so a page can style what sits around an orb by what it shows,
 * whether the state was written as an attribute or set from script.
 *
 * @since 0.8.0
 * @status stable
 * @category feedback
 * @aliases Thinking, Agent, Status
 * @use What an agent is doing, such as connecting, thinking, listening, or working.
 * @instead loader - Work of unknown length with no agent behind it.
 * @instead shimmer-text - The step an agent is on, named in words.
 * @instead voice-level - The live level of a voice as you speak.
 * @practice Set `announce` on an orb that is the only sign of progress on the page. - Without it, a screen reader does not hear that the work is done.
 * @practice Set `label` to the tool being run or the file being read. - Unset, the name is the state's word alone, such as "Working".
 * @documentation https://fusion.dev/design/components/orb
 *
 * @slot - A shape of your own, drawn over the orb's box in place of the dots.
 *
 * @csspart canvas - The canvas the dots are drawn on. Hidden while the default slot holds a shape.
 * @csspart live - The word for the state, which the orb says as it changes when `announce` is set. Rendered only then, and clipped out of view.
 *
 * @cssproperty --orb-color - The color of the nearest dots. Defaults to `currentColor`.
 * @cssproperty --orb-ground - The color the farthest dots fade toward. Defaults to the page's background.
 * @cssproperty --orb-size - The diameter. Overrides `size`.
 * @cssproperty --orb-speed - How fast the dots move, as a multiple of each state's own tempo. Defaults to `1`.
 *
 * @cssstate connecting - The orb shows `connecting`.
 * @cssstate done - The orb shows `done`.
 * @cssstate fetching - The orb shows `fetching`.
 * @cssstate listening - The orb shows `listening`.
 * @cssstate thinking - The orb shows `thinking`, which is also what a state it does not draw shows.
 * @cssstate waiting - The orb shows `waiting`.
 * @cssstate working - The orb shows `working`.
 */
@customElement('helix-orb')
export class HelixOrb extends HelixElement {
  /**
   * The key this family's words are registered under, its tag:
   * `registerWords('de', { 'helix-orb': { stateLabels: { thinking: 'Denkt nach' } } })`.
   */
  static words = 'helix-orb'

  static override styles: CSSResultGroup = [liveStyles, styles]

  /**
   * Says each new state politely, such as "Working" and then "Done".
   *
   * **The orb becomes the live region**: its role is `status` rather than
   * `progressbar` or `img`, and it holds the state's word. A region inside a
   * progress bar or an image may never be heard, because assistive technology
   * treats what those two hold as presentation. The name is still `label` or
   * the state's word.
   *
   * Off by default, because the name and the busy state already change with
   * the state, and an orb beside a stream of messages would otherwise talk
   * over them. Set it on an orb that is the only sign of progress on the page.
   *
   * **Without it, finishing is silent.** `done` turns the orb into an image
   * named "Done" that is no longer busy, which a screen reader reports when it
   * next reaches the orb and does not say as it happens. A page whose own
   * result arrives in a live region, such as a chat reply, already says the
   * work is done; one that shows nothing else sets `announce`.
   */
  @property({ type: Boolean })
  announce = false

  /**
   * The name read by screen readers. Defaults to the name of the state, such
   * as "Thinking".
   *
   * Empty is the state's word, which is what most callers want and none of them
   * should have to write. A caller with something better to say says it here:
   * the name of the tool being run, or the file being read.
   */
  @property()
  label = ''

  /**
   * The diameter, relative to the surrounding text.
   *
   * **`Loader`'s three steps, because the two are swapped for each other.** An
   * orb and a spinner are the same job drawn differently, a wait a reader is
   * looking at, and a product that replaces one with the other should not find
   * that a step it was writing has stopped existing. `md` is the resting one
   * and selects nothing, landing on the base rule the way a written resting
   * value does everywhere else.
   *
   * Reflected because the stylesheet selects on it. The mesh is chosen from the
   * rendered box rather than from this, so `--orb-size` and a consumer's own
   * `inline-size` get the same treatment as the named steps.
   */
  @property({ reflect: true })
  size?: 'sm' | 'md' | 'lg'

  /**
   * What the agent is doing.
   *
   * **A name we do not draw is drawn as `thinking` rather than as nothing.**
   * The set of things an agent can be doing grows faster than this list, and a
   * verb we have not made a shape for should cost a reader a less specific
   * indicator, not an empty box where the indicator was.
   *
   * Not reflected, because a state set from script would then write an
   * attribute onto the host after a server sent it without one. Each state is
   * a custom state instead, such as `:state(working)`.
   */
  @property()
  state: OrbState = 'thinking'

  /**
   * The word for each state, for a page in another language.
   *
   * A state left out keeps its English word, and `label` wins over both.
   * Keyed by state, such as `{ thinking: '…' }`. As an attribute it is that
   * object as JSON, such as `state-labels='{"done":"Terminé"}'`, so server
   * markup and plain HTML can carry the words too.
   */
  @words
  @property({ attribute: 'state-labels', converter: wordsConverter })
  stateLabels: Partial<Record<OrbState, string>> = {
    connecting: 'Connecting',
    done: 'Done',
    fetching: 'Fetching',
    listening: 'Listening',
    thinking: 'Thinking',
    waiting: 'Waiting',
    working: 'Working',
  }

  private canvas: HTMLCanvasElement | undefined
  private context: CanvasRenderingContext2D | null = null

  /**
   * Whether the default slot holds a shape of the page's, which the dots give
   * way to. A plain field, written to the canvas by hand as a lost context is,
   * so finding a shape on the first update asks for no second one.
   */
  private own = false

  /**
   * Whether anybody is looking, and the loop that draws for them.
   *
   * A context it has not been given and one the browser has taken are both
   * reasons to draw nothing that the gate cannot see, so they are said here.
   *
   * Every frame paints: a settled orb has movement of its own in every state,
   * and only the gate's own three answers stop it.
   */
  private readonly gate = new PaintGateController(this, {
    canRun: () => !!this.context && !this.lost && !this.own,
    onFrame: (delta) => {
      this.paint(delta, true)
    },
    onMotion: (reduced) => {
      if (reduced) {
        this.phase = STILL_PHASE
        this.morphAt = 0
        this.paint(0)
      }
    },
    onResize: () => {
      this.measure()
      this.paint(0)
    },
  })

  /** Whether the browser has taken the canvas, as its own two events say. */
  private lost = false

  /** The box the canvas was last measured at, in CSS pixels. */
  private box = 0

  /**
   * Where the cloud is now, and where it is heading.
   *
   * **`from` holds numbers rather than the name of a state**, which is what
   * makes an interruption free: changing state mid-transition snapshots the
   * blend that is on the screen at that instant and departs from it. Holding a
   * name forces a choice between the shape being left and the shape being
   * approached, and either one is a jump the reader sees.
   */
  private from: OrbParams = paramsFor('thinking')
  /**
   * The shape the cloud is heading for, kept rather than read off `state`.
   *
   * **`willUpdate` already holds the new state**, so a blend read off it
   * departed from the state arriving: `from` came out equal to where it was
   * going, and every change of state was a jump with nothing to cross.
   */
  private to: OrbParams = paramsFor('thinking')
  private morphAt = 0
  /** How far the current change travels, `0` to `1`. */
  private reach = 0

  /**
   * The state's clock, accumulated rather than derived.
   *
   * **`elapsed * rate` looks equivalent and is not.** `rate` is one of the
   * numbers a transition interpolates, and multiplying a running clock by a
   * changing rate throws the phase forward by the elapsed time times the
   * change. A minute in, a rate moving from 2.1 to 2.4 skips the wave thirty
   * seconds ahead, and the orb lurches on every state change. Integrating the
   * rate has no such term.
   */
  private phase = STILL_PHASE

  /**
   * The colors the dots were last drawn in, and the ones they are heading for,
   * as ink and ground.
   *
   * **The script crosses the colors, and the stylesheet only says they moved.**
   * A color the page sets per state changes on the frame the state does, and
   * the stylesheet's own transition finished it in a fast beat while the shape
   * took most of a second, so the new color arrived on the old shape.
   */
  private colorsFrom: [ColorBytesAlpha, ColorBytesAlpha] | undefined
  private colorsTo: [ColorBytesAlpha, ColorBytesAlpha] | undefined
  private colorsAt = 0
  private colorsSpan = 0

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    const state = this.shown
    /* `progressbar` while there is work outstanding, and a plain image once
       there is not: a finished orb that still announced itself as a progress
       bar would leave a screen reader waiting for a bar that never fills.

       A `status` under `announce`, and never busy: a busy live region holds
       back what it says until it is not. */
    hostAria(internalsOf(this), {
      label: this.label || this.word,
      role: this.announce ? 'status' : state === 'done' ? 'img' : 'progressbar',
    })
    internalsOf(this).ariaBusy = this.announce ? null : state === 'done' ? 'false' : 'true'

    /* One literal per state, so each is documented and checked by name. */
    this.toggleState('connecting', state === 'connecting')
    this.toggleState('done', state === 'done')
    this.toggleState('fetching', state === 'fetching')
    this.toggleState('listening', state === 'listening')
    this.toggleState('thinking', state === 'thinking')
    this.toggleState('waiting', state === 'waiting')
    this.toggleState('working', state === 'working')

    if (changed.has('state')) {
      if (changed.get('state') === undefined) {
        /* The first state is where the cloud starts, with nothing to cross. */
        this.from = this.to = paramsFor(this.state)
      } else {
        this.turn()
      }
    }
  }

  /** The state drawn: `state`, or `thinking` for one it does not draw. */
  private get shown(): OrbState {
    return (ORB_STATES as readonly string[]).includes(this.state)
      ? (this.state as OrbState)
      : 'thinking'
  }

  /** The word for the state drawn, in the page's words where it gave them. */
  private get word(): string {
    return this.stateLabels?.[this.shown] ?? ''
  }

  protected override render(): TemplateResult {
    /* `aria-hidden` on the canvas rather than the host: the host carries the
       name and the role through `ElementInternals`, and the canvas has nothing
       of its own to announce.

       Under `announce` the word is served with the first render, so the orb
       arrives saying its first state and speaks only when the word changes. */
    return html`<canvas part="canvas" aria-hidden="true"></canvas
      ><slot @slotchange=${this.handleSlotChange}></slot>${
        this.announce ? html`<span part="live">${this.word}</span>` : nothing
      }`
  }

  /** Stops the dots for a shape the page slotted, and starts them again once it is gone. */
  private readonly handleSlotChange = (event: Event): void => {
    this.own = slotFilled(event.target as HTMLSlotElement)
    this.canvas?.toggleAttribute('hidden', this.own || this.lost)
    if (this.own) {
      this.gate.stop()
    } else if (this.hasUpdated) {
      this.box = 0
      this.measure()
      this.paint(0)
      this.gate.play()
    }
  }

  protected override firstUpdated(changed: PropertyValues): void {
    /* The base class's first, which is what records the settled state a frame
       from now. Without it `whenSettled` never resolves and the transition
       guard never lifts, so a consumer's transition on the host never runs. */
    super.firstUpdated(changed)
    this.start()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    /* Guarded on `hasUpdated`, because the first connection happens before the
       first render and there is no canvas yet. */
    if (this.hasUpdated) {
      this.start()
    }
  }

  override disconnectedCallback(): void {
    /* The gate goes down in here, which is what stops the loop and forgets
       that the orb was ever on screen: a change of state after a removal calls
       `turn`, which is the one path to `play` that no observer gates. */
    super.disconnectedCallback()
    /* A detached orb has no box, so a return measures again: a context lost and
       given back while it was away comes back in its default state, and
       `measure` is what sets the transform. */
    this.box = 0
    this.canvas?.removeEventListener('contextlost', this.handleLost)
    this.canvas?.removeEventListener('contextrestored', this.handleRestored)
    this.canvas?.removeEventListener('transitionend', this.handleRestyle)
  }

  /**
   * **One frame for a still orb, once a color the canvas carries has moved**,
   * as Strands and Aura draw one. A running orb reads the colors on its next
   * frame, but one drawn once, under reduced motion or with its loop stopped,
   * kept the ink of the theme it was drawn in: after a switch to dark, dark
   * dots on a dark ground.
   */
  private readonly handleRestyle = (): void => {
    if (!this.gate.running) {
      this.paint(0)
    }
  }

  /* Everything the canvas needs, in one place both lifecycles can reach.
   *
   * `firstUpdated` runs once for the life of the element, while
   * `disconnectedCallback` drops the observers and runs every time the element
   * moves. Setup that lived only in `firstUpdated` would leave an orb reordered
   * by a framework with no observers and nothing to rebuild them: a live
   * component painting one frame forever, with no error anywhere. */
  private start(): void {
    /* **Connected, and not only rendered.** Lit runs the first update in the
       microtask after the first connection whether or not the element is still
       there, so one inserted and removed in the same task reaches
       `firstUpdated` detached, and what it installed there no disconnection was
       left to take down: the document listener held the element for the life
       of the page. */
    if (!this.isConnected) {
      return
    }
    const canvas = this.renderRoot.querySelector('canvas')
    /* Client only, and by contract. There is no canvas on a server, and a
       machine that refuses a 2D context gets an empty box rather than a
       thrown error. */
    if (!canvas) {
      return
    }
    this.canvas = canvas
    this.own = slotFilled(this.renderRoot.querySelector('slot'))
    canvas.toggleAttribute('hidden', this.own || this.lost)
    this.context ??= canvas.getContext('2d')
    if (!this.context) {
      return
    }
    canvas.addEventListener('contextlost', this.handleLost)
    canvas.addEventListener('contextrestored', this.handleRestored)
    canvas.addEventListener('transitionend', this.handleRestyle)
    /* A restore that landed while it was away, which nothing heard. Asked only
       once a loss was: the method is newer than the canvas, and an engine that
       never reports a loss may not have it. */
    if (this.lost && !this.context.isContextLost()) {
      this.lost = false
      canvas.toggleAttribute('hidden', this.own)
    }

    this.gate.watch()

    this.measure()
    this.paint(0)
  }

  /**
   * Matches the drawing buffer to the box, and reports whether it changed.
   *
   * Capped at two device pixels: past that the dot count is unchanged and the
   * fill cost doubles again for a mesh already drawn sub-pixel.
   */
  private measure(): boolean {
    const canvas = this.canvas
    if (!canvas) {
      return false
    }
    const size = Math.round(this.getBoundingClientRect().width)
    if (size <= 0 || size === this.box) {
      return false
    }
    this.box = size
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(size * dpr)
    canvas.height = Math.round(size * dpr)
    this.context?.setTransform(dpr, 0, 0, dpr, 0, 0)
    return true
  }

  /** Begins a transition from whatever is on the screen right now. */
  private turn(): void {
    this.from = this.paramsNow()
    this.to = paramsFor(this.state)
    this.reach = stateDistance(this.from, this.to)
    this.morphAt = performance.now()
    if (!this.gate.running) {
      this.paint(0)
      this.gate.play()
    }
  }

  /**
   * How long this particular change is given.
   *
   * **Near states cross quickly and far ones are not hurried.** One length for
   * every pair read as rushed going from `waiting` to `done`, which differ in
   * two small numbers, and slack going from `thinking` to `working`, which is a
   * sash becoming a ring.
   */
  private get span(): number {
    return MORPH_NEAR + MORPH_REACH * this.reach
  }

  /** How far through a transition, `1` when there is not one. */
  private get progress(): number {
    return this.morphAt === 0 ? 1 : Math.min(1, (performance.now() - this.morphAt) / this.span)
  }

  /**
   * The ink and ground to draw this frame, crossing from the colors on the
   * screen to the ones the stylesheet now resolves.
   *
   * **A change during a change of state lands with the shape**, over what is
   * left of its span. Any other change, such as a theme switch, takes the
   * stylesheet's transition duration, which the token layer shortens for a
   * reader who asked for no motion. A frame drawn once, still or with the loop
   * stopped, takes the new colors at once, since no frame follows to finish a
   * crossing.
   */
  private crossColors(
    ink: ColorBytesAlpha,
    ground: ColorBytesAlpha,
    duration: string,
    snap: boolean,
  ): [ColorBytesAlpha, ColorBytesAlpha] {
    const to = this.colorsTo
    if (snap || !to) {
      this.colorsFrom = this.colorsTo = [ink, ground]
      this.colorsSpan = 0
      return [ink, ground]
    }
    const now = performance.now()
    if (!sameColor(ink, to[0]) || !sameColor(ground, to[1])) {
      this.colorsFrom = this.colorsNow(now)
      this.colorsTo = [ink, ground]
      this.colorsAt = now
      const left = this.morphAt === 0 ? 0 : this.span - (now - this.morphAt)
      this.colorsSpan = left > 0 ? left : millisecondsOf(duration)
    }
    return this.colorsNow(now)
  }

  /** The colors on the screen at `now`, part way through a crossing or at its end. */
  private colorsNow(now: number): [ColorBytesAlpha, ColorBytesAlpha] {
    const from = this.colorsFrom
    const to = this.colorsTo ?? [GRAY, GRAY]
    const k = this.colorsSpan <= 0 ? 1 : Math.min(1, (now - this.colorsAt) / this.colorsSpan)
    if (!from || k >= 1) {
      return to
    }
    const eased = smoother(k)
    return [mixColor(from[0], to[0], eased), mixColor(from[1], to[1], eased)]
  }

  private paramsNow(): OrbParams {
    const to = this.to
    const k = this.progress
    if (k >= 1) {
      return to
    }
    return blendStaged(this.from, to, smoother(k), smoother(Math.max(0, k - TRAIL) / (1 - TRAIL)))
  }

  /**
   * Stops for a canvas the browser has taken, on a GPU reset, until it is
   * given back.
   *
   * **Not canceled, which is the aura's contract turned over.** A 2D context
   * comes back on its own unless its loss is canceled, where a WebGL one comes
   * back only if it is. Hidden meanwhile, because a lost canvas is not reliably
   * transparent (the aura's `handleLost` has what was measured), and hidden it
   * leaves the empty box a machine with no 2D context is shown.
   */
  private readonly handleLost = (): void => {
    this.lost = true
    this.gate.stop()
    this.canvas?.toggleAttribute('hidden', true)
  }

  /**
   * Draws again on the canvas the browser gave back.
   *
   * **Sized again, because it comes back in its default state.** Found 15 Sep
   * 2026 by crashing the GPU process under headless Chromium: the transform
   * `measure` sets came back the identity, and `measure` sets it only when the
   * box changes. At twice the density that is an orb drawn at half its size in
   * the top left corner, for as long as the box holds still.
   */
  private readonly handleRestored = (): void => {
    this.lost = false
    this.canvas?.toggleAttribute('hidden', this.own)
    this.box = 0
    this.measure()
    this.paint(0)
    this.gate.play()
  }

  /**
   * One frame.
   *
   * Painter's algorithm: every dot is sorted by depth and drawn back to front,
   * because a near dot has to cover a far one for the cloud to read as a solid
   * rather than as a smear.
   *
   * @param framed Whether the loop drew it, so a frame follows to finish a
   *   crossing of colors. The gate has cleared its booking by then, so
   *   `running` cannot say.
   */
  private paint(dt: number, framed = false): void {
    const ctx = this.context
    const size = this.box
    if (!ctx || size <= 0) {
      return
    }
    const still = this.gate.reduced
    const params = still ? paramsFor(this.state) : this.paramsNow()
    /* Read off the canvas rather than the host: the stylesheet resolves both
       ends of the ramp onto color-typed properties there, for the reason its
       comment gives. A mid gray is what an unreadable value answers, which is
       visible against either mode's ground rather than disappearing into one. */
    const painted = getComputedStyle(ctx.canvas)
    /* Carried on an inert property for the reason the colors are. */
    const speed = Number.parseFloat(painted.animationIterationCount)
    this.phase += dt * params.rate * (Number.isFinite(speed) ? speed : 1)
    const [ink, ground] = this.crossColors(
      readColorAlpha(painted.color) ?? GRAY,
      readColorAlpha(painted.textDecorationColor) ?? GRAY,
      painted.transitionDuration,
      still || !framed,
    )

    const mesh = meshFor(size)
    const even = evenSphere(mesh.lanes, mesh.segs)
    /* **A light traveling around the ball**, rather than a band crossing it.
       A ring of evenly spaced dots is unchanged by rotation, so a state that
       turns has nothing a reader can see turning until something fixed in space
       passes over it. */
    const spin = this.phase * 0.9
    const lx = Math.cos(spin) * 0.9
    const lz = Math.sin(spin) * 0.9
    const llen = Math.hypot(lx, LIGHT_Y, lz) || 1

    /* One breath through the change, sized by how far it goes and peaked a
       little past the middle, so it reads as an exhale into the new state
       rather than a symmetric bump. */
    const swell =
      still || this.progress >= 1
        ? 1
        : 1 + (0.035 + 0.1 * this.reach) * Math.sin(Math.PI * this.progress ** 0.82)
    const shell = swell * (1 + params.breathe * Math.sin(this.phase * 0.62))
    const dots: Dot[] = []

    for (let i = 0; i < mesh.ghostCount; i++) {
      const [x, y, z] = fibonacci(i, mesh.ghostCount)
      const [px, py, pz] = project(size, x, y, z)
      dots.push({
        alpha: mesh.ghostAlpha + mesh.ghostAlphaSpan * ((pz + 1) / 2),
        radius: mesh.ghostRadius * mesh.radiusScale,
        shade: mesh.ghostShade,
        x: px,
        y: py,
        z: pz,
      })
    }

    let index = 0
    for (let band = 0; band < mesh.lanes; band++) {
      const u = mesh.lanes < 2 ? 0.5 : band / (mesh.lanes - 1)
      const edge = params.edge * Math.abs(u - 0.5) * 2
      for (let s = 0; s < mesh.segs; s++, index++) {
        const [x, y, z] = orbPoint(u, s / mesh.segs, this.phase, params, index, even)
        const [px, py, pz] = project(size, x * shell, y * shell, z * shell)
        const depth = (pz + 1) / 2
        const facing = (x * lx + y * LIGHT_Y + z * lz) / llen
        const boost =
          params.orbit * (facing > 0 ? facing ** 11 : 0) +
          params.jitter * (0.1 + 0.1 * Math.sin(this.phase * 0.6))
        dots.push({
          alpha: mesh.aMin + (1 - mesh.aMin) * depth,
          radius:
            (mesh.radiusBase + mesh.radiusDepth * depth) *
            (1 - 0.25 * edge) *
            (1 + 0.55 * boost) *
            mesh.radiusScale,
          shade: mesh.shadeFar - mesh.shadeSpan * depth + 0.18 * edge - 0.34 * boost,
          x: px,
          y: py,
          z: pz,
        })
      }
    }

    dots.sort((a, b) => a.z - b.z)
    ctx.clearRect(0, 0, size, size)
    for (const dot of dots) {
      if (dot.alpha < 0.02) {
        continue
      }
      const t = Math.min(1, Math.max(0, dot.shade))
      /* Mixed with each end weighted by its alpha, so a see-through ink stays
         its own color and a clear ground fades a dot out rather than to black. */
      const alpha = ink[3] + (ground[3] - ink[3]) * t
      if (alpha <= 0) {
        continue
      }
      const channel = (at: 0 | 1 | 2): number =>
        Math.round((ink[at] * ink[3] + (ground[at] * ground[3] - ink[at] * ink[3]) * t) / alpha)
      ctx.fillStyle = `rgba(${channel(0)},${channel(1)},${channel(2)},${dot.alpha * alpha})`
      ctx.beginPath()
      ctx.arc(dot.x, dot.y, Math.max(0.3, dot.radius), 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-orb': HelixOrb
  }
}
