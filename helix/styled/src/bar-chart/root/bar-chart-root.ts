import { customElement, listsSeries, seriesIndex, seriesNames } from '@fusion.dev/helix-core'
import { HelixHeadlessBarChart } from '@fusion.dev/helix-headless/bar-chart'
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
import { styles as tooltipStyles } from '../../shared/chart/tooltip.css.js'
import { styles } from './bar-chart-root.css.js'
import '../../tooltip/index.js'

/**
 * @summary A chart that draws a table's categories as columns.
 *
 * @description
 * The columns take the series palette in order, so a chart with one series uses
 * the first color and a chart with four uses the first four. Only the end away
 * from the baseline is rounded, so each column sits flat on the rule it is
 * measured from.
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @groups charts
 * @aliases Column Chart, Categorical Chart
 * @use A comparison across categories, such as revenue by quarter or signups by channel.
 * @instead line-chart - A trend over many points in time.
 * @instead donut-chart - Parts of one whole, such as sessions by source.
 * @instead spatial-bar-chart - Values over two sets of categories, drawn in three dimensions.
 * @anatomy axis
 * @anatomy gridline
 * @anatomy bar
 * @anatomy labels
 * @practice Point `for` at a table on the page, and set `data` only where there is none. - A table reads before any script runs.
 * @practice Write the number to plot in a cell's `data-value` where the cell shows it as text, such as $128k. - The bar takes that number, and the table keeps the text.
 * @documentation https://fusion.dev/design/components/bar-chart
 *
 * @cssproperty --bar-chart-band-color - Fill of the category band under the pointer.
 * @cssproperty --bar-chart-bar-max-size - How thick a column grows at most, where a wide chart has few categories. 7.5rem by default.
 * @cssproperty --bar-chart-bar-radius - Corner radius at the far end of a column.
 * @cssproperty --bar-chart-bar-stroke - Width of the edge an `outlined` or `subtle`
 *   column is drawn with.
 * @cssproperty --bar-chart-block-size - Height of the drawing. 12em by default, whatever the width, so give a chart that fills a wide page more.
 * @cssproperty --bar-chart-gap - Space between the drawing and its labels.
 * @cssproperty --bar-chart-gridline-color - Color of the gridlines drawn across the plot.
 * @cssproperty --bar-chart-line-color - Color of a `lines` series. Overrides its series color.
 * @cssproperty --bar-chart-line-width - Thickness of a `lines` series. Overrides `--chart-stroke`.
 * @cssproperty --chart-glide-duration - How long the band and the tooltip take to glide from one category to the next, along `--helix-easing-decelerate`, as the pointer or the keys move. Defaults to `--helix-duration-fast`. `0s` places them at once, and under reduced motion they move at once, whatever it says. They are placed where their reading is when a reading is shown from none. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-move-duration - How long a mark takes to move to a new reading. Defaults to `--helix-duration-normal`. `0s` moves nothing, and under reduced motion nothing moves, whatever it says. A series a legend hides fades out over the same time, and the value axis and its rules move to the new scale with the marks. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-move-easing - The curve a mark moves to a new reading along. Defaults to `--helix-easing-decelerate`. Bar Chart, Line Chart, Area Chart, Donut Chart, Scatter Chart, Sparkline, and Heatmap share this property.
 * @cssproperty --chart-stroke - Thickness of a `lines` series. Bar Chart, Line Chart, and the top edge of Area Chart share this property. `--bar-chart-line-width` overrides it here.
 */
@customElement('helix-bar-chart')
export class HelixBarChart extends HelixHeadlessBarChart {
  /**
   * **The styled tier, so the chart renders the styled tooltip.**
   *
   * `tag()` builds a child's tag name from this prefix, and the base declares
   * `helix-headless-`. Without this override the chart puts a
   * `helix-headless-tooltip` in its shadow root: the behavior with none of the
   * surface, so the reading bubble falls back to the browser's popover defaults,
   * a white 1.5px border, square corners, `0.25em` of padding and the page's
   * font size, and looks like no other tooltip on the site.
   */
  static override tier = 'helix-'

  /**
   * How strongly the columns are drawn.
   *
   * The chart's treatment, which every series takes unless `outlined` or
   * `subtle` names it. `outlined` is a faded mark with its edge, `subtle` a wash
   * of the series color with that edge on it, and absent is the filled column,
   * per the rule that a reflected property takes no default.
   *
   * `solid` is that filled column written out. It matches no rule in the sheet
   * and lands on the base one, which is what the resting value of every axis in
   * the registry does, and it is worth having so a consumer switching a chart
   * between treatments has a word for the one it started at rather than having
   * to remove the attribute.
   *
   * **It composes with `material` rather than competing with it.** Emphasis
   * decides what is drawn and material decides how much of it comes through, so
   * `glass` thins whatever emphasis put there: the fill on a solid column, the
   * stroke on an outlined one. Without that the corner is inert, `glass` setting
   * a fill opacity on a mark whose fill is `none`, and a combination that
   * silently does nothing is the worst shape this can take.
   */
  @property({ reflect: true })
  emphasis?: 'outlined' | 'solid' | 'subtle'

  /**
   * The names of the series drawn in glass.
   *
   * Matched the way `outlined` is, against the column headings the table gives.
   *
   * **Per series for the reason `emphasis` is.** A
   * chart-wide material puts every column in the same substance, which is right
   * when the whole chart is joining the page's language and wrong the moment one
   * series is a different kind of fact from the others. The two axes take the
   * same shape because they answer the same question about the same thing: what
   * is *this series* made of, and how much ink does *this series* claim.
   */
  @property()
  glass?: string

  /**
   * The material the columns are drawn in. Leave it unset for solid columns, or
   * set `glass` or `frosted`.
   *
   * **A third axis on the chart, not on the bar.** A bar is a mark inside a
   * drawing and nobody writes markup for one; the chart is what a consumer
   * addresses, so the choice belongs here and reaches every column at once.
   *
   * `glass` lets the gridlines read through the columns, which is what puts a
   * chart in the same language as a glass header rather than leaving it the one
   * opaque slab on the page.
   *
   * **`gradient` belongs to `wash` and never here (#156).** The two set
   * different properties, `fill-opacity` against `fill`, and a chart forced into
   * both renders as a translucent gradient that is distinct from either: one
   * enum holding two independent things.
   *
   * Absent is solid, per the rule that a reflected property takes no default,
   * so the stylesheet describes only the departure. The strength is the
   * theme's: `glass` scales with `--helix-material-opacity`, so a language that
   * is more see-through everywhere is more see-through here.
   *
   * Styled rather than headless, because what a bar is filled with is a
   * treatment and this tier is where treatments live. The gradient it points at
   * is drawn below, which is an element and therefore that tier's business.
   *
   * **This paints a mark rather than a ground, and the axis still reads the
   * same way.** On a surface the points are how much of the page shows through;
   * on a series they are how much ink the mark has, and the order is the same:
   * `glass` admits most, `frosted` admits less, absent is opaque. The two
   * factors, 0.72 and 0.8, are the tokens a glass and a frosted surface read,
   * `material-glass-opacity` and `material-frosted-opacity`, so a chart and a
   * card mean the same thing by the word.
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

  /**
   * The names of the series drawn as an outline.
   *
   * Separated by whitespace or commas and matched against the column headings
   * the table gives, the way `lines` and `secondary` are, so a chart says
   * `outlined="Forecast"` rather than counting columns. Names because they are
   * what the table already carries and what the legend already shows.
   *
   * All five read one splitter, `seriesNames` in `core`, because the sentence
   * above was true of the matching and false of the splitting: these three took
   * a comma and those two did not, so `lines="Gateway, Billing"` drew no line
   * and said nothing.
   *
   * **The case this exists for is a series that is not a measurement.** A
   * forecast, a target, a budget: something drawn on the same axis as the
   * others and not the same kind of fact, which an outline says without a
   * second legend or a note under the chart.
   *
   * Per series and not per bar, because a bar is a mark inside a drawing and
   * nobody writes markup for one, which is the same reason `material` sits on
   * the chart.
   */
  @property()
  outlined?: string

  /**
   * The names of the series drawn as a wash of their color.
   *
   * Matched as `outlined` is.
   */
  @property()
  subtle?: string

  /**
   * How a column's fill is distributed across it.
   *
   * `gradient` fades each column toward its base, into the wash the headless
   * tier draws whether or not anything points at it.
   *
   * **A chart-domain axis and deliberately not a library one.** It lives on this
   * family alone, and here it is a way of encoding data rather than a way of
   * expressing a theme: promoted to the registry it would put an attribute on
   * every component in the library and mean something on one. `wash` because
   * that is what the tier below already calls it, in `--chart-bar-wash` and in
   * the `bar-wash-start` and `bar-wash-end` stops.
   */
  @property({ reflect: true })
  wash?: 'gradient'

  /**
   * Marks each column with the treatments its series asked for.
   *
   * **Stamped after render rather than rendered, because the tier that draws
   * the columns is the one that must not know about treatments.** The headless
   * tier already writes `data-series` on every column, a rect or a path of
   * them, so a stylesheet can color it; this reads the same mark, resolves the names against the series the
   * table gave, and writes `data-emphasis` beside it. The stylesheet does the
   * rest, so nothing about painting crosses the tier boundary.
   *
   * The mark is the palette slot rather than the series ordinal, so past the
   * palette's width two series share one. They share a color there too, which
   * is the same limit arriving in a second place rather than a new one.
   */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed)

    const slots = (list?: string): Set<number> =>
      new Set(
        seriesNames(list).flatMap((name) => {
          const at = this.series.findIndex((one) => listsSeries(new Set([name]), one))
          return at < 0 ? [] : [seriesIndex(at)]
        }),
      )

    /* Written only where it differs, because this runs on every move of the
       pointer and a write of the same value still asks the browser to style
       the column again. */
    const mark = (bar: SVGElement, name: string, value: string | undefined): void => {
      if (bar.getAttribute(`data-${name}`) === (value || null)) {
        return
      }
      if (value) {
        bar.setAttribute(`data-${name}`, value)
      } else {
        bar.removeAttribute(`data-${name}`)
      }
    }

    const outlined = slots(this.outlined)
    const subtle = slots(this.subtle)
    const glass = slots(this.glass)
    for (const bar of this.renderRoot.querySelectorAll<SVGElement>('[part~="bar"]')) {
      const at = Number(bar.dataset.series)
      mark(bar, 'emphasis', outlined.has(at) ? 'outlined' : subtle.has(at) ? 'subtle' : undefined)
      mark(bar, 'material', glass.has(at) ? 'glass' : undefined)
    }
  }

  static override styles: CSSResultGroup = [
    axisTitleStyles,
    motionStyles,
    referenceStyles,
    rescaleStyles,
    seriesStyles,
    statusStyles,
    tooltipStyles,
    styles,
    sonifyStyles,
    statusMarkStyles,
  ]
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-bar-chart': HelixBarChart
  }
}
