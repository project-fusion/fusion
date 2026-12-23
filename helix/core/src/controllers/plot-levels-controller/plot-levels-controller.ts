import type { ReactiveController, ReactiveControllerHost } from 'lit'
import { levelsAcross, levelsThatFit, RESTING_LEVELS } from '../../utils/chart-plot/plot-levels.js'

/* The arithmetic is in core's chart arithmetic, which a phone's charts read too. */
export { levelsAcross, levelsThatFit, RESTING_LEVELS }

/** What the controller needs of its host: a Lit element and where it drew itself. */
export interface PlotLevelsHost extends ReactiveControllerHost, HTMLElement {
  /** Where the chart drew itself, which is where the `plot` part is looked for. */
  readonly renderRoot: DocumentFragment | HTMLElement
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
  /** The plot's width, and the width of a character and a line of its numbers, once measured. */
  private across: { char: number; line: number; width: number } | undefined

  constructor(host: PlotLevelsHost) {
    this.host = host
    host.addController(this)
  }

  /** How many levels the plot has room for, or five before it is measured. */
  get count(): number {
    return this.fit
  }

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
    if (fit !== this.fit || moved) {
      this.fit = fit
      this.host.requestUpdate()
    }
  }
}
