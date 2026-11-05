import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessHeatmap } from '@fusion.dev/helix-headless/heatmap'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as motionStyles } from '../../shared/chart/motion.css.js'
import { styles as sonifyStyles } from '../../shared/chart/sonify.css.js'
import { styles as statusMarkStyles } from '../../shared/chart/status-mark.css.js'
import { styles } from './heatmap-root.generated.css.js'
import '../../tooltip/index.js'

/**
 * @summary A strip of cells, each colored by its reading, for uptime, contributions, or activity.
 *
 * @description
 * Cells fill down each column, then across.
 *
 * An empty cell takes the palette's quietest background color, so a gap shows
 * as a period with no data.
 *
 * `tones="success"` and `data-tone="danger"` use the theme's status colors.
 * `tones="1 2 3 4 5"` uses a five-step ramp of one hue, so cells can be
 * compared by value.
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @groups charts
 * @use A reading for each day or hour in a strip, such as uptime or commits.
 * @instead line-chart - A measure over time whose rise and fall you follow.
 * @instead spatial-heatmap - Counts by day drawn as a relief, such as a year of commits.
 * @anatomy cell
 * @anatomy start?
 * @anatomy summary?
 * @anatomy end?
 * @practice Set `rows` to 7 for a contribution graph, and to 1 for a status strip. - With seven rows, each column is a week, read top to bottom in days.
 * @documentation https://fusion.dev/design/components/heatmap
 *
 * @slot end - Below the strip, at the trailing edge.
 * @slot start - Below the strip, at the leading edge.
 * @slot summary - Below the strip, in the middle.
 *
 * @csspart about - Not drawn by this chart, which has no value axis. Line, Area, and Bar Chart draw it: what the chart is, its series and readings, and its value axis, in `about-label`.
 * @csspart cell - One reading.
 * @csspart cell-active - The cell the pointer or the keys rest on, ringed as a hovered cell is. Set alongside `cell`.
 * @csspart footer - The three-slot row under the strip.
 * @csspart live - The readout, a polite live region the sheet hides visually.
 * @csspart mark - The invisible point the tooltip is anchored to.
 * @csspart reading - The reading the keys rest on, named with the reading in words, which the plot names with `aria-activedescendant` so a screen reader's focus follows the keys. One pixel square, placed at the reading, so a screen magnifier follows it.
 * @csspart strip - The grid of cells, which takes focus to be read by key.
 * @csspart tooltip-anchor - The `Tooltip` element itself.
 * @csspart tooltip-arrow - The bubble's point, forwarded from `Tooltip`.
 * @csspart tooltip-arrow-bottom - The point while the bubble is below the reading, on its top edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-left - The point while the bubble is left of the reading, on its right edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-right - The point while the bubble is right of the reading, on its left edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-top - The point while the bubble is above the reading, on its bottom edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-cell - One column's name and value inside the tooltip.
 * @csspart tooltip-cell-current - The cell the series keys rest on, in the charts whose readings hold several series. A strip draws one, so it is never set here.
 * @csspart tooltip-label - The reading's own name inside the tooltip.
 * @csspart tooltip-name - A column's name inside the tooltip.
 * @csspart tooltip-surface - The bubble, forwarded from `Tooltip`.
 * @csspart tooltip-surface-bottom - The bubble while it is below the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-left - The bubble while it is left of the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-right - The bubble while it is right of the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-top - The bubble while it is above the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-value - A column's value inside the tooltip.
 *
 * @cssproperty --chart-glide-duration - How long the tooltip takes to glide from one cell to the next, along `--helix-easing-decelerate`, as the pointer or the keys move. Defaults to `--helix-duration-fast`. `0s` places it at once, and under reduced motion it moves at once, whatever it says. It is placed where its reading is when a reading is shown from none. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-move-duration - How long a mark takes to move to a new reading. Defaults to `--helix-duration-normal`. `0s` moves nothing, and under reduced motion nothing moves, whatever it says. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-move-easing - The curve a mark moves to a new reading along. Defaults to `--helix-easing-decelerate`. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --heatmap-cell-height - How tall a cell is. One row of tall, narrow cells looks like a status page.
 * @cssproperty --heatmap-cell-inline-size - How wide a cell is. The strip fits as many as the container allows.
 * @cssproperty --heatmap-cell-radius - How far a cell's corners are rounded.
 * @cssproperty --heatmap-cell-size - The size of a cell on both axes, used where neither axis has its own size set.
 * @cssproperty --heatmap-gap - Space between cells. Zero draws one continuous field.
 * @cssproperty --heatmap-selected-color - The color of the ring on a selected cell, under `selection-mode`.
 * @cssproperty --heatmap-selected-width - How thick the ring on a selected cell is.
 * @cssproperty --heatmap-tone-1 - The weakest step of the magnitude ramp, used by `tones="1 …"`.
 * @cssproperty --heatmap-tone-2 - The second step of the magnitude ramp.
 * @cssproperty --heatmap-tone-3 - The third step of the magnitude ramp.
 * @cssproperty --heatmap-tone-4 - The fourth step of the magnitude ramp.
 * @cssproperty --heatmap-tone-5 - The strongest step of the magnitude ramp.
 * @cssproperty --heatmap-tone-accent - The color of the `accent` tone.
 * @cssproperty --heatmap-tone-danger - The color of the `danger` tone.
 * @cssproperty --heatmap-tone-info - The color of the `info` tone.
 * @cssproperty --heatmap-tone-muted - The color of the `muted` tone: a quiet background, for a bucket that means nothing happened.
 * @cssproperty --heatmap-tone-primary - The color of the `primary` tone.
 * @cssproperty --heatmap-tone-success - The color of the `success` tone, named in `tones` or in `data-tone`.
 * @cssproperty --heatmap-tone-warning - The color of the `warning` tone.
 */
@customElement('helix-heatmap')
export class HelixHeatmap extends HelixHeadlessHeatmap {
  static override tier = 'helix-'

  static override styles: CSSResultGroup = [motionStyles, styles, sonifyStyles, statusMarkStyles]

  /**
   * How strongly the cells are drawn, as on every chart.
   *
   * `outlined` is a cell as its edge in its tone over a fill faded toward the
   * page, and `subtle` a faint wash of the tone under the same edge. Absent is
   * the filled cell, per the rule that a reflected property takes no default,
   * and `solid` writes it out.
   *
   * It composes with `material`: emphasis decides what is drawn, and material
   * how much of it comes through. The ring on the cell the keys rest on keeps
   * its own ink.
   */
  @property({ reflect: true })
  emphasis?: 'outlined' | 'solid' | 'subtle'

  /**
   * How much of each mark comes through, as on every chart: `glass` admits the
   * most of what is behind it, `frosted` less, and absent is opaque. The
   * strength is the theme's, scaled by `--helix-material-opacity`.
   *
   * `clear` admits the most of all, `--helix-material-clear-opacity` of each
   * mark, for a chart drawn over a photo or a video.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'

  /**
   * The starting estimate of the gap this stylesheet draws, used until the
   * strip is measured.
   *
   * **Not a contract.** `fits()` reads the strip back rather than being told a
   * cell size by hand, so nothing has to be kept in step and
   * `--heatmap-cell-inline-size` on its own is enough. Told by hand, these sat
   * at the base tier's 8 and 2 against a sheet drawing 12 and 4, and the
   * arithmetic believed a cell cost 10 pixels where it cost 16: a ninety day
   * strip drew 940 pixels of cells into a 592 pixel box while `visible`
   * reported 59.
   *
   * These two remain because a measurement arrives one frame after the first
   * paint, and a first paint from numbers that match the sheet is one that does
   * not move.
   */
  override gap = 4

  /**
   * The starting estimate of the cell width this stylesheet draws, for the
   * same reason as `gap`. `0.75rem` at the root font size.
   */
  override minCell = 12
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-heatmap': HelixHeatmap
  }
}
