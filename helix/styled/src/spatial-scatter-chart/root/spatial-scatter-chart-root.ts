import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessSpatialScatterChart } from '@fusion.dev/helix-headless/spatial-scatter-chart'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as seriesStyles } from '../../shared/chart/series.css.js'
import { styles as sonifyStyles } from '../../shared/chart/sonify.css.js'
import { styles as spatialStyles } from '../../shared/chart/spatial.css.js'
import { styles as statusMarkStyles } from '../../shared/chart/status-mark.css.js'
import { styles as tooltipStyles } from '../../shared/chart/tooltip.css.js'
import { styles } from './spatial-scatter-chart-root.css.js'
import '../../tooltip/index.js'

/**
 * @summary A chart that plots each row as a point in three dimensions, for data with three measures.
 *
 * @description
 * The chart draws the points in 3D in SVG, and `@fusion.dev/helix-plot` can
 * draw them with three.js. Each group takes a series color from the theme, as
 * every chart's series does, in both drawings.
 *
 * @since 0.190.0
 * @status experimental
 * @category charts
 * @groups charts
 * @use Three measures for each row, such as customers by age, spend, and visits.
 * @instead scatter-chart - Two measures for each row, such as page weight and load time.
 * @instead spatial-surface-chart - A measure that varies over a grid of two others.
 * @anatomy grid
 * @anatomy point
 * @anatomy tick
 * @anatomy axis-name
 * @practice Put the measures read across, up, and in depth in the first three numeric columns, in that order. - The chart takes them by their place in the table.
 * @practice {with-drop-lines} Set `drop-lines` where a point's place across and in depth matters. - Each line ends on the floor's grid, where both are read.
 * @documentation https://fusion.dev/design/components/spatial-scatter-chart
 *
 * @cssproperty --spatial-scatter-chart-block-size - How tall the plot is. By default, as tall as it is wide and 26em at most.
 * @cssproperty --spatial-scatter-chart-move-duration - How long the points take to move to a new table's readings. Defaults to `--helix-duration-normal`. `0ms` draws a new table at once.
 * @cssproperty --spatial-scatter-chart-move-easing - The curve the points move to new readings along. Defaults to `--helix-easing-decelerate`, so a point slows as it arrives and never passes its reading.
 */
@customElement('helix-spatial-scatter-chart')
export class HelixSpatialScatterChart extends HelixHeadlessSpatialScatterChart {
  /**
   * How strongly the points are drawn, as on every chart.
   *
   * `outlined` is a point as a ring in its group's color over a dot faded
   * toward the page, and `subtle` the same ring over a faint dot. Absent is
   * the filled dot, per the rule that a reflected property takes no default,
   * and `solid` writes it out. A renderer draws the points the same way.
   *
   * It composes with `material`: emphasis decides what is drawn, and material
   * how much of it comes through. The ring on the point the keys rest on keeps
   * its own ink.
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
    'helix-spatial-scatter-chart': HelixSpatialScatterChart
  }
}
