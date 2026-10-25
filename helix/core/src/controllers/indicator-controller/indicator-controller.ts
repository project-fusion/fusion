import type { ReactiveController, ReactiveControllerHost } from 'lit'
import { isRtl } from '../../utils/is-rtl/is-rtl.js'

/**
 * What an indicator needs to know, asked for rather than assumed.
 */
export interface IndicatorOptions {
  /** The element that is currently marked, or nothing if none is. */
  active: () => HTMLElement | null | undefined

  /** The traveling mark. Positioned against the surface. */
  indicator: () => HTMLElement | null | undefined

  /**
   * Elements whose own size moves the mark, beyond the host.
   *
   * The host is always watched, and it is not enough on its own: an item can
   * change width inside a strip that keeps its size, and the host never fires
   * for that. So a component hands over its items, and they are watched too.
   *
   * Read again on every placement rather than once, because the set is not
   * settled when the controller connects: a tab strip's tabs have not
   * upgraded by its first update, so a list read then is empty, and watching
   * nothing is silent. Observing the same element twice is a no-op, so the
   * re-read costs nothing and needs no bookkeeping about who is watched.
   */
  observe?: () => readonly Element[]

  /**
   * The last element marked, where the mark runs from `active` through several,
   * as an outline marking every section on screen. The mark then covers both
   * and everything between. Absent, or the same element, it covers `active`.
   */
  through?: () => HTMLElement | null | undefined

  /**
   * The box the mark is positioned against, which is its containing block.
   *
   * Not the host. An absolutely positioned element is placed against its
   * containing block's *padding* box, so this has to be whichever element
   * carries `position: relative`, and that is usually a part rather than the
   * host itself.
   */
  surface: () => HTMLElement | null | undefined
}

/**
 * How much larger the surface is drawn than it is laid out, along each axis.
 *
 * Its on-screen box over its layout box, which is what every ancestor
 * transform comes to at the surface. `offsetWidth` is rounded to a whole pixel,
 * so a difference of a pixel or less is that rounding and counts as no scale;
 * otherwise an unscaled 300.4-pixel strip would shift its mark by a fraction of
 * a pixel. A turned surface is measured from its layout instead: see `turned`.
 * An element with no layout box, such as one in an unrendered subtree,
 * measures nothing and counts as unscaled too.
 */
const scaleOf = (
  surface: HTMLElement,
  own: Pick<DOMRect, 'height' | 'width'>,
): { sx: number; sy: number } => {
  const along = (drawn: number, laid: number): number =>
    laid > 0 && Math.abs(drawn - laid) > 1 ? drawn / laid : 1
  return { sx: along(own.width, surface.offsetWidth), sy: along(own.height, surface.offsetHeight) }
}

/** The box an element is laid out in, before any transform. */
type Box = Pick<DOMRect, 'bottom' | 'height' | 'left' | 'right' | 'top' | 'width'>

/**
 * Whether the surface is drawn turned: rotated, skewed or in 3D, by its own
 * transform or by one of the boxes it sits in, across shadow roots.
 *
 * **On-screen boxes cannot be read back through a turn.** A turned box's
 * `getBoundingClientRect` is the bounds of its corners, so a mark placed from
 * it came out the wrong size and in the wrong place. Measured on the site's
 * home page under `rotate(25deg)`: the chosen item laid out 60.3 by 30 at
 * 207.8, and the mark was drawn 70.5 by 11.4 at 199.3. A scale or a move
 * keeps the box square to the page, and `scaleOf` takes it off exactly.
 */
const turned = (surface: HTMLElement): boolean => {
  for (let at: Element | null = surface; at; ) {
    const style = getComputedStyle(at)
    const matrix = style.transform
    if (matrix.startsWith('matrix3d(')) {
      return true
    }
    if (matrix.startsWith('matrix(')) {
      const [, b = '0', c = '0'] = matrix.slice(7, -1).split(',')
      if (Number.parseFloat(b) !== 0 || Number.parseFloat(c) !== 0) {
        return true
      }
    }
    if (
      style.rotate !== 'none' &&
      style.rotate !== '' &&
      !/^0(deg|rad|turn|grad)?$/.test(style.rotate)
    ) {
      return true
    }
    const root = at.getRootNode()
    at = at.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }
  return false
}

/**
 * Where an element is laid out on the page, before any transform: its
 * `offsetLeft` and `offsetTop` added up its offset parents, each with the
 * parent's border, and its offset size.
 *
 * **Right under a turn, to within the rounding.** Offsets ignore transforms,
 * so the surface and its item are measured in one untransformed frame. A
 * slotted item's offset parent is outside the component, and that does not
 * matter here, because both sums run to the page. Offsets are whole pixels,
 * so a place built from several can be a pixel or two out, and they leave out
 * how far a box has scrolled. So this is the measurement for a turned surface
 * only, and it needs no scroll added back.
 */
const laidOut = (element: HTMLElement): Box => {
  let left = 0
  let top = 0
  for (let at: HTMLElement | null = element; at; at = at.offsetParent as HTMLElement | null) {
    left += at.offsetLeft
    top += at.offsetTop
    const parent = at.offsetParent as HTMLElement | null
    if (parent) {
      left += parent.clientLeft
      top += parent.clientTop
    }
  }
  const width = element.offsetWidth
  const height = element.offsetHeight
  return { bottom: top + height, height, left, right: left + width, top, width }
}

/** What the observer reports: the box the measurement reads, padding and border included. */
const BORDER_BOX: ResizeObserverOptions = { box: 'border-box' }

/**
 * Measures the marked child and writes the geometry onto a traveling mark.
 *
 * Serves `Navigation`, `Tabs`, `Toggle.Group` and `Outline`. The two things
 * hand-written copies of this get wrong:
 *
 * **The inline axis is signed.** In a right-to-left document the distance is
 * measured from the surface's right edge and applied as a negative translation,
 * because the mark travels from the inline start and the inline start is on the
 * right. Measuring from the physical left and applying an unsigned offset from
 * the inline-start edge sends the mark the wrong way in RTL.
 *
 * **The border has to come off both axes.** `getBoundingClientRect` gives the
 * border box and the containing block is the padding box, so a surface with a
 * border of its own puts the mark one border-width out. `clientLeft` and
 * `clientTop` are the border widths, already resolved, which is why they are
 * used here rather than parsing `borderLeftWidth`.
 *
 * **The measurement is in screen pixels and the mark is placed in layout
 * pixels.** `getBoundingClientRect` includes every transform above the
 * component, so under a zoomed preview, a CSS-scaled embed or a tilted card the
 * two differ, and writing screen pixels made the mark too wide and too far
 * along: at a 1.2 scale the last segment's mark ran past the track. Dividing by
 * the surface's own scale puts it back in layout pixels, and a value in layout
 * pixels stays right when the transform changes, which no observer reports.
 *
 * **Nothing is written until there is something to measure.** A zero-width box
 * is a component whose children have not upgraded yet, and writing zeroes would
 * park the mark at the origin and leave it there. The `data-placed` attribute is
 * what a stylesheet waits for, so a mark fades in where it belongs rather than
 * sliding from the corner on first paint.
 *
 * The four custom properties are the contract. What a component does with them
 * is its own business, which is how one controller serves a bar under a tab, a
 * pill filling it, and a rule down the side of a contents page.
 *
 * **Declared here because this is what writes them.** `core` ships no CSS, so
 * every reader is outside this package and none of these is private.
 * the `hooks` rule pairs a documented hook with a rule that reads one, in both
 * directions.
 *
 * @cssproperty --indicator-block-size - How tall the active item is, in pixels.
 * @cssproperty --indicator-inline-size - How wide the active item is, in pixels.
 * @cssproperty --indicator-x - Where the active item starts, along the inline axis.
 * @cssproperty --indicator-y - Where the active item starts, along the block axis.
 */
export class IndicatorController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement

  private readonly options: IndicatorOptions

  private resize: ResizeObserver | undefined

  constructor(host: ReactiveControllerHost & HTMLElement, options: IndicatorOptions) {
    this.host = host
    this.options = options
    /* A Helix host suppresses transitions until it settles, a frame after
       its first update, so a move made before then has no transition and no
       `transitionend`, and `data-moving` would stay until the timer. Moves
       before then are placements, not travel. A host without `whenSettled`
       has no such suppression and is treated as settled from the start. */
    const settling = (host as { whenSettled?: Promise<void> }).whenSettled
    this.settled = settling === undefined
    void settling?.then(() => {
      this.settled = true
    })
    host.addController(this)
  }

  /** Whether the host's transitions are on, so a move can travel. */
  private settled: boolean

  hostConnected(): void {
    /* The host's own size is not enough: a strip that keeps its width while its
       children rewrap moves every one of them, and a mark measured against the
       old layout is left behind. Observing the host catches both, because a
       rewrap changes its height. */
    this.resize = new ResizeObserver(() => {
      this.resized = true
      try {
        this.place()
      } finally {
        this.resized = false
      }
    })
    this.resize.observe(this.host, BORDER_BOX)
    this.watch()
  }

  /**
   * Watches the surface and whatever `observe` names now, which `place` asks
   * for on every placement.
   *
   * **The surface too, because what moves an item is not always its own
   * size.** A Toggle Group's label sits inside its track: the label growing
   * moves every item along without resizing one, and the host, which the
   * track grows within, kept its size. Measured on the home page on
   * December 8, 2026, the mark stayed 12 pixels short of its item.
   *
   * **At the border box, which is what is measured.** An observer reports the
   * content box unless asked, so padding taken off an item moved its edges and
   * reported nothing.
   */
  private watch(): void {
    const surface = this.options.surface()
    if (surface) {
      this.resize?.observe(surface, BORDER_BOX)
    }
    for (const element of this.options.observe?.() ?? []) {
      this.resize?.observe(element, BORDER_BOX)
    }
  }

  hostDisconnected(): void {
    this.resize?.disconnect()
    this.resize = undefined
    /* The host going away is the third way a move can end, and the one nothing
       was watching. A timer holding a closure over a detached element keeps it
       alive for the second it has left to run.

       **And the mark lands with it.** With the timer and the listener gone,
       nothing else takes `data-moving` off, so a host that came back held the
       swell of a move it made before it left, for as long as it stayed. */
    this.stopWaiting()
    this.options.indicator()?.removeAttribute('data-moving')
  }

  /** Called after every update, which is when the marked child may have moved. */
  hostUpdated(): void {
    this.place()
  }

  /** Whether a placement is waiting for the marked item's move to end. */
  private held = false

  /**
   * **The moves the marked item is in**, its own and those of the boxes
   * around it: finite animations of `transform`, `translate` or `scale`, such
   * as a row sliding to its new place or an item settling as it arrives. Its
   * box is wherever the move has it, so a mark measured then lands off its
   * item and stays there, nothing moving the item again to place it anew.
   */
  private movesOf(active: HTMLElement): Animation[] {
    const moves: Animation[] = []
    for (let up: Element | null = active; up; up = up.parentElement) {
      for (const one of up.getAnimations?.() ?? []) {
        const effect = one.effect as KeyframeEffect | null
        const end = effect?.getComputedTiming().endTime
        const moving = effect
          ?.getKeyframes()
          .some((frame) => 'transform' in frame || 'translate' in frame || 'scale' in frame)
        if (
          one.playState === 'running' &&
          moving &&
          typeof end === 'number' &&
          Number.isFinite(end)
        ) {
          moves.push(one)
        }
      }
    }
    return moves
  }

  /** Where the mark was last put, so a placement can tell a move from a resize. */
  private last: { x: string; y: string } | undefined

  /**
   * **Whether this placement is the layout settling**, which the resize
   * observer says, rather than the mark going to a new item. Items that grow
   * or shrink as they upgrade or as a font arrives move the mark's place
   * without anyone choosing anything, and calling that a move swept Toggle
   * Group's mark from 144.6 to 46.1 pixels wide and slid Pagination's chip
   * across a Data Table's footer on load, measured in round 19.
   */
  private resized = false

  /** The guard behind `transitionend`, in case it never comes. */
  private settling: ReturnType<typeof setTimeout> | undefined

  /**
   * The listener currently waiting, so the next move can take it off first.
   *
   * **Without this, a move inside a second orphans a listener.** Clearing the
   * timer is not enough on its own: the `transitionend` that would remove the
   * listener never arrives under reduced motion, where there is no transition
   * to end, so a reader changing tabs quickly, or any reader at all with motion
   * reduced, leaves one dead listener per selection on an element that lives as
   * long as the page.
   */
  private waiting: { on: HTMLElement; settle: (event?: TransitionEvent) => void } | undefined

  /*
   * Measures and writes, or gives up without writing anything.
   *
   * Public because `slotchange` is not an update: children arriving is exactly
   * when the first measurement becomes possible, and a component that only
   * placed on its own updates left the mark unplaced for the life of the page.
   */
  place(): void {
    // Before any of the early returns: the items are there to watch whether or
    // not there is anything to measure yet.
    this.watch()
    const indicator = this.options.indicator()
    const surface = this.options.surface()
    const active = this.options.active()
    if (!indicator || !surface) {
      return
    }
    if (!active) {
      // Nothing is marked, so there is nothing to point at. The attribute goes
      // and the stylesheet takes the mark away with it.
      indicator.removeAttribute('data-placed')
      return
    }

    /* **Once the item has come to rest**, where it is moving: placed from
       where a move has it, the mark sat six pixels above a page number that
       was still settling into Pagination's run. */
    const moves = this.movesOf(active)
    if (moves.length > 0) {
      if (!this.held) {
        this.held = true
        void Promise.all(moves.map((one) => one.finished.catch(() => undefined))).then(() => {
          this.held = false
          this.place()
        })
      }
      return
    }

    /* From the layout under a turn, and from the screen otherwise, where it
       keeps the fractions of a pixel the offsets round away. */
    const square = !turned(surface)
    const measure = square
      ? (element: HTMLElement): Box => element.getBoundingClientRect()
      : laidOut
    const box = this.span(active, measure)
    const own = measure(surface)
    if (box.width === 0 && box.height === 0) {
      return
    }

    /* `clientLeft` and `clientTop` are the resolved border widths, which is the
       difference between the border box the measurement gives and the padding
       box the mark is placed against. They are layout pixels, so they come off
       after the scale does. */
    const { sx, sy } = square ? scaleOf(surface, own) : { sx: 1, sy: 1 }
    const rtl = isRtl(surface)
    const inline = rtl
      ? (own.right - box.right) / sx - surface.clientLeft
      : (box.left - own.left) / sx - surface.clientLeft

    const x = `${rtl ? -inline : inline}px`
    /* **Plus how far the surface has scrolled**, since a mark inside a
       scrolling surface is placed against its content, which has moved up by
       that much from the box the measurement reads. Block only: no surface
       with a mark scrolls along the line, and the sign of a sideways scroll
       turns over in a right-to-left document. A layout measurement already
       leaves the scroll out. */
    const scrolled = square ? surface.scrollTop : 0
    const y = `${(box.top - own.top) / sy - surface.clientTop + scrolled}px`

    /* `data-moving` while it is on its way, so a stylesheet can say something
     * about the travel itself.
     *
     * There is no CSS state for "a transition is running", and the effect this
     * exists for wants one: a mark that swells as it leaves and settles back
     * when it lands reads as a thing being carried rather than a rectangle
     * being repositioned. The controller is the only thing that knows a move
     * has been asked for, so it says so.
     *
     * Only on a *change*, and never on the first placement: the mark arrives by
     * fading in, and swelling on arrival would be an animation about nothing.
     *
     * Cleared on `transitionend` with a timeout behind it. The event is the
     * honest signal and it does not always come: a move under reduced motion
     * has no transition to end, and neither does one whose computed position
     * turns out identical after a resize. A marker that can stick is worse than
     * one that clears a little early. */
    const moved =
      !this.resized && this.last !== undefined && (this.last.x !== x || this.last.y !== y)
    this.last = { x, y }

    indicator.style.setProperty('--indicator-x', x)
    indicator.style.setProperty('--indicator-y', y)
    indicator.style.setProperty('--indicator-inline-size', `${box.width / sx}px`)
    indicator.style.setProperty('--indicator-block-size', `${box.height / sy}px`)
    indicator.toggleAttribute('data-placed', true)

    if (!moved || !this.settled) {
      return
    }
    indicator.toggleAttribute('data-moving', true)
    this.stopWaiting()
    /* `translate` only. `transitionend` fires once per property, and a
       stylesheet reacting to `data-moving` is very likely to transition
       something shorter than the travel: the outline's mark widens over
       `duration-fast` while it travels over `duration-normal`, so an unfiltered
       listener had the width's own transition end the move that caused it, a
       third of the way through. */
    const settle = (event?: TransitionEvent): void => {
      if (event && event.propertyName !== 'translate') {
        return
      }
      indicator.removeAttribute('data-moving')
      this.stopWaiting()
    }
    indicator.addEventListener('transitionend', settle)
    this.waiting = { on: indicator, settle }
    this.settling = setTimeout(settle, 1000)
  }

  /** The box from `active` through the element `through` names, or `active`'s own. */
  private span(active: HTMLElement, measure: (element: HTMLElement) => Box): Box {
    const first = measure(active)
    const end = this.options.through?.()
    if (!end || end === active) {
      return first
    }
    const last = measure(end)
    const top = Math.min(first.top, last.top)
    const bottom = Math.max(first.bottom, last.bottom)
    const left = Math.min(first.left, last.left)
    const right = Math.max(first.right, last.right)
    return { bottom, height: bottom - top, left, right, top, width: right - left }
  }

  /** Takes the pending listener and its guard off, wherever they came from. */
  private stopWaiting(): void {
    clearTimeout(this.settling)
    this.settling = undefined
    if (this.waiting) {
      this.waiting.on.removeEventListener('transitionend', this.waiting.settle)
      this.waiting = undefined
    }
  }
}
