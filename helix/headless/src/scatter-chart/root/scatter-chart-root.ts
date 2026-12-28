import {
  CHART_KEYS,
  CHART_PLOT,
  CHART_REFERENCES,
  customElement,
  drawTooltip,
  formatNumbers,
  formatWords,
  HelixElement,
  HelixReadingChangeEvent,
  HelixReadingPressEvent,
  heldInside,
  isRtl,
  levelsOf,
  linear,
  MixinChartAxes,
  MixinChartSource,
  MixinChartStatus,
  PLOT_HEIGHT,
  PLOT_WIDTH,
  type ReferenceLine,
  type ReferenceScale,
  type Row,
  repeat,
  rowValues,
  ScaleMemory,
  seriesIndex,
  ticks,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, svg, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { keyed } from 'lit/directives/keyed.js'
import '../../tooltip/index.js'
import { correlation, type Fit, leastSquares } from '../fit.js'
import { layersOf } from '../layers.js'
import { bubbleWeights, type Measures, measuresOf } from '../measures.js'

/** How near a pointer has to be to a point to be asking about it, in pixels. */
const REACH = 24

/** How many layers a series' points are drawn in at most. See `layersOf`. */
const LAYERS = 4

/**
 * How many steps a point's size under `size-by` is drawn in: its weight to the
 * nearest thirty-second, which is a pixel of diameter between the default
 * point and bubble sizes. A path draws its points at one size, so a series
 * takes a path for each size it has, and this bounds how many.
 */
const WEIGHTS = 32

/** Two decimals, as a point's path is written, which is more than a 100 unit view box can show. */
const round = (value: number): number => Math.round(value * 100) / 100

/* Built once per locale and kept, `Intl.NumberFormat` being expensive to
   construct and cheap to call. */
const COEFFICIENTS = new Map<string, Intl.NumberFormat>()

/** A correlation coefficient, to two places and signed, the way the locale writes one. */
const coefficientIn = (locale: string): Intl.NumberFormat => {
  let found = COEFFICIENTS.get(locale)
  if (!found) {
    found = new Intl.NumberFormat(locale || undefined, {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
      signDisplay: 'exceptZero',
    })
    COEFFICIENTS.set(locale, found)
  }
  return found
}

/** One row drawn as a point: which row, which series, and where, in percent of the plot. */
export interface ScatterPoint {
  depth: number
  row: number
  /**
   * How large the point is drawn under `size-by`, from 0 to 1: the square root
   * of its share of the largest size, so its area follows the measure.
   */
  weight?: number | undefined
  x: number
  y: number
}

/**
 * One series' readings, a point at each place across all three lists.
 *
 * **Lists of numbers and never an object a point.** Three series of 100,000
 * rows are 300,000 points, which took 25 megabytes as objects and a pointer's
 * walk over them 7 milliseconds a move (December 22, 2026).
 */
export interface ScatterSeries {
  /** The measure across, at each point. */
  across: Float64Array
  /** The row each point is drawn from, lowest first. */
  rows: Uint32Array
  /** The measure up, at each point. */
  up: Float64Array
}

/** The table as the chart reads it: points, both ranges and what each axis is called. */
export interface ScatterField {
  /** How many points are drawn, over the series shown. */
  count: number
  /** Each series' points, those of a series a legend hid included. */
  series: ScatterSeries[]
  /** Whether each series is shown. */
  shown: boolean[]
  /** How large each row's point is under `size-by`, or `undefined` without it. */
  weights: readonly (number | undefined)[] | undefined
  x: [number, number]
  xName: string
  y: [number, number]
  yNames: string[]
}

/** The point a series holds at a place, where the field's scales draw it. */
const pointOf = (field: ScatterField, depth: number, place: number): ScatterPoint => {
  const series = field.series[depth] as ScatterSeries
  const row = series.rows[place] as number
  return {
    depth,
    row,
    weight: field.weights?.[row],
    x: linear(field.x, [0, PLOT_WIDTH])(series.across[place] as number),
    y: linear(field.y, [PLOT_HEIGHT, 0])(series.up[place] as number),
  }
}

/** Where a row stands in a series' rows, which are in order, or -1. */
const placeOf = (rows: Uint32Array, row: number): number => {
  let low = 0
  let high = rows.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const found = rows[middle] as number
    if (found === row) {
      return middle
    }
    if (found < row) {
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return -1
}

/**
 * A range widened to the round numbers either side of it.
 *
 * So the first and last tick are the edges of the plot rather than somewhere
 * inside it, and no point sits on the border of the box with half of itself
 * outside. Rounded to twelve places, because a step of 0.1 multiplied back out
 * is 0.30000000000000004 and a tick label would say so.
 */
const nice = ([low, high]: [number, number]): [number, number] => {
  if (low === high) {
    return [low - 1, high + 1]
  }
  const levels = ticks([low, high])
  const step = levels.length > 1 ? (levels[1] as number) - (levels[0] as number) : high - low
  const round = (value: number): number => Number(value.toPrecision(12))
  return [round(Math.floor(low / step) * step), round(Math.ceil(high / step) * step)]
}

/**
 * @summary A chart that shows whether two measures move together, with one point per row.
 *
 * @description
 * A scatter chart shows how two measures relate. A table of countries with an
 * income column and a life expectancy column draws one point for each country.
 * Each additional numeric column is another series, in its own color.
 *
 * Both axes are labeled, because both positions are values. The ticks sit at
 * round numbers, and the range extends to them.
 *
 * `trend` draws each series' line of best fit, by least squares, across the
 * plot in the series' color.
 *
 * **`size-by` names a third measure, drawn as each point's size**, as a bubble
 * chart does: `size-by="Population"` takes that column out of the series and
 * gives each point an area in proportion to its row's number there. The
 * tooltip and the table still say the number.
 *
 * The summary gives each series' correlation coefficient and its number of
 * points. The table has every number, and the drawing is hidden from screen
 * readers.
 *
 * **The plot is read by key.** It takes focus, named by `label` or the caption.
 * The left and right arrows move from point to point, left to right across
 * the plot, Home and End go to the first and the last, and the up and down
 * arrows move among the series of a row. The tooltip sits on that point, the
 * `live` part says the row in words, and Escape puts the tooltip away.
 *
 * **A series' points are paths**, each point a stroke of no length that a
 * round cap draws as a dot, as `LineChart` draws its markers, so a point stays
 * round when the drawing stretches and the points of 100,000 rows are a few
 * dozen elements. Points that overlap stand in separate paths, each in a
 * `points` group under a ring of the page's color, so each keeps its edge and
 * a cluster reads darker where it is denser, up to four deep. The point of
 * the row the reading rests on is drawn again over them as `point-active`, an
 * element of its own.
 *
 * The plot runs left to right in every text direction, as a number line does.
 * The plot, its axes, and the axis names sit in a `plane` part with
 * `dir="ltr"`, and the arrow keys follow the drawing: Right moves to the next
 * point on a right-to-left page too. The axis names carry `dir="auto"`, so a
 * name in Arabic or Hebrew reads in its own direction. The summary and the
 * tooltip bubble follow the page's direction.
 *
 * **A tap shows the reading under it**, and keeps it until a tap lands
 * elsewhere. `helix-reading-change` says each move of the reading, by pointer,
 * tap or key, and `helix-reading-press` says a reading was clicked, tapped, or
 * pressed with Enter or Space, for a page that opens what a reading stands for.
 *
 * **`data` takes the readings as data** where the page has no table to point
 * `for` at, in a table's shape: the column headings, then one row per reading
 * with its label first.
 *
 * **A chart with nothing to draw says so.** A table with no readings shows
 * `empty-text`, "No readings", in the plot, and `loading` shows `loading-text`
 * there until readings arrive. The `empty` and `loading` slots take markup in
 * their place, such as a link to add the first reading.
 * When the readings did not load, set `error-text`, such as "The visits did
 * not load": it stands in the plot in place of both, and the `error` slot
 * takes a button that tries again, shown after the words.
 *
 * **Keyboard.** The plot is one tab stop.
 *
 * | Key | What it does |
 * |---|---|
 * | Tab | Moves focus to the plot and shows the first reading. |
 * | Right, Left | Moves to the next or the previous point, left to right across the plot, on a right-to-left page too. |
 * | Down, Up | Moves among the series of the point. With one series, moves to the next or the previous point. |
 * | Home, End | Moves to the first or the last point. |
 * | Page Down, Page Up | Moves a tenth of the points on or back. |
 * | Enter, Space | Presses the point shown, which sends `helix-reading-press`. |
 * | Escape | Puts the point and its tooltip away. |
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @aliases Scatter Plot, XY Chart, Correlation Chart, Dot Plot
 * @use Two measures against each other, one point per row, such as page weight and load time.
 * @instead line-chart - One measure over time.
 * @instead spatial-scatter-chart - Three measures for each row, such as age, spend, and visits.
 * @anatomy y-axis
 * @anatomy points
 * @anatomy x-axis
 * @anatomy x-name
 * @practice Put the measure read across in the first numeric column of the table `for` names. - That column is measured across, every other numeric column is measured up, and each row is one point.
 * @practice Point `for` at a table on the page, and set `data` only where there is none. - A table reads before any script runs.
 * @documentation https://fusion.dev/design/components/scatter-chart
 *
 * @slot empty - Content shown in place of the drawing when the table has no readings, such as a link to add the first. Falls back to `empty-text`.
 * @slot error - Content shown after `error-text` while it is set and there are no readings, such as a button that tries again.
 * @slot loading - Content shown in place of the drawing while `loading` is set and there are no readings yet. Falls back to `loading-text`.
 *
 * @event {HelixReadingChangeEvent} helix-reading-change - The reading shown moved, or was put away: `index` is the row, or `-1` for none, with its `label`, the `series` the keys rest on, and the `pointerType` that moved it.
 * @event {HelixReadingPressEvent} helix-reading-press - A reading was clicked, tapped, or pressed with Enter or Space, with the same detail as `helix-reading-change`.
 *
 * @csspart about - Not drawn by this chart, which has no value axis. Line, Area, and Bar Chart draw it: what the chart is, its series and readings, and its value axis, in `about-label`.
 * @csspart empty - The words in place of the drawing when the table has no readings: the `empty` slot, falling back to `empty-text`. Not drawn while the table cannot be read yet, on the server and during hydration.
 * @csspart error - The words in place of the drawing while `error-text` is set and there are no readings, followed by the `error` slot. Announced as it appears.
 * @csspart gridline - One line across the plot, drawn when `gridlines` is set.
 * @csspart gridline-leaving - A gridline at a level its scale no longer has, kept hidden at its place on the new scale, so a stylesheet can fade it out as it moves. Set together with `gridline`.
 * @csspart keys - What the keys do on the plot, in `keys-label`, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart live - The readout: a polite live region that says the row the keys moved to. Hide it visually.
 * @csspart loading - The words in place of the drawing while `loading` is set and there are no readings: the `loading` slot, falling back to `loading-text`.
 * @csspart mark - The invisible point the tooltip is anchored to.
 * @csspart plane - The grid that holds the plot, both axes, and their names. It runs left to right on every page.
 * @csspart plot - The drawing, which takes focus to be read by key. With nothing to draw, a group named as the chart is, holding the `empty` or `loading` part.
 * @csspart point - The points of one size in a `points` group, as one path with a stroke of no length at each: give it a round `stroke-linecap`, a `stroke-width` the size of a point and `vector-effect: non-scaling-stroke`. Under `size-by`, it carries its points' size as `--chart-point-weight`.
 * @csspart point-active - The point of the row the reading rests on, one for each series with a point in that row, drawn over the others as an element of its own and placed by `--chart-point-x` and `--chart-point-y`. Under `size-by`, it carries its size as `--chart-point-weight`.
 * @csspart point-ring - The points of a `point` path again, under it, to stroke a little wider in the page's color, so each point keeps its edge where it overlaps another.
 * @csspart points - The points of one series that do not overlap one another, as a group of their `point-ring` and `point` paths. Its opacity is each point's, so where points overlap they darken. Carries its series color as `--chart-series`.
 * @csspart points-hidden - The `points` of a series a legend hid, kept where they were last drawn, with each path `visibility="hidden"`, so a stylesheet can fade them out while the others move to the new scale. Set alongside `points`.
 * @csspart reading - The reading the keys rest on, named with the reading in words, which the plot names with `aria-activedescendant` so a screen reader's focus follows the keys. One pixel square, placed at the reading, so a screen magnifier follows it.
 * @csspart reference-label - One of the `reference-lines`' words, in `reference-label`, over the plot. It carries `data-side`, `above` or `below` a level line, or `before` or `after` an upright one.
 * @csspart reference-line - The rule at one of the `reference-lines`, moved to its value with `translate`.
 * @csspart references - The `reference-lines` in words, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart sonify - The button that plays the chart as sound, under `sonify`.
 * @csspart summary - The text that says how strongly the measures relate, for people who cannot see the points.
 * @csspart svg - The drawing surface the gridlines and the trend lines sit on.
 * @csspart table - The readings as a table, for a screen reader, rendered only where they were drawn from `data`, a page of them at a time past a few hundred. Hide it visually.
 * @csspart table-pages - Which readings a page of the `table` holds, and the buttons that show the previous and the next page, rendered only while it holds a page. Hide it visually.
 * @csspart tooltip-anchor - The `Tooltip` element itself.
 * @csspart tooltip-arrow - The bubble's point, forwarded from `Tooltip`.
 * @csspart tooltip-arrow-bottom - The point while the bubble is below the reading, on its top edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-left - The point while the bubble is left of the reading, on its right edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-right - The point while the bubble is right of the reading, on its left edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-top - The point while the bubble is above the reading, on its bottom edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-cell - One column's name and value inside the tooltip.
 * @csspart tooltip-cell-current - The cell the up and down arrows rest on, while they rest there. Set alongside `tooltip-cell`.
 * @csspart tooltip-label - The row's own name inside the tooltip.
 * @csspart tooltip-name - A column's name inside the tooltip.
 * @csspart tooltip-surface - The bubble, forwarded from `Tooltip`.
 * @csspart tooltip-surface-bottom - The bubble while it is below the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-left - The bubble while it is left of the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-right - The bubble while it is right of the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-top - The bubble while it is above the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-value - A column's value inside the tooltip.
 * @csspart trend - One series' line of best fit, under `trend`. Carries its series color as `--chart-series`.
 * @csspart x-axis - The values along the horizontal axis, under the plot.
 * @csspart x-name - The name of the horizontal measure: its column's heading, or `x-title`.
 * @csspart x-tick - One labeled value on the horizontal axis. Each axis has its own tick part, because `::part()` cannot tell which axis a tick is on. The one at the far edge carries `data-edge="end"`.
 * @csspart x-tick-leaving - A value the horizontal scale no longer has, kept `hidden` at its place on the new scale, held inside the plot, so a stylesheet can fade it out as it moves. Set together with `x-tick`.
 * @csspart y-axis - The values along the vertical axis, beside the plot.
 * @csspart y-name - The name of the vertical measure: its column's heading, or `y-title`.
 * @csspart y-tick - One labeled value on the vertical axis.
 * @csspart y-tick-leaving - A value the vertical scale no longer has, kept `hidden` at its place on the new scale, held inside the plot, so a stylesheet can fade it out as it moves. Set together with `y-tick`.
 *
 * @cssproperty --chart-point-weight - How large a point is drawn under `size-by`, from 0 to 1, by area, in steps of a thirty-second. The component writes it on each `point`, `point-ring`, and `point-active`, and the stylesheet that sizes the point reads it.
 * @cssproperty --chart-point-x - The horizontal position of a `point-active`, as a percentage. The component writes it.
 * @cssproperty --chart-point-y - The vertical position of a `point-active`, as a percentage from the top. The component writes it.
 * @cssproperty --chart-tick - A tick's position along its axis, as a percentage. The component writes it.
 *
 * @cssstate active - While a reading is shown, under the pointer or the keys, with its tooltip open.
 * @cssstate empty - While the `empty` part stands in the plot.
 * @cssstate error - While the `error` part stands in the plot.
 * @cssstate loading - While the `loading` part stands in the plot.
 */
@customElement('helix-headless-scatter-chart')
export class HelixHeadlessScatterChart extends MixinChartAxes(
  MixinChartStatus(MixinChartSource(HelixElement)),
) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-scatter-chart': { seriesLabel: '…' } })`.
   */
  static words = 'helix-scatter-chart'

  /**
   * The word for the strength of the relation, `{correlationLabel}` in
   * `series-label`.
   */
  @words
  @property({ attribute: 'correlation-label' })
  correlationLabel = 'correlation'

  /**
   * Which gridlines are drawn across the plot, if any.
   *
   * Both axes are measured, so the values name an axis rather than a role:
   * `x` rules the levels across, `y` the levels up. A bare `gridlines`, or
   * anything unrecognized, means `both`, since neither axis is the one a scatter
   * is read along.
   */
  @property()
  gridlines?: 'both' | 'x' | 'y'

  /**
   * The word for the rows a series rests on, `{pointsLabel}` in
   * `series-label`. `{count}` is how many, so the word takes its plural
   * forms: `{count, plural, one {punkt} few {punkty} other {punktów}}`.
   */
  @words
  @property({ attribute: 'points-label' })
  pointsLabel = '{count, plural, one {point} other {points}}'

  /**
   * Lines across the plot at values to measure the readings against, such as
   * a target: `reference-lines="500 Target; 320 Last year"`. Each is a value, a
   * space, and its name, with `;` between two. Write the value as `1000`, since
   * an entry that does not start with a number is left out. As a property, it
   * also takes a list of `{ value, label }`. An
   * entry with `axis: 'x'` stands upright, at a value of the measure along the
   * bottom.
   *
   * Each scale stretches to hold its lines. Each line is named beside it and
   * in the chart's description, as `reference-label` says.
   */
  @property({ attribute: 'reference-lines' })
  override referenceLines?: ReferenceLine[] | string

  /**
   * What the summary says of each series. `{y}` is what the series measures up,
   * `{x}` what the chart measures across, `{count}` how many rows it rests on,
   * written in the locale, `{pointsLabel}` the word for them, and
   * `{correlation}` its correlation, or `none` where there are fewer than
   * three points or no spread to measure, so each case is a whole sentence:
   * `{correlation, select, none {...} other {...}}`. `{correlationLabel}` is
   * `correlation-label`.
   */
  @words
  @property({ attribute: 'series-label' })
  seriesLabel =
    '{correlation, select, none {{y} / {x}: {count} {pointsLabel}} other {{y} / {x}: {count} {pointsLabel}, {correlationLabel} {correlation}}}'

  /**
   * The heading of a column whose numbers size the points, such as
   * `Population`, which makes the chart a bubble chart.
   *
   * That column is then a measure and no series: it draws no points of its
   * own, and each point's area follows its row's number in it. Absent, every
   * point is one size.
   */
  @property({ attribute: 'size-by' })
  sizeBy = ''

  /**
   * Draws each series' line of best fit across the plot, by least squares, in
   * the series' color: the regression line a reader would otherwise draw by
   * eye.
   *
   * Absent draws none. A series with fewer than two points, or with every
   * point at one measure across, has no line to draw. The summary already
   * gives each series' correlation, which says how near the points are to it.
   */
  @property({ reflect: true, type: Boolean })
  trend = false

  /**
   * The title of the axis along the bottom, in place of the heading of the
   * column it is drawn from.
   */
  @property({ attribute: 'x-title', reflect: true })
  override xTitle?: string

  /**
   * The title of the axis up the side, in place of the headings of the columns
   * it is drawn from.
   */
  @property({ attribute: 'y-title', reflect: true })
  override yTitle?: string

  /** The points as last drawn, which the pointer searches. */
  private drawn: ScatterField | undefined

  /** The point a pointer is resting nearest, which the tooltip sits on. */
  private nearest: ScatterPoint | undefined = undefined

  /** The table as points, held while the rows, the size and the series shown are the same. */
  private fielded: { field: ScatterField; key: string; rows: Row[] } | undefined

  /** The rows in the order the keys walk them, held against the rows they were read from. */
  private ordered: { across: number | undefined; order: number[]; rows: Row[] } | undefined

  /**
   * The points as drawn, held against the field and the sizes they were drawn
   * at, so a render the pointer asks for draws none of them again.
   */
  private painted: { field: ScatterField; key: string; marks: TemplateResult } | undefined

  /** Each series' correlation and line of best fit, held by its pairs. */
  private fits = new WeakMap<
    ScatterSeries,
    { correlation: number | undefined; fit: Fit | undefined }
  >()

  /** The plot's size in CSS pixels, as last measured, or none before it is. */
  private plotSize: { height: number; width: number } | undefined

  /** How wide each size of point's ring is drawn, in pixels, by its weight, as last measured. */
  private rings = new Map<string, number>()

  /** Watches the plot's size, which says which points overlap. */
  private sizes: ResizeObserver | undefined

  /** The plot the observer watches. */
  private watched: Element | null = null

  override connectedCallback(): void {
    super.connectedCallback()
    /* The controller's own search is a slot along one axis, which is right for
       readings in order and wrong for points placed by two values. It still
       owns `at` and the tooltip's repositioning; this chart tells it where.
       Here rather than in a constructor, where the manifest's analyzer reads
       the assignment as a member of this class. */
    this.pointer.axis = 'none'
    /* The plane is drawn left to right on every page, so the right arrow moves
       to the point on the right there too. */
    this.pointer.drawnLtr = true
    /* The reading's moves and presses, sent as `helix-reading-change` and
       `helix-reading-press`. */
    this.pointer.onReading = (heard, detail) =>
      this.dispatchEvent(
        heard === 'press'
          ? new HelixReadingPressEvent(detail)
          : new HelixReadingChangeEvent(detail),
      )
    this.addEventListener('pointermove', this.handleMove)
    this.addEventListener('pointerleave', this.handleLeave)
    this.addEventListener('pointerup', this.handleTap)
    /* **The render after a render is this chart's design**: the points' rings
       are read once they are drawn, and points that overlap are drawn again
       in layers. Lit's development build warns of an update asked for after
       one completed, so the warning is turned off for this class, as
       `VirtualizeController` turns it off for its host. */
    ;(this.constructor as { disableWarning?: (kind: string) => void }).disableWarning?.(
      'change-in-update',
    )
    /* The plot it watched before it was moved, which no update draws again. */
    if (this.watched) {
      this.sizes?.observe(this.watched)
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('pointermove', this.handleMove)
    this.removeEventListener('pointerleave', this.handleLeave)
    this.removeEventListener('pointerup', this.handleTap)
    this.sizes?.disconnect()
  }

  /**
   * Watches the plot the update drew, and measures the rings of the points
   * where it drew a new set of them: which points overlap is a question of
   * pixels, the plot's and each point's, and the stylesheet decides both.
   */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed)
    const plot = this.partNamed('plot')
    if (plot !== this.watched) {
      this.watched = plot
      if (typeof ResizeObserver !== 'undefined') {
        this.sizes ??= new ResizeObserver(this.measure)
        this.sizes.disconnect()
        if (plot) {
          this.sizes.observe(plot)
        }
      }
    }
    if (this.painted !== this.ringsRead) {
      this.ringsRead = this.painted
      if (this.readRings()) {
        this.requestUpdate()
      }
    }
  }

  /** The points whose rings were last measured. */
  private ringsRead: unknown

  /**
   * Reads how wide each size of point's ring is drawn, and says whether any
   * moved. Each `point-ring` carries its points' weight, and its computed
   * `stroke-width` is the stylesheet's answer for that weight.
   */
  private readRings(): boolean {
    let moved = false
    for (const ring of this.renderRoot.querySelectorAll<SVGElement>('[part="point-ring"]')) {
      const weight = ring.style.getPropertyValue('--chart-point-weight').trim()
      const width = Number.parseFloat(getComputedStyle(ring).strokeWidth)
      if (Number.isFinite(width) && width > 0 && this.rings.get(weight) !== width) {
        this.rings.set(weight, width)
        moved = true
      }
    }
    return moved
  }

  /** Reads the plot's size and the rings, and asks for an update where either moved. */
  private readonly measure = (): void => {
    const plot = this.watched
    if (!plot) {
      return
    }
    const { height, width } = plot.getBoundingClientRect()
    const resized = height !== this.plotSize?.height || width !== this.plotSize?.width
    if (resized) {
      this.plotSize = height > 0 && width > 0 ? { height, width } : undefined
    }
    if (this.readRings() || resized) {
      this.requestUpdate()
    }
  }

  /**
   * The palette slot a cell of a row is drawn in, which here is shifted by one.
   *
   * **A scatter's first plotted series is the table's *second* numeric
   * column**, the first having been split off as the measure across. So the
   * mixin's answer, which is right for a chart whose columns are its series in
   * order, is one too high on every column here and names a color for the
   * across, which is drawn in none. Left at that, the bubble painted the across
   * column in series one, the color the points themselves are drawn in, and
   * gave the series actually plotted series two.
   *
   * The across gets no dot at all rather than a shifted one. It is an axis and
   * not a series: it has a scale under the plot with its name at the end of it,
   * which is where a reader is told what it is.
   */
  override seriesOf(cell: number): number | undefined {
    const depth = this.measures.ups.indexOf(cell)
    return depth < 0 ? undefined : seriesIndex(depth)
  }

  /**
   * The numeric columns by what they measure: the first across, the column
   * `size-by` names as the size, and every other one up, as a series.
   */
  protected get measures(): Measures {
    return measuresOf(this.plottedColumns, (column) => this.columnName(column), this.sizeBy)
  }

  /** Whether the levels across are ruled. */
  protected get rulesX(): boolean {
    return this.gridlines !== undefined && this.gridlines !== 'y'
  }

  /** Whether the levels up are ruled. */
  protected get rulesY(): boolean {
    return this.gridlines !== undefined && this.gridlines !== 'x'
  }

  /**
   * The table as points.
   *
   * Read from the rows rather than from `series`, because a point needs both of
   * its numbers from the same row, and `series` numbers each column's readings
   * on its own once a cell is blank. A row missing either number is not drawn:
   * a point with one coordinate has nowhere to be.
   */
  protected get field(): ScatterField {
    const rows = this.sourceRows
    const { across, size, ups } = this.measures
    const name = (column: number | undefined): string =>
      column === undefined ? '' : this.columnName(column)
    /* A series a legend hid draws no points and stretches no scale. It keeps
       its depth, so the others keep their colors. */
    const shown = ups.map((column) => this.showsSeries(name(column)))
    /* Held while the rows and what is read from them are the same, so a
       render the pointer asks for reads no row. */
    const key = `${across} ${size} ${ups.join(',')} ${shown.join(',')} ${this.referenceKey('x')} ${this.referenceKey('y')} ${name(across)} ${ups.map(name).join(',')}`
    if (this.fielded?.rows === rows && this.fielded.key === key) {
      return this.fielded.field
    }
    /* One walk over the rows for each series, which keeps its points and the
       rows they came from, and the extent of the series shown. */
    let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity]
    const acrossValues = across === undefined ? [] : rowValues(rows, across)
    let count = 0
    const series = ups.map((column, depth): ScatterSeries => {
      const values = rowValues(rows, column)
      const found = {
        across: new Float64Array(acrossValues.length),
        rows: new Uint32Array(acrossValues.length),
        up: new Float64Array(acrossValues.length),
      }
      let place = 0
      for (let row = 0; row < acrossValues.length; row += 1) {
        const acrossValue = acrossValues[row]
        const upValue = values[row]
        if (acrossValue === undefined || upValue === undefined) {
          continue
        }
        found.across[place] = acrossValue
        found.rows[place] = row
        found.up[place] = upValue
        place += 1
        if (shown[depth]) {
          left = Math.min(left, acrossValue)
          right = Math.max(right, acrossValue)
          low = Math.min(low, upValue)
          high = Math.max(high, upValue)
        }
      }
      count += shown[depth] ? place : 0
      return place === found.rows.length
        ? found
        : {
            across: found.across.slice(0, place),
            rows: found.rows.slice(0, place),
            up: found.up.slice(0, place),
          }
    })
    const any = left <= right
    const x = nice(this.withReferences(any ? [left, right] : [0, 0], 'x'))
    const y = nice(this.withReferences(any ? [low, high] : [0, 0]))
    /* By area, so a point twice the measure is twice the ink, to the nearest
       of `WEIGHTS` steps. */
    const weights =
      size === undefined
        ? undefined
        : bubbleWeights(rowValues(rows, size)).map((one) =>
            one === undefined ? undefined : Math.round(one * WEIGHTS) / WEIGHTS,
          )
    const field = {
      count,
      series,
      shown,
      weights,
      x,
      xName: name(across),
      y,
      yNames: ups.map((column) => name(column)),
    }
    this.fielded = { field, key, rows }
    return field
  }

  /**
   * @internal The rows in the order the keys walk them: by the measure across,
   * left to right, so a reader moves through the points as they are drawn. A
   * row with nothing across comes last, in the table's order. Held against
   * the rows, since the keys ask on every press.
   */
  readingOrder(): number[] {
    const across = this.plottedColumns[0]
    const rows = this.sourceRows
    if (this.ordered?.rows === rows && this.ordered.across === across) {
      return this.ordered.order
    }
    const values = across === undefined ? [] : rowValues(rows, across)
    const x = (at: number): number => values[at] ?? Number.POSITIVE_INFINITY
    const order = Array.from({ length: rows.length }, (_, at) => at).sort(
      (one, two) => x(one) - x(two) || one - two,
    )
    this.ordered = { across, order, rows }
    return order
  }

  /** The points drawn in the row at `at`, in the order of their series. */
  private pointsIn(at: number): ScatterPoint[] {
    const field = this.drawn
    return field
      ? field.series.flatMap((series, depth) => {
          const place = field.shown[depth] ? placeOf(series.rows, at) : -1
          return place < 0 ? [] : [pointOf(field, depth, place)]
        })
      : []
  }

  protected override render(): TemplateResult {
    const field = this.field
    this.drawn = field
    if (field.count === 0) {
      return html`<div dir="ltr" part="plane">
        ${this.renderEmpty()}
      </div>`
    }
    this.acrossBefore = this.acrossMemory.before(field.x)
    this.upBefore = this.upMemory.before(field.y)
    const format = formatNumbers(wordsLocale(this))
    const along = linear(field.x, [0, PLOT_WIDTH])
    const up = linear(field.y, [PLOT_HEIGHT, 0])
    return html`<div dir="ltr" part="plane">
        ${this.renderPlot(field, along, up)}
        <div aria-hidden="true" part="x-axis">
          ${repeat(
            levelsOf(field.x, this.acrossBefore),
            (one) => one.level,
            ({ leaving, level }) => {
              /* Marked at the far edge, where a label centered on its level
                 would hang half past the chart. */
              const place = leaving ? heldInside(along(level)) : along(level)
              return html`<span
                ?hidden=${leaving}
                data-edge=${place >= PLOT_WIDTH ? 'end' : nothing}
                part="x-tick${leaving ? ' x-tick-leaving' : ''}"
                style="--chart-tick: ${place}%"
                >${format(level)}</span
              >`
            },
          )}
        </div>
        <div aria-hidden="true" part="y-axis">
          ${repeat(
            levelsOf(field.y, this.upBefore),
            (one) => one.level,
            ({ leaving, level }) =>
              html`<span
                ?hidden=${leaving}
                part="y-tick${leaving ? ' y-tick-leaving' : ''}"
                style="--chart-tick: ${leaving ? heldInside(up(level)) : up(level)}%"
                >${format(level)}</span
              >`,
          )}
        </div>
        <span aria-hidden="true" dir="auto" part="x-name">${this.xTitle || field.xName}</span>
        <span aria-hidden="true" dir="auto" part="y-name">${this.yTitle || field.yNames.join(', ')}</span>
      </div>
      ${this.renderSummary(field)}${this.renderReferenceWords(...this.referenceScales(field, along, up))}${this.renderKeys()}${this.renderSonify()}${this.renderTable()}`
  }

  /** The two scales as `reference-lines` is drawn against them. */
  private referenceScales(
    field: ScatterField,
    along: (value: number) => number,
    up: (value: number) => number,
  ): ReferenceScale[] {
    const format = formatNumbers(wordsLocale(this))
    return [
      { domain: field.y, format, place: (value) => (up(value) / PLOT_HEIGHT) * 100 },
      {
        axis: 'x',
        domain: field.x,
        format,
        place: (value) => (along(value) / PLOT_WIDTH) * 100,
        upright: true,
      },
    ]
  }

  /** The rules and the points, behind a seam the styled tier can move. */
  protected renderPlot(
    field: ScatterField,
    along: (value: number) => number,
    up: (value: number) => number,
  ): TemplateResult {
    const at = this.pointer.at
    const scales = this.referenceScales(field, along, up)
    return html`<div
      aria-describedby=${
        [
          this.named ? 'helix-chart-summary' : '',
          this.saysReferences(...scales) ? CHART_REFERENCES : '',
          this.keysLabel === '' ? '' : CHART_KEYS,
        ]
          .filter(Boolean)
          .join(' ') || nothing
      }
      aria-label=${this.named || nothing}
      aria-labelledby=${this.named ? nothing : 'helix-chart-summary'}
      aria-roledescription=${this.roleDescriptionLabel || nothing}
      id=${CHART_PLOT}
      part="plot"
      role="application"
      tabindex="0"
    >
      <svg part="svg"
        aria-hidden="true"
        preserveAspectRatio="none"
        viewBox="0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}"
        xmlns="http://www.w3.org/2000/svg"
      >
        ${this.rulesX ? this.renderRules(field.x, this.acrossBefore, along, true) : nothing}
        ${this.rulesY ? this.renderRules(field.y, this.upBefore, up, false) : nothing}
        ${this.renderTrends(field, along, up)}
        ${this.renderPoints(field)}
        ${scales.map((scale) => this.renderReferences(scale))}
      </svg>
      ${scales.map((scale) => this.renderReferenceLabels(scale))}
      ${(at < 0 ? [] : this.pointsIn(at)).map((point) => {
        const index = seriesIndex(point.depth)
        /* The row the reading rests on, drawn again over the others, which is
           what a reader moving by key watches for. An element for each row it
           rests on, so a stylesheet can grow it as it arrives where it would
           otherwise slide from the last. */
        return keyed(
          `${point.row} ${point.depth}`,
          html`<span
            aria-hidden="true"
            data-active
            data-series=${index}
            part="point-active"
            style=${`--chart-series: var(--chart-series-${index}); --chart-point-x: ${point.x}%; --chart-point-y: ${point.y}%${point.weight === undefined ? '' : `; --chart-point-weight: ${point.weight}`}`}
          ></span>`,
        )
      })}
      ${this.renderTooltip()}
    </div>`
  }

  /** The scales drawn before these, whose levels the axes and the rules leave from. */
  private readonly acrossMemory = new ScaleMemory()
  private readonly upMemory = new ScaleMemory()
  private acrossBefore: readonly [number, number] | undefined
  private upBefore: readonly [number, number] | undefined

  /**
   * One scale's rules, keyed by level and moved by `translate`, as Bar and
   * Line Chart's are, so a rule a new scale keeps moves to its new level and
   * one it drops stays, hidden, for its fade.
   */
  private renderRules(
    domain: readonly [number, number],
    before: readonly [number, number] | undefined,
    place: (value: number) => number,
    down: boolean,
  ): TemplateResult {
    return svg`${repeat(
      levelsOf(domain, before),
      (one) => one.level,
      ({ leaving, level }) => {
        const at = leaving ? heldInside(place(level)) : place(level)
        return svg`<line
          part="gridline${leaving ? ' gridline-leaving' : ''}"
          style=${down ? `translate: ${at}px 0` : `translate: 0 ${at}px`}
          visibility=${leaving ? 'hidden' : nothing}
          x1="0"
          x2=${down ? '0' : PLOT_WIDTH}
          y1="0"
          y2=${down ? PLOT_HEIGHT : '0'}
        />`
      },
    )}`
  }

  /** Each series' points as they were last drawn while it was shown, by its depth. */
  private readonly shownPoints = new Map<number, ScatterField>()

  /**
   * Every shown series' points, as `points` groups of `point-ring` and
   * `point` paths, held against the field and the sizes they were drawn at.
   *
   * **An element a point cost 10,832 nodes and 467 milliseconds to a first
   * frame for 10,000 rows**, measured in Chromium on October 10, 2026, and
   * every move of the pointer wrote them all again. A path a size of point a
   * layer holds them all, and a render the pointer asks for draws none of
   * them again.
   *
   * Laid out in the plot's own pixels, which the plot is watched for, and
   * the rings' own widths, which are read from the paths drawn: points that
   * overlap stand in separate layers, up to `LAYERS` deep, and a point in the
   * pixel of one the last layer holds is left out. Before both are measured,
   * every series is one layer, in the window's pixels where the plot's are
   * not known, which the measured render replaces before it is painted.
   */
  private renderPoints(field: ScatterField): TemplateResult {
    const plot = this.plotSize
    const ratio = globalThis.devicePixelRatio || 1
    const width = plot?.width ?? globalThis.innerWidth ?? 0
    const height = plot?.height ?? globalThis.innerHeight ?? 0
    const key = `${width} ${height} ${ratio} ${[...this.rings].join(' ')}`
    if (this.painted?.field === field && this.painted.key === key) {
      return this.painted.marks
    }
    /* A ring not measured yet is as wide as the widest that is. */
    const widest = Math.max(0, ...this.rings.values())
    const measured = plot !== undefined && widest > 0
    const ringOf = (weight: number | undefined): number =>
      this.rings.get(weight === undefined ? '' : String(weight)) ?? widest
    /* A series a legend hid keeps the points it was last drawn with, hidden,
       so a stylesheet can fade them out where they stood. Each series keeps
       its place among the groups, so no series' points travel to another's. */
    field.series.forEach((series, depth) => {
      if (field.shown[depth] && series.rows.length > 0) {
        this.shownPoints.set(depth, field)
      }
    })
    const all = field.series.flatMap((series, depth): Array<[number, ScatterField, boolean]> => {
      if (field.shown[depth] && series.rows.length > 0) {
        return [[depth, field, false]]
      }
      const held = this.shownPoints.get(depth)
      return held ? [[depth, held, true]] : []
    })
    /* The groups take no pointer events, since the plot under them hears every
       move and press. The browser asked each dot otherwise, for 5 milliseconds
       of a move over 300,000. An attribute, so a stylesheet can turn it on. */
    const groups = all.flatMap(([depth, from, hidden]) => {
      const { across, rows, up } = from.series[depth] as ScatterSeries
      const along = linear(from.x, [0, PLOT_WIDTH])
      const down = linear(from.y, [PLOT_HEIGHT, 0])
      const weightAt = (at: number): number | undefined => from.weights?.[rows[at] as number]
      const placed = Array.from(across, (one, at) => ({
        width: measured ? ringOf(weightAt(at)) : 0,
        x: (along(one) / PLOT_WIDTH) * width,
        y: (down(up[at] as number) / PLOT_HEIGHT) * height,
      }))
      const index = seriesIndex(depth)
      return layersOf(placed, measured ? LAYERS : 1, ratio).map((layer, deep) => {
        /* One path a size, a size being a weight under `size-by` and one
           size otherwise. */
        const sized = new Map<number | undefined, string[]>()
        for (const at of layer) {
          const weight = weightAt(at)
          const held = sized.get(weight)
          const dot = `M${round(along(across[at] as number))},${round(down(up[at] as number))}h0`
          if (held) {
            held.push(dot)
          } else {
            sized.set(weight, [dot])
          }
        }
        const paths = [...sized].map(([weight, dots]) => ({
          d: dots.join(''),
          style: weight === undefined ? nothing : `--chart-point-weight: ${weight}`,
        }))
        const unseen = hidden ? 'hidden' : nothing
        return {
          key: `${depth} ${deep}`,
          mark: svg`<g
            data-series=${index}
            pointer-events="none"
            part="points${hidden ? ' points-hidden' : ''}"
            style="--chart-series: var(--chart-series-${index})"
          >${paths.map(
            ({ d, style }) =>
              svg`<path d=${d} part="point-ring" style=${style} visibility=${unseen} />`,
          )}${paths.map(
            ({ d, style }) => svg`<path d=${d} part="point" style=${style} visibility=${unseen} />`,
          )}</g>`,
        }
      })
    })
    const marks = svg`${repeat(
      groups,
      (one) => one.key,
      (one) => one.mark,
    )}`
    this.painted = { field, key, marks }
    return marks
  }

  /**
   * Each shown series' line of best fit, from one end of the measure across
   * to the other, under `trend`. The drawing clips a line that leaves the
   * plot.
   */
  protected renderTrends(
    field: ScatterField,
    along: (value: number) => number,
    up: (value: number) => number,
  ): TemplateResult[] | typeof nothing {
    if (!this.trend) {
      return nothing
    }
    const [start, end] = field.x
    return field.yNames.flatMap((name, depth) => {
      const fit = this.showsSeries(name)
        ? this.fitOf(field.series[depth] as ScatterSeries).fit
        : undefined
      if (fit === undefined) {
        return []
      }
      const index = seriesIndex(depth)
      return [
        svg`<line
          data-series=${index}
          part="trend"
          style="--chart-series: var(--chart-series-${index})"
          x1=${along(start)}
          x2=${along(end)}
          y1=${up(fit.intercept + fit.slope * start)}
          y2=${up(fit.intercept + fit.slope * end)}
        />`,
      ]
    })
  }

  /** A series' correlation and line of best fit, worked out once for its pairs. */
  private fitOf(series: ScatterSeries): {
    correlation: number | undefined
    fit: Fit | undefined
  } {
    let held = this.fits.get(series)
    if (held === undefined) {
      held = {
        correlation: correlation(series.across, series.up),
        fit: leastSquares(series.across, series.up),
      }
      this.fits.set(series, held)
    }
    return held
  }

  /**
   * What a reader who cannot see the points is told.
   *
   * One clause per series, each naming what is measured up against what is
   * measured across, how many rows it rests on and its correlation, which is
   * absent where there are fewer than three points or no spread to measure.
   */
  protected renderSummary(field: ScatterField): TemplateResult {
    const coefficient = coefficientIn(wordsLocale(this))
    const clauses = field.yNames.map((name, depth) => {
      const series = field.series[depth] as ScatterSeries
      const r = this.fitOf(series).correlation
      const count = series.rows.length
      return formatWords(this, 'seriesLabel', {
        correlation: r === undefined ? 'none' : coefficient.format(r),
        correlationLabel: this.correlationLabel,
        count,
        pointsLabel: formatWords(this, 'pointsLabel', { count }),
        x: field.xName,
        y: name,
      })
    })
    const named = this.named ? `${this.named}. ` : ''
    return html`<p id="helix-chart-summary" part="summary">${named}${clauses.join('; ')}.</p>`
  }

  /**
   * The row a pointer is resting on, over the point it is nearest.
   *
   * A row reached by key has no nearest point, so the bubble sits on the
   * point of the series the keys rest on, or on the row's first point.
   */
  protected renderTooltip(): TemplateResult | typeof nothing {
    const at = this.pointer.at
    const column = this.pointer.column
    const depth = column === undefined ? -1 : this.plottedColumns.indexOf(column) - 1
    const row = at < 0 ? [] : this.pointsIn(at)
    /* The series the pointer is nearest, or the one the keys rest on. */
    const series = this.nearest?.row === at && !this.pointer.keyed ? this.nearest.depth : depth
    const point = row.find((one) => one.depth === series) ?? row[0]
    if (at < 0 || !point) {
      return drawTooltip(
        this.sourceRows,
        -1,
        this.tag('tooltip'),
        undefined,
        undefined,
        this.pointer,
      )
    }
    return drawTooltip(
      this.sourceRows,
      at,
      this.tag('tooltip'),
      {
        /* The host's, which the plane's `dir` does not reach: a bubble of names
           and values is words, and reads the way the page does. */
        dir: isRtl(this) ? 'rtl' : 'ltr',
        fixed: true,
        placement: 'top',
        x: `${point.x}%`,
        y: `${point.y}%`,
      },
      (cell) => this.seriesOf(cell),
      this.pointer,
    )
  }

  /**
   * The point a pointer is nearest, within reach.
   *
   * Measured in the plot's pixels rather than in percent, because the plot is
   * rarely square and a percent across is a different distance from a percent
   * up. A mouse or a pen only, as every chart here: a finger has no hover to
   * rest on a point with.
   */
  private readonly handleMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') {
      return
    }
    const found = this.pointNear(event, REACH)
    if (found === null) {
      return
    }
    if (found?.row !== this.nearest?.row || found?.depth !== this.nearest?.depth) {
      this.nearest = found
      this.pointer.set(found?.row ?? -1)
      this.requestUpdate()
    }
  }

  /**
   * The point a tap lands nearest, within twice a pointer's reach, a finger
   * being broader than a cursor. It stays shown until a tap lands elsewhere.
   */
  private readonly handleTap = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') {
      return
    }
    const found = this.pointNear(event, REACH * 2)
    if (found) {
      this.nearest = found
      this.pointer.tapTo(found.row)
      this.requestUpdate()
    }
  }

  /**
   * The drawn point nearest a pointer, within `reach` pixels, `undefined` for
   * none in reach, and `null` with no plot to measure.
   *
   * **A walk over every point drawn, which a move can afford**: 0.5
   * milliseconds for 300,000 points, measured in Chromium on December 22, 2026.
   */
  private pointNear(event: PointerEvent, reach: number): ScatterPoint | undefined | null {
    const box = this.partNamed('plot')?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) {
      return null
    }
    const field = this.drawn
    if (!field) {
      return undefined
    }
    /* In pixels, the scales are a start and a step, worked out once. */
    const [left, right] = field.x
    const [low, high] = field.y
    const stepX = box.width / (right - left)
    const stepY = box.height / (high - low)
    const across = left + (event.clientX - box.left) / stepX
    const up = high - (event.clientY - box.top) / stepY
    let found: { depth: number; place: number } | undefined
    let best = reach ** 2
    for (const [depth, series] of field.series.entries()) {
      if (!field.shown[depth]) {
        continue
      }
      for (let place = 0; place < series.rows.length; place += 1) {
        const overX = ((series.across[place] as number) - across) * stepX
        const overY = ((series.up[place] as number) - up) * stepY
        const distance = overX * overX + overY * overY
        if (distance <= best) {
          best = distance
          found = { depth, place }
        }
      }
    }
    return found && pointOf(field, found.depth, found.place)
  }

  private readonly handleLeave = (): void => {
    this.nearest = undefined
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-scatter-chart': HelixHeadlessScatterChart
  }
}
