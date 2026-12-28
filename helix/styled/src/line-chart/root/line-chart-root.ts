import {
  type AxisPlaces,
  customElement,
  PLOT_WIDTH,
  reducedMotion,
  rowLabels,
} from '@fusion.dev/helix-core'
import { HelixHeadlessLineChart } from '@fusion.dev/helix-headless/line-chart'
import type { CSSResultGroup, PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as axisTitleStyles } from '../../shared/chart/axis-titles.css.js'
import { styles as motionStyles } from '../../shared/chart/motion.css.js'
import { styles as referenceStyles } from '../../shared/chart/references.css.js'
import { styles as rescaleStyles } from '../../shared/chart/rescale.css.js'
import { styles as seriesStyles } from '../../shared/chart/series.css.js'
import { styles as sonifyStyles } from '../../shared/chart/sonify.css.js'
import { styles as statusStyles } from '../../shared/chart/status.css.js'
import { styles as statusMarkStyles } from '../../shared/chart/status-mark.css.js'
import { styles as terminusStyles } from '../../shared/chart/terminus.css.js'
import { styles as tooltipStyles } from '../../shared/chart/tooltip.css.js'
import { styles } from './line-chart-root.css.js'
import '../../tooltip/index.js'

/**
 * @summary A chart that draws series over time as lines, read from a table.
 *
 * @description
 * The lines take the series palette in order. A chart of one series uses series
 * one, a chart of four uses the first four, and a legend beside it maps the
 * same twenty-four.
 *
 * The stroke width stays the same at any size. The drawing uses
 * `preserveAspectRatio="none"` to fill a narrow card or a wide panel, and
 * `vector-effect: non-scaling-stroke` keeps the line from turning hairline in
 * one and heavy in the other. That applies to strokes only: a circle in the
 * stretched drawing becomes an ellipse, so nothing inside the drawing marks a
 * reading.
 *
 * `terminus` marks the last reading of each series with an HTML element placed
 * over the plot by percentage, so it keeps its shape at any width. It is on by
 * default, as a dot, because the far edge is where you look for the current
 * value.
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @groups charts
 * @aliases Time Series, Trend Chart, Multi-line Chart
 * @use Series over time, such as sessions a month, read against a scale.
 * @instead area-chart - Parts that add up to a total over time.
 * @instead sparkline - The shape of a series beside its number, with no axes.
 * @instead scatter-chart - Two measures against each other, with one point per row.
 * @anatomy axis
 * @anatomy gridline
 * @anatomy line
 * @anatomy terminus
 * @anatomy labels
 * @practice Set `zero` where the distance from zero is the point. - The scale covers the range of the data, since zero would flatten a series that moves between 980 and 1020.
 * @practice Point `for` at a table on the page, and set `data` only where there is none. - A table reads before any script runs.
 * @documentation https://fusion.dev/design/components/line-chart
 *
 * @cssproperty --chart-glide-duration - How long the guide, the band, and the tooltip take to glide from one reading to the next, along `--helix-easing-decelerate`, as the pointer or the keys move. Defaults to `--helix-duration-fast`. `0s` places them at once, and under reduced motion they move at once, whatever it says. They are placed where their reading is when a reading is shown from none. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-move-duration - How long a mark takes to move to a new reading. Defaults to `--helix-duration-normal`. `0s` moves nothing, and under reduced motion nothing moves, whatever it says. The line drawing on and the wash fading in as the chart arrives take 1.6 times as long. A series a legend hides fades out over the same time, and the value axis and its rules move to the new scale with the marks. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-move-easing - The curve a mark moves to a new reading along. Defaults to `--helix-easing-decelerate`, and to `--helix-easing-standard` for a window of readings sliding along. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-stroke - Thickness of a series drawn as a line. Line Chart, Area Chart's top edge, and Bar Chart's `lines` all read this one property. Each family's own width property overrides it.
 *   family, Area Chart's top edge and Bar Chart's `lines`, since the three read one shared
 *   rule. Each family's own width hook overrides it.
 * @cssproperty --chart-terminus-hole - Fill for the middle of a `ring` terminus, which is otherwise open. Line Chart and Sparkline share this property.
 * @cssproperty --chart-terminus-size - Size of the mark on each series' last reading. Line Chart and Sparkline share this property.
 * @cssproperty --line-chart-area-opacity - How much of a line's color its wash takes.
 * @cssproperty --line-chart-band-color - Color of the band around the reading under the pointer.
 * @cssproperty --line-chart-block-size - Height of the drawing. 12em by default, whatever the width, so give a chart that fills a wide page more.
 * @cssproperty --line-chart-dash - The dash pattern of a series `dashed` names, as `stroke-dasharray` takes it.
 * @cssproperty --line-chart-gap - Space between the drawing and its labels.
 * @cssproperty --line-chart-gridline-color - Color of the rules drawn across the plot.
 * @cssproperty --line-chart-marker-ring-color - Color of the ring round the mark on a reading, which matches the page. Change it when the chart sits on another surface.
 * @cssproperty --line-chart-marker-size - Size of the mark on a reading, under `markers`.
 * @cssproperty --line-chart-width - Thickness of a line. Overrides `--chart-stroke`.
 */
@customElement('helix-line-chart')
export class HelixLineChart extends HelixHeadlessLineChart {
  /**
   * The tag prefix for child elements. Set to the styled tier, so the chart
   * renders the styled tooltip.
   *
   * `tag()` builds a child's tag name from this prefix, and the base declares
   * `helix-headless-`. Every other styled component that renders a child
   * overrides it; the three charts that draw a tooltip did not, so a
   * `helix-bar-chart` on a page put a `helix-headless-tooltip` in its shadow
   * root: the behavior with none of the surface. What showed was the browser's
   * own popover defaults, a white 1.5px border, square corners, `0.25em` of
   * padding and the page's font size, which is why the reading bubble looked
   * like no other tooltip on the site.
   *
   * Measured before the fix: the chart's bubble computed
   * `border: 1.5px solid rgb(255, 255, 255)`, `border-radius: 0px`,
   * `padding: 3.5px`, `font-size: 14px`. The masthead's, a `helix-tooltip`,
   * had the component's own `none`, `radii-sm`, `2xs xs` and `text-xs`.
   */
  static override tier = 'helix-'

  /**
   * How strongly the lines and their washes are drawn.
   *
   * `subtle` mixes each series toward the page, so a chart that is context stays
   * legible without competing. Toward the page rather than translucent, because a
   * translucent line takes its color from whatever it crosses, which on a chart
   * with several is the whole risk.
   *
   * `outlined` thins the wash and leaves the line at full weight, so the boundary
   * carries the reading, which is the trade `BarChart` makes on a column. `solid`
   * takes the wash to full strength and the fill carries it instead.
   *
   * **`outlined` is not `area` said twice**, which is the confusion to hold off:
   * `area` decides whether a wash is drawn at all, which is structural and
   * belongs to the tier below, and emphasis decides which of the two marks is
   * carrying the reading. Both ends of emphasis need a wash present and neither
   * can summon one.
   *
   * `ghost` would be a chart with no lines.
   */
  @property({ reflect: true })
  emphasis?: 'outlined' | 'solid' | 'subtle'

  /**
   * How translucent the lines are, as a material: `glass` or `frosted`.
   *
   * `glass` lets the gridlines read through them, which is what translucency is
   * for on a chart rather than decoration.
   *
   * On the lines and not the wash: the wash is already scaled by
   * `--helix-material-opacity` whatever this says, being a wash by nature, and
   * scaling it twice would compound the policy against itself.
   *
   * **This paints a mark rather than a ground, and the axis still reads the
   * same way.** On a surface the points are how much of the page shows through;
   * on a series they are how much ink the mark has, and the order is the same:
   * `glass` admits most, `frosted` admits less, absent is opaque. The two
   * strengths, 0.72 and 0.8, are `--helix-material-glass-opacity` and
   * `--helix-material-frosted-opacity`, which every glass surface reads, so a
   * chart and a card mean the same thing by the word.
   *
   * **`transparent` is where this one stops.** A mark with no ink is not a
   * material choice, it is an absent series, and a chart says that by not
   * having the datum rather than by painting it invisibly.
   *
   * `clear` admits the most of all, `--helix-material-clear-opacity` of each
   * mark, for a chart drawn over a photo or a video.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'

  static override styles: CSSResultGroup = [
    axisTitleStyles,
    motionStyles,
    referenceStyles,
    rescaleStyles,
    seriesStyles,
    statusStyles,
    tooltipStyles,
    terminusStyles,
    styles,
    sonifyStyles,
    statusMarkStyles,
  ]

  /** The readings' names at the last render, to tell a window that moved along from new data. */
  private namesBefore: string[] | undefined

  /** The headless tier's own, which it keeps out of its published types. */
  declare private readonly axisPlaces: AxisPlaces

  /** Where the readings stood at the last render, which the slide starts from. */
  private placesBefore: AxisPlaces | undefined

  /**
   * **A window of readings that moves along slides.** Where the new readings
   * are the old ones less the first one, two or three, with as many new ones
   * after, as a live feed's are, the line is drawn where it now belongs and
   * slid there from one step per reading to the right, so it moves along
   * the time axis as the feed does. Its points do not each travel up or down
   * to the next reading's height, which is what a change of shape draws, and
   * which is what any other change still draws.
   */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed)
    const names = rowLabels(this.sourceRows)
    const before = this.namesBefore
    this.namesBefore = names
    const stood = this.placesBefore
    const places = this.axisPlaces
    this.placesBefore = places
    if (
      !before ||
      !stood ||
      before.length !== names.length ||
      names.length < 3 ||
      reducedMotion()
    ) {
      return
    }
    let moved = 0
    for (let by = 1; by <= Math.min(3, names.length - 2) && moved === 0; by += 1) {
      if (before.slice(by).every((name, at) => names[at] === name)) {
        moved = by
      }
    }
    if (moved === 0) {
      return
    }
    /* By as far as the readings kept have moved. Under `category-scale="time"`
       a new gap can stretch or squeeze the axis, and then they have not moved
       as one and there is no slide that is true. */
    const shift = stood.center(moved) - places.center(0)
    for (let at = 1; at + moved < names.length; at += 1) {
      if (Math.abs(stood.center(at + moved) - places.center(at) - shift) > 0.5) {
        return
      }
    }
    /* Timed by `--chart-move-duration` and `--chart-move-easing` where the
       page sets them. Where the page sets no curve, the slide keeps
       `--helix-easing-standard`. Reduced motion is answered above, so a
       duration the page sets does not bring the slide back. */
    const style = getComputedStyle(this)
    const written =
      style.getPropertyValue('--chart-move-duration').trim() ||
      style.getPropertyValue('--helix-duration-normal').trim()
    const amount = Number.parseFloat(written)
    const duration = written.endsWith('ms') ? amount : amount * 1000
    if (!(duration >= 1)) {
      return
    }
    const easing =
      style.getPropertyValue('--chart-move-easing').trim() ||
      style.getPropertyValue('--helix-easing-standard').trim() ||
      'ease'
    for (const one of this.renderRoot.querySelectorAll<SVGElement>(
      '[part~="line"], [part="area"], [part~="marker"], [part="marker-ring"]',
    )) {
      /* The shape is the new one at once: a change of `d` would otherwise
         run its own transition under the slide. */
      one.style.transition = 'none'
      const slide = one.animate?.(
        [{ transform: `translateX(${(shift / 100) * PLOT_WIDTH}px)` }, { transform: 'none' }],
        { duration, easing },
      )
      const done = (): void => {
        one.style.removeProperty('transition')
      }
      if (slide) {
        void slide.finished.then(done, done)
      } else {
        done()
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-line-chart': HelixLineChart
  }
}
