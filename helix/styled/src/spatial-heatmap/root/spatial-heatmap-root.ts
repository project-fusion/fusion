import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessSpatialHeatmap } from '@fusion.dev/helix-headless/spatial-heatmap'
import type { CSSResultGroup } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as sonifyStyles } from '../../shared/chart/sonify.css.js'
import { styles as statusMarkStyles } from '../../shared/chart/status-mark.css.js'
import { styles as tooltipStyles } from '../../shared/chart/tooltip.css.js'
import { styles } from './spatial-heatmap-root.css.js'
import '../../tooltip/index.js'

/**
 * @summary A heatmap drawn as a relief, where each reading stands as tall as its value.
 *
 * @description
 * Each reading is a prism. The top face takes the cell's tone, and the two
 * sides are the same tone, shaded darker, so the whole relief follows your
 * theme's colors. The chart draws the relief in SVG, and
 * `@fusion.dev/helix-plot` can draw it with three.js.
 *
 * `tones="1 2 3 4 5"` uses the same five-step ramp as `Heatmap`, so the tone
 * and the height both show the value. Set `--spatial-heatmap-cell-size` to
 * change how large a cell may grow.
 *
 * @since 0.190.0
 * @status experimental
 * @category charts
 * @groups charts
 * @use Counts for each day over weeks, drawn as a relief, such as a year of commits.
 * @instead heatmap - A strip of readings you scan, such as uptime.
 * @instead spatial-bar-chart - Values over two sets of categories, such as signups by region and quarter.
 * @anatomy cell
 * @anatomy base
 * @anatomy start?
 * @anatomy end?
 * @practice Name the oldest and the newest date in the `start` and `end` slots. - They are the only names the relief draws.
 * @documentation https://fusion.dev/design/components/spatial-heatmap
 *
 * @cssproperty --spatial-heatmap-cell-size - The largest a cell grows, along its edge. The strip is never wider than its box, and draws smaller cells to fit.
 * @cssproperty --spatial-heatmap-left-shade - How much less light the left face is than the top, as a step of OKLCH lightness from 0 to 1. 0.07 by default.
 * @cssproperty --spatial-heatmap-move-duration - How long the prisms take to move to a new table's readings. Defaults to `--helix-duration-normal`. `0ms` draws a new table at once.
 * @cssproperty --spatial-heatmap-move-easing - The curve the prisms move to new readings along. Defaults to `--helix-easing-decelerate`, so a prism slows as it arrives and never passes its reading.
 * @cssproperty --spatial-heatmap-right-shade - How much less light the right face is than the top, as a step of OKLCH lightness from 0 to 1. 0.14 by default.
 * @cssproperty --spatial-heatmap-selected-color - The color of the dashed edges of a selected prism, under `selection-mode`. By default, white on a dark face and black on a light one.
 */
@customElement('helix-spatial-heatmap')
export class HelixSpatialHeatmap extends HelixHeadlessSpatialHeatmap {
  /**
   * How strongly the prisms are drawn, as on every chart.
   *
   * `outlined` is a prism as its edges in its tone over faces faded toward the
   * page, and `subtle` a faint wash of the tone under the same edges, which
   * shows the prisms behind it. Absent is the filled prism, per the rule that
   * a reflected property takes no default, and `solid` writes it out. A
   * renderer draws the prisms the same way.
   *
   * It composes with `material`: emphasis decides what is drawn, and material
   * how much of it comes through. The ring on the prism the keys rest on keeps
   * its own ink.
   */
  @property({ reflect: true })
  emphasis?: 'outlined' | 'solid' | 'subtle'

  static override tier = 'helix-'

  static override styles: CSSResultGroup = [tooltipStyles, styles, sonifyStyles, statusMarkStyles]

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
   * `surface-filled` ground every family takes. A heatmap draws no box, so the
   * `start` and `end` slots are the only names it draws.
   */
  @property({ reflect: true })
  separation?: 'filled' | 'plain'

  /**
   * The smallest cell, in CSS pixels, before the strip draws fewer columns.
   * `gap` is two pixels at that size, so a prism covers five sixths of its cell.
   */
  override minCell = 10
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-spatial-heatmap': HelixSpatialHeatmap
  }
}
