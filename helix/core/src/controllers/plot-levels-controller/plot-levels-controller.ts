import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** What the controller needs of its host: a Lit element and where it drew itself. */
export interface PlotLevelsHost extends ReactiveControllerHost, HTMLElement {
  /** Where the chart drew itself, which is where the `plot` part is looked for. */
  readonly renderRoot: DocumentFragment | HTMLElement
}

/** The levels a chart aims for before its plot is measured, and the most it aims for after. */
export const RESTING_LEVELS = 5

/** The fewest levels a measured plot aims for: a scale needs two numbers to be read. */
const FEWEST_LEVELS = 2

/** How tall a line's words stand beside it, in lines of the axis' text: the line and its padding. */
const WORDS_LINE = 1.5

/** How many lines of the axis' text each level has to itself. */
const LINES_PER_LEVEL = 2.5

/**
 * How many levels a plot this tall has room for, with `LINES_PER_LEVEL` lines
 * of text to each: never fewer than two, and never more than the five a chart
 * aims for before it is measured. Five where either length is unknown.
 *
 * @param height The plot's height, in pixels.
 * @param line The height of a line of the axis' text, in pixels.
 */
export const levelsThatFit = (height: number, line: number): number => {
  if (!(height > 0) || !(line > 0)) {
    return RESTING_LEVELS
  }
  const fit = Math.floor(height / (line * LINES_PER_LEVEL))
  return Math.min(RESTING_LEVELS, Math.max(FEWEST_LEVELS, fit))
}

/**
 * How many numbers this many characters wide stand side by side across a
 * plot this wide, with a line's space between each two. The first stands at
 * the start and the last at the end, so the plot holds one fewer gap than
 * numbers.
 *
 * @param width The plot's width, in pixels.
 * @param characters The widest number's length, in characters.
 * @param char The widest character of the numbers, in pixels.
 * @param line The height of a line of the numbers, which is the space kept between two.
 */
export const levelsAcross = (
  width: number,
  characters: number,
  char: number,
  line: number,
): number => Math.floor(width / (characters * char + line)) + 1

/** A line of text's height in pixels from its computed style, `normal` taken as 1.2 of the type. */
const lineOf = (style: CSSStyleDeclaration): number => {
  const line = Number.parseFloat(style.lineHeight)
  if (Number.isFinite(line) && line > 0) {
    return line
  }
  return (Number.parseFloat(style.fontSize) || 0) * 1.2
}

/**
 * Measures a chart's plot and says how many levels its value scale has room
 * for, which `headroom`, `levelsOf` and `drawValueAxis` take as their count.
 *
 * **A short chart asked for five levels drew numbers on top of each other.**
 * A plot 80 pixels tall with five levels and a sixth from rounding stood its
 * numbers 13 pixels apart in 16 pixel lines. The count is now a level for
 * every two and a half lines of the axis' text, so the numbers keep a line and
 * a half of space between them, at least two and at most five. `ticks` treats
 * a count as a target, and rounding to a round step can give a level or two
 * more: the room per level is what absorbs that.
 *
 * **Five until the plot is measured**, which is every server render and the
 * first one in a browser, so a chart of ordinary height draws what it always
 * drew. The observer's first report comes after layout and before paint.
 *
 * **The plot never changes size because of what this decides.** The numbers
 * stand in it absolutely, so watching it is not a loop.
 */
export class PlotLevelsController implements ReactiveController {
  private readonly host: PlotLevelsHost
  private sizes: ResizeObserver | undefined
  /** The `plot` part the observer last saw, so a new one is watched. */
  private plot: Element | null = null
  private fit = RESTING_LEVELS
  /** The plot's width, and the width of a character and a line of its numbers, once measured. */
  private across: { char: number; line: number; width: number } | undefined

  constructor(host: PlotLevelsHost) {
    this.host = host
    host.addController(this)
    /* **The render after a render is this controller's design**: a number's
       width is read once the numbers are drawn, and the scale is drawn again
       with the count that fits. Lit's development build warns of an update
       asked for after one completed, on every chart with a scale, so the
       warning is turned off for the class, as `VirtualizeController` turns it
       off for its host. */
    ;(host.constructor as { disableWarning?: (kind: string) => void }).disableWarning?.(
      'change-in-update',
    )
  }

  /** How many levels the plot has room for, or five before it is measured. */
  get count(): number {
    return this.fit
  }

  /**
   * How much of the plot a line of its numbers takes, from 0 to 100, or nothing
   * before it is measured: the room a line's words need beside it.
   */
  get lineRoom(): number | undefined {
    return this.room
  }

  private room: number | undefined

  /** How many times the room across the plot has been measured anew, for a host that holds what it fitted. */
  get measuredAcross(): number {
    return this.changes
  }

  /** How many times `across` has moved. */
  private changes = 0

  /**
   * How many numbers this many characters wide stand side by side across the
   * plot with a line's space between each two, for a scale that runs across:
   * a horizontal Bar Chart's. Unbounded before the plot and its numbers are
   * measured.
   *
   * **A scale across the plot was five levels at any width**, and at 390px a
   * horizontal Bar Chart ran "1,200" into "1,400" (December 18, 2026).
   */
  fitsAcross(characters: number): number {
    const across = this.across
    if (!across || !(across.width > 0) || !(across.char > 0)) {
      return Number.POSITIVE_INFINITY
    }
    return levelsAcross(across.width, characters, across.char, across.line)
  }

  hostConnected(): void {
    this.watch()
  }

  hostDisconnected(): void {
    this.sizes?.disconnect()
    this.sizes = undefined
    this.plot = null
  }

  hostUpdated(): void {
    this.watch()
    /* The numbers are drawn after the first measure, so a character's width
       is read once they are there. */
    if (this.across === undefined && this.host.renderRoot.querySelector('[part~="tick"]')) {
      this.measure()
    }
  }

  /** Watches the `plot` part the host has drawn, where it is a new one. */
  private watch(): void {
    const plot = this.host.renderRoot.querySelector('[part~="plot"]')
    if (plot === this.plot) {
      return
    }
    this.plot = plot
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    this.sizes ??= new ResizeObserver(this.measure)
    this.sizes.disconnect()
    if (plot) {
      this.sizes.observe(plot)
    }
  }

  /** Reads the plot's height and a line of the axis' text, and asks for an update where the count moved. */
  private readonly measure = (): void => {
    const plot = this.plot
    if (!plot) {
      return
    }
    /* A number on the axis where there is one, since its line is what has to
       fit, and the plot's own text otherwise, for a chart that rules levels
       without numbering them. */
    const tick = this.host.renderRoot.querySelector('[part~="tick"]') ?? plot
    const box = plot.getBoundingClientRect()
    const line = lineOf(getComputedStyle(tick))
    const fit = levelsThatFit(box.height, line)
    const room = box.height > 0 && line > 0 ? (line * WORDS_LINE * 100) / box.height : undefined
    /* Only a chart with words beside its lines draws anything from this. */
    const crowded =
      Math.abs((room ?? 0) - (this.room ?? 0)) >= 0.5 &&
      this.host.renderRoot.querySelector('[part~="reference-label"]') !== null
    this.room = room
    const numbers = [...this.host.renderRoot.querySelectorAll('[part~="tick"]')]
    let char = 0
    for (const one of numbers) {
      const text = one.textContent?.trim() ?? ''
      if (text !== '') {
        char = Math.max(char, one.getBoundingClientRect().width / text.length)
      }
    }
    const was = this.across
    const across = char > 0 ? { char, line, width: box.width } : undefined
    const moved =
      across !== undefined &&
      (was === undefined ||
        Math.abs(was.width - across.width) >= 1 ||
        Math.abs(was.char - across.char) >= 0.5)
    if (moved) {
      this.across = across
      this.changes += 1
    }
    if (fit !== this.fit || moved || crowded) {
      this.fit = fit
      this.host.requestUpdate()
    }
  }
}
