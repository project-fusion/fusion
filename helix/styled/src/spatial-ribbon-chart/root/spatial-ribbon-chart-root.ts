import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessSpatialRibbonChart } from '@fusion.dev/helix-headless/spatial-ribbon-chart'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as seriesStyles } from '../../shared/chart/series.css.js'
import { styles as sonifyStyles } from '../../shared/chart/sonify.css.js'
import { styles as spatialStyles } from '../../shared/chart/spatial.css.js'
import { styles as statusMarkStyles } from '../../shared/chart/status-mark.css.js'
import { styles as tooltipStyles } from '../../shared/chart/tooltip.css.js'
import { styles } from './spatial-ribbon-chart-root.css.js'
import '../../tooltip/index.js'

/**
 * @summary A chart that draws each series as a ribbon in three dimensions, its top following the values, for several series over one set of places.
 *
 * @description
 * Each series takes a series color from the theme, as every chart's series
 * does, and each face of a ribbon is that color darkened by how far it turns
 * from the light. The chart draws the ribbons in 3D in SVG, and
 * `@fusion.dev/helix-plot` can draw them with three.js.
 *
 * @since 0.199.0
 * @status experimental
 * @category charts
 * @groups charts
 * @use Several series over one set of places that would tangle as lines, such as latency by region.
 * @instead line-chart - Series over time that you read against one scale.
 * @instead spatial-surface-chart - A measure that varies over two others, such as load by day and hour.
 * @anatomy grid
 * @anatomy ribbon
 * @anatomy tick
 * @practice Put the series with the lowest values in the first numeric column. - The first ribbon stands in front, where a tall one hides those behind it.
 * @documentation https://fusion.dev/design/components/spatial-ribbon-chart
 *
 * @cssproperty --spatial-ribbon-chart-block-size - How tall the plot is. By default, as tall as it is wide and 26em at most.
 * @cssproperty --spatial-ribbon-chart-move-duration - How long the ribbons take to move to a new table's readings. Defaults to `--helix-duration-normal`. `0ms` draws a new table at once.
 * @cssproperty --spatial-ribbon-chart-move-easing - The curve the ribbons move to new readings along. Defaults to `--helix-easing-decelerate`, so a ribbon slows as it arrives and never passes its reading.
 */
@customElement('helix-spatial-ribbon-chart')
export class HelixSpatialRibbonChart extends HelixHeadlessSpatialRibbonChart {
  /**
   * How strongly the ribbons are drawn, as on every chart.
   *
   * `outlined` is a ribbon as its edges in its series' color over faces
   * faded toward the page, and `subtle` the same edges over a faint wash,
   * which shows the ribbons behind it. Absent is the filled ribbon, per the
   * rule that a reflected property takes no default, and `solid` writes it
   * out. A renderer draws the ribbons the same way.
   *
   * It composes with `material`: emphasis decides what is drawn, and material
   * how much of it comes through. The ring on the reading the keys rest on
   * keeps its own ink.
   */
  @property({ reflect: true })
  emphasis?: 'outlined' | 'solid' | 'subtle'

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
    'helix-spatial-ribbon-chart': HelixSpatialRibbonChart
  }
}
