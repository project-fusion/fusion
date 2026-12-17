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

  constructor(host: PlotLevelsHost) {
    this.host = host
    host.addController(this)
  }

  /** How many levels the plot has room for, or five before it is measured. */
  get count(): number {
    return this.fit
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
    const fit = levelsThatFit(plot.getBoundingClientRect().height, lineOf(getComputedStyle(tick)))
    if (fit !== this.fit) {
      this.fit = fit
      this.host.requestUpdate()
    }
  }
}
