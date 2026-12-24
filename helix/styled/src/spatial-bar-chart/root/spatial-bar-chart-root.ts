import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessSpatialBarChart } from '@fusion.dev/helix-headless/spatial-bar-chart'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as seriesStyles } from '../../shared/chart/series.css.js'
import { styles as sonifyStyles } from '../../shared/chart/sonify.css.js'
import { styles as spatialStyles } from '../../shared/chart/spatial.css.js'
import { styles as statusMarkStyles } from '../../shared/chart/status-mark.css.js'
import { styles as tooltipStyles } from '../../shared/chart/tooltip.css.js'
import { styles } from './spatial-bar-chart-root.css.js'
import '../../tooltip/index.js'

/**
 * @summary A bar chart drawn in three dimensions, each bar a block as tall as its value, for categories in one or more series.
 *
 * @description
 * Each series takes a series color from the theme, as every chart's series
 * does, and each face of a bar is that color darkened by how far it turns
 * from the light. The chart draws the bars in 3D in SVG, and
 * `@fusion.dev/helix-plot` can draw them with three.js.
 *
 * @since 0.199.0
 * @status experimental
 * @category charts
 * @groups charts
 * @use Values over two sets of categories, such as signups by region and quarter.
 * @instead bar-chart - Values over one set of categories, read against a scale.
 * @instead spatial-heatmap - A count for each day over weeks, such as commits.
 * @anatomy grid
 * @anatomy bar
 * @anatomy tick
 * @practice {stacked} Set `stacked` where the series are parts of one total. - Each category is then one column, and no series stands behind another.
 * @documentation https://fusion.dev/design/components/spatial-bar-chart
 *
 * @cssproperty --spatial-bar-chart-bar-size - How wide each bar of a `row` or a `diagonal` stands on the page, whatever the number of bars: the row is as long as its bars make it, centered in the plot, and the tallest bar stands as high as the plot has room for, and no taller than the row is long and a quarter again, so one bar stands as a block. `fits` says how many bars the plot holds. Unset, the row fills the plot's width.
 * @cssproperty --spatial-bar-chart-block-size - How tall the plot is. By default, as tall as it is wide and 26em at most.
 * @cssproperty --spatial-bar-chart-move-duration - How long the bars take to move to a new table's readings. Defaults to `--helix-duration-normal`. `0ms` draws a new table at once.
 * @cssproperty --spatial-bar-chart-move-easing - The curve the bars move to new readings along. Defaults to `--helix-easing-decelerate`, so a bar slows as it arrives and never passes its value.
 */
@customElement('helix-spatial-bar-chart')
export class HelixSpatialBarChart extends HelixHeadlessSpatialBarChart {
  /**
   * How strongly the bars are drawn, as on every chart.
   *
   * `outlined` is a bar as its edges in its series' color over faces faded
   * toward the page, and `subtle` the same edges over a faint wash, which
   * shows the bars behind it. Absent is the filled bar, per the rule that a
   * reflected property takes no default, and `solid` writes it out. A
   * renderer draws the bars the same way.
   *
   * **`muted` draws every bar in the neutral ink**, so the one bar whose cell
   * names a tone, such as `data-tone="primary"`, is the bar in color, with a
   * soft glow in its tone: one reading lit among the others, such as today
   * among a week. Each top takes the most ink and each side less, as a
   * colored bar's faces do. A renderer draws the neutral bars and the toned
   * one, without the glow.
   *
   * It composes with `material`: emphasis decides what is drawn, and material
   * how much of it comes through. The outline on the bar the keys rest on
   * keeps its own ink.
   */
  @property({ reflect: true })
  emphasis?: 'muted' | 'outlined' | 'solid' | 'subtle'

  static override tier = 'helix-'

  static override styles: CSSResultGroup = [
    spatialStyles,
    seriesStyles,
    tooltipStyles,
    styles,
    sonifyStyles,
    statusMarkStyles,
  ]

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
   * What the plot stands on. `plain`, the default, draws nothing behind it, as a
   * flat chart does, so a Card or the page is its ground. `filled` draws the
   * `surface-filled` ground every family takes. `no-box` is a separate choice:
   * it removes the box, grid, numbers, and names.
   */
  @property({ reflect: true })
  separation?: 'filled' | 'plain'
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-spatial-bar-chart': HelixSpatialBarChart
  }
}
