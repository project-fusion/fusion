import {
  type AxisPlaces,
  boundedDomain,
  CategoryAxisController,
  CHART_ABOUT,
  CHART_KEYS,
  CHART_PLOT,
  CHART_REFERENCES,
  type Curve,
  columnPoints,
  customElement,
  drawTooltip,
  drawValueAxis,
  formatNumbers,
  formatWords,
  HelixElement,
  HelixReadingChangeEvent,
  HelixReadingPressEvent,
  headroom,
  heldInside,
  lazyRows,
  levelsOf,
  linear,
  linePath,
  MIRROR_RULE,
  MixinChartAxes,
  MixinChartSource,
  MixinChartStatus,
  overviewOf,
  PLOT_HEIGHT,
  PLOT_WIDTH,
  PlotLevelsController,
  type Point,
  type ReferenceLine,
  type ReferenceScale,
  type Row,
  type RowCell,
  type RowHeading,
  repeat,
  reportRuntime,
  rowLabels,
  rowShape,
  rowValues,
  ScaleMemory,
  seriesIndex,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { html, nothing, svg, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import '../../tooltip/index.js'

/**
 * The largest of some numbers, or zero for none or for none above it. A loop,
 * because spread into `Math.max` four layers of 100,000 readings are more
 * arguments than a call can take.
 */
const highest = (values: readonly number[]): number => {
  let top = 0
  for (const value of values) {
    top = Math.max(top, value)
  }
  return top
}

/* Built once per locale and kept, `Intl.NumberFormat` being expensive to
   construct and cheap to call. */
const PERCENTS = new Map<string, Intl.NumberFormat>()

/** A share from 0 to 1 as a whole percentage, the way the locale writes one. */
const percentIn = (locale: string): Intl.NumberFormat => {
  let found = PERCENTS.get(locale)
  if (!found) {
    found = new Intl.NumberFormat(locale || undefined, {
      maximumFractionDigits: 0,
      style: 'percent',
    })
    PERCENTS.set(locale, found)
  }
  return found
}

/** The table as parts of a total: which columns, what each holds, and the running sums. */
export interface AreaStack {
  /** The table's columns that hold numbers, by their place among its cells. */
  columns: number[]
  /**
   * Each column's top edge at each reading: its running sum, or its own
   * reading under `overlap`.
   */
  layers: number[][]
  /** Each column's heading. */
  names: string[]
  /** Every reading's total. */
  totals: number[]
  /** Each column's own reading, not yet summed. */
  values: number[][]
}

/** The id of the `overview` part, which the plot names with `aria-describedby`. */
const CHART_OVERVIEW = 'helix-chart-overview'

/**
 * The `labels` row a chart with readings draws under its plot, kept empty
 * while there is nothing to draw: one hidden label, so it is a label's line
 * tall.
 *
 * **Kept so the chart does not grow when its readings come.** A chart that
 * loads or has none drew its plot alone, and the labels row and the gap
 * above it arrived with the readings: Line, Bar and Area stood 174 pixels
 * tall while loading or empty and 196 once drawn, so the page under them
 * moved 22 pixels when the data came.
 */
const LABELS_KEPT = html`<div aria-hidden="true" part="labels"><span part="label" style="visibility: hidden">&nbsp;</span></div>`

/**
 * @summary A chart that shows how a total is made up over time, as bands stacked on one another.
 *
 * @description
 * Shows how a total is made up. Each numeric column of the table is a part, the
 * parts add up to the total at each reading, and the top edge is that total.
 * The thickness of a band is that part's amount.
 *
 * Use `LineChart` with `area` to show how each series moved: it fills each
 * series from the floor separately, so the fills overlap. Use this chart to
 * show the composition: it stacks the series.
 *
 * **The value axis always starts at zero**, as in `BarChart`, because a band's
 * thickness is its value. For the same reason there is no streamgraph mode,
 * which moves the baseline. To show how the composition changed, set `share`.
 *
 * Band edges are straight between readings by default. A smoothed curve through
 * one sum can dip below the curve through the sum beneath it, which draws a
 * part as less than zero. Other curves:
 *
 * - `curve="smooth"`: for a stack read as an overall shape.
 * - `curve="step"`: holds each reading and jumps at the midpoint, so stacked
 *   edges stay in order, as with `straight`. Use it for a quantity that changes
 *   at a moment, such as a headcount or a price.
 *
 * `share` draws each reading as 100 percent, so the top edge is flat and the
 * bands show each part's share. Use it to see which part grew. The default
 * shows whether the total grew.
 *
 * `overlap` draws every band from zero, one in front of another, so each
 * part's own amount is its height: the first column is in front. Use it to
 * compare the parts with each other; the scale then fits the largest part
 * rather than the total.
 *
 * The scale's numbers stand beside the plot, at the levels the gridlines
 * rule: amounts in `locale`, or percentages under `share`. The top of the
 * scale is a level above the highest total. `value-axis="none"` and
 * `gridlines="none"` take them away, for bands read as a composition.
 *
 * The scale has as many levels as the plot has room for: one for every two
 * and a half lines of the axis' numbers, so a short chart draws two or three
 * and its numbers never stand on each other, and five at most.
 *
 * The drawing is hidden from screen readers. The text summary gives the latest
 * reading's total and each part's share of it, the `overview` part says what
 * each part came to, in `overview-label`, and the table beside the chart has
 * every number.
 *
 * **A band's edge is drawn through as many readings as the plot has pixels
 * across**, as `LineChart` draws a line: past that, each pixel column keeps
 * its first, last, highest and lowest reading, so a chart of 100,000
 * readings draws the same picture from a path a fraction of the length.
 *
 * **The plot is read by key.** It takes focus, named by `label` or the caption,
 * and a screen reader calls it a chart, from `role-description-label`, and
 * reads the `keys` part after its summary. The left and right arrows move from
 * reading to reading, Home and End go to the first and the last, and the up
 * and down arrows move among the series of a reading. The tooltip follows,
 * the `live` part says the reading in words once the keys rest, and Escape
 * puts the tooltip away.
 *
 * A negative reading is drawn as zero.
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
 * | Right, Left | Moves to the next or the previous reading. On a right-to-left page, Left moves to the next. |
 * | Down, Up | Moves among the series of the reading. With one series, moves to the next or the previous reading. |
 * | Home, End | Moves to the first or the last reading. |
 * | Page Down, Page Up | Moves a tenth of the readings on or back. |
 * | Enter, Space | Presses the reading shown, which sends `helix-reading-press`. |
 * | Escape | Puts the reading and its tooltip away. |
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @aliases Stacked Area Chart, Composition Chart, Banded Chart
 * @use A total over time and the parts it is made of, such as visits a month by source.
 * @instead line-chart - Series over time that you compare with one another.
 * @instead bar-chart - A comparison across categories, such as signups by channel.
 * @instead donut-chart - Parts of a whole at one moment.
 * @anatomy axis
 * @anatomy gridline
 * @anatomy area
 * @anatomy labels
 * @practice Leave a total column out of the table `for` names. - Every numeric column is a part, so a total column is counted twice.
 * @practice Point `for` at a table on the page, and set `data` only where there is none. - A table reads before any script runs.
 * @documentation https://fusion.dev/design/components/area-chart
 *
 * @slot empty - Content shown in place of the drawing when the table has no readings, such as a link to add the first. Falls back to `empty-text`.
 * @slot error - Content shown after `error-text` while it is set and there are no readings, such as a button that tries again.
 * @slot loading - Content shown in place of the drawing while `loading` is set and there are no readings yet. Falls back to `loading-text`.
 *
 * @event {HelixReadingChangeEvent} helix-reading-change - The reading shown moved, or was put away: `index` is the row, or `-1` for none, with its `label`, the `series` the keys rest on, and the `pointerType` that moved it.
 * @event {HelixReadingPressEvent} helix-reading-press - A reading was clicked, tapped, or pressed with Enter or Space, with the same detail as `helix-reading-change`.
 *
 * @csspart about - What the chart is, how many series and readings it draws, and the ends of its value axis, in `about-label`, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart area - One part's band.
 * @csspart area-hidden - The band of a part a legend hid, closed to nothing where it stood and hidden, so a stylesheet can fade it as it closes. Set alongside `area`.
 * @csspart axis - The numbers of the scale beside the plot, unless `value-axis` is `none`.
 * @csspart baseline - The rule at zero, which is the floor of the drawing.
 * @csspart empty - The words in place of the drawing when the table has no readings: the `empty` slot, falling back to `empty-text`. Not drawn while the table cannot be read yet, on the server and during hydration.
 * @csspart error - The words in place of the drawing while `error-text` is set and there are no readings, followed by the `error` slot. Announced as it appears.
 * @csspart gridline - One rule across the plot, unless `gridlines` is `none`.
 * @csspart gridline-leaving - A rule at a level the scale no longer has, kept hidden at its place on the new scale, so a stylesheet can fade it out as it moves. Set alongside `gridline`.
 * @csspart guide - A rule down the reading a pointer is resting on, moved to it with `translate`, so a stylesheet can glide it from one to the next.
 * @csspart keys - What the keys do on the plot, in `keys-label`, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart label - One reading's name, placed along the row by `--chart-label-start` and `--chart-label-size` with its text centered. Only the names that fit are drawn, the first and the last always.
 * @csspart labels - The row of reading names, which the names share: lay it out as one grid cell they all stand in.
 * @csspart line - The top edge of one part's band.
 * @csspart line-hidden - The top edge of a part a legend hid, hidden. Set alongside `line`.
 * @csspart live - The readout: a polite live region that says the reading the keys moved to. Hide it visually.
 * @csspart loading - The words in place of the drawing while `loading` is set and there are no readings: the `loading` slot, falling back to `loading-text`.
 * @csspart mark - The invisible point the tooltip is anchored to.
 * @csspart overview - What each part came to, in `overview-label`, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart plot - The drawing, which takes focus to be read by key. With nothing to draw, a group named as the chart is, holding the `empty` or `loading` part.
 * @csspart reading - The reading the keys rest on, named with the reading in words, which the plot names with `aria-activedescendant` so a screen reader's focus follows the keys. One pixel square, placed at the reading, so a screen magnifier follows it.
 * @csspart reference-label - One of the `reference-lines`' words, in `reference-label`, over the plot. It carries `data-side`, `above` or `below` the line.
 * @csspart reference-line - The rule at one of the `reference-lines`, moved to its value with `translate`.
 * @csspart references - The `reference-lines` in words, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart sonify - The button that plays the chart as sound, under `sonify`.
 * @csspart summary - The total and each part's share at the latest reading, written as a sentence for screen readers.
 * @csspart svg - The drawing surface the bands sit on.
 * @csspart table - The readings as a table, for a screen reader, rendered only where they were drawn from `data`, a page of them at a time past a few hundred. Hide it visually.
 * @csspart table-pages - Which readings a page of the `table` holds, and the buttons that show the previous and the next page, rendered only while it holds a page. Hide it visually.
 * @csspart tick - One number on the axis, placed with `inset-block-start` at its level.
 * @csspart tick-leaving - A number the scale no longer has, kept `hidden` at its place on the new scale, held inside the plot, so a stylesheet can fade it out as it moves. Set alongside `tick`.
 * @csspart tooltip-anchor - The `Tooltip` element itself.
 * @csspart tooltip-arrow - The bubble's point, forwarded from `Tooltip`.
 * @csspart tooltip-arrow-bottom - The point while the bubble is below the reading, so on its top edge, beside `tooltip-arrow`.
 * @csspart tooltip-arrow-left - The point while the bubble is left of the reading, so on its right edge, beside `tooltip-arrow`.
 * @csspart tooltip-arrow-right - The point while the bubble is right of the reading, so on its left edge, beside `tooltip-arrow`.
 * @csspart tooltip-arrow-top - The point while the bubble is above the reading, so on its bottom edge, beside `tooltip-arrow`.
 * @csspart tooltip-cell - One column's name and value inside the tooltip.
 * @csspart tooltip-cell-current - The cell the up and down arrows rest on, while they rest there. Set alongside `tooltip-cell`.
 * @csspart tooltip-label - The reading's own name inside the tooltip.
 * @csspart tooltip-name - A column's name inside the tooltip.
 * @csspart tooltip-surface - The bubble, forwarded from `Tooltip`.
 * @csspart tooltip-surface-bottom - The bubble while it is below the reading, beside `tooltip-surface`.
 * @csspart tooltip-surface-left - The bubble while it is left of the reading, beside `tooltip-surface`.
 * @csspart tooltip-surface-right - The bubble while it is right of the reading, beside `tooltip-surface`.
 * @csspart tooltip-surface-top - The bubble while it is above the reading, beside `tooltip-surface`.
 * @csspart tooltip-value - A column's value inside the tooltip.
 * @csspart x-name - The title of the axis along the bottom, from `x-title`.
 * @csspart y-name - The title of the axis up the side, from `y-title`.
 *
 * @cssproperty --area-chart-axis - The width of the axis, in `ch`, set from the widest number on it. Written by the component on the axis.
 * @cssproperty --chart-label-size - How much of the row a reading's name has room for, as a percentage. Written by the component on each `label`.
 * @cssproperty --chart-label-start - Where a reading name's room starts along the row, as a percentage from the inline start. Written by the component on each `label`.
 *
 * @cssstate active - While a reading is shown, under the pointer or the keys, with its tooltip open.
 * @cssstate empty - While the `empty` part stands in the plot.
 * @cssstate error - While the `error` part stands in the plot.
 * @cssstate loading - While the `loading` part stands in the plot.
 */
@customElement('helix-headless-area-chart')
export class HelixHeadlessAreaChart extends MixinChartAxes(
  MixinChartStatus(MixinChartSource(HelixElement)),
) {
  protected static override markRules = [MIRROR_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-area-chart': { totalLabel: 'Summe' } })`.
   */
  static words = 'helix-area-chart'

  /**
   * How the readings are spaced along the axis. `time` puts each as far from
   * the last as its instant is, so a missing week is a longer slope. It reads
   * the `<time datetime>` in each row's header, and the rows run oldest first.
   * Absent spaces them evenly.
   */
  @property({ attribute: 'category-scale' })
  categoryScale?: 'time'

  /**
   * How a band's edge gets from one reading to the next.
   *
   * Three values, and the class doc argues for each: `straight` is absent and
   * is the default, `smooth` is for a stack read as a shape and is the one that
   * can draw a part as less than nothing, `step` is for a quantity that changes
   * at a moment and is ordered the way `straight` is.
   *
   * Absent rather than defaulted because a reflecting property with a default
   * writes its attribute onto every host, including the ones nobody configured.
   * The resting value therefore lives in the render, as `curve ?? 'straight'`.
   *
   * **`LineChart` and `Sparkline` rest at `smooth` and are not disagreeing.** A
   * line claims a position, so the bounded invention a monotone cubic makes is
   * a reading aid and costs nothing. A band claims an amount, and two sums
   * smoothed independently can cross, so the same aid here draws a part as less
   * than nothing. Same axis, different mark, different resting value.
   */
  @property({ reflect: true })
  curve?: Curve

  /** @internal Where the readings stand along the plot, which the pointer finds the nearest by. */
  get axisPlaces(): AxisPlaces {
    return this.names.places(this.sourceRows)
  }

  /**
   * Sends the reading's moves and presses as `helix-reading-change` and
   * `helix-reading-press`, which the pointer hears. Here and not in a
   * constructor, where the manifest's analyzer reads the assignment as a
   * member of this class.
   */
  override connectedCallback(): void {
    super.connectedCallback()
    this.pointer.onReading = (heard, detail) =>
      this.dispatchEvent(
        heard === 'press'
          ? new HelixReadingPressEvent(detail)
          : new HelixReadingChangeEvent(detail),
      )
  }

  /**
   * Which rules are drawn across the plot, if any.
   *
   * Absent rules the levels, as `value` does, and `none` draws no rules. The
   * same values `LineChart` takes, with the same fallback: a bare `gridlines`,
   * or anything unrecognized, rules the levels, and `category` rules each
   * reading whose name is drawn. Drawn over the bands
   * rather than under them, because the bands are opaque and a rule under one is
   * a rule nobody sees.
   */
  @property()
  gridlines?: 'both' | 'category' | 'none' | 'value'

  /**
   * The top of the value axis, which replaces the data's highest reading and
   * is kept exactly. A reading above it is drawn past the plot's edge.
   */
  @property({ type: Number })
  max?: number

  /**
   * The bottom of the value axis, which replaces the data's lowest reading
   * and is kept exactly. Set it, with `max`, to draw several charts on one
   * scale or against a known range. A reading below it is drawn past the
   * plot's edge.
   */
  @property({ type: Number })
  min?: number

  /**
   * Draws every band from zero, in front of the next, so a band's height is
   * its own part's amount and not its place in a stack.
   *
   * Absent stacks the parts, so the top edge is the total. Set, the first
   * column is in front and the scale fits the largest part. Reflected, because
   * the styled tier lets the bands behind show through the ones in front.
   */
  @property({ reflect: true, type: Boolean })
  overlap = false

  /**
   * What each part came to, the `overview` part, which describes the plot
   * after the summary. `{series}` is the part's name, `{count}` how many
   * readings it has, and `{first}`, `{last}`, `{high}` and `{low}` its first,
   * last, highest and lowest readings, each written as the table writes it.
   * A part of fewer than two readings is left out.
   */
  @words
  @property({ attribute: 'overview-label' })
  overviewLabel =
    '{series}: {count, plural, one {# reading} other {# readings}}, from {first} to {last}, highest {high}, lowest {low}'

  /**
   * Lines across the plot at values to measure the readings against, such as
   * a target: `reference-lines="500 Target; 320 Last year"`. Each is a value, a
   * space, and its name, with `;` between two. Write the value as `1000`, since
   * an entry that does not start with a number is left out. As a property, it
   * also takes a list of `{ value, label }`.
   *
   * The scale stretches to hold every line, unless `min` or `max` sets its
   * end, and a line past a set end is left out. So is a line below zero, where
   * no area reaches. With `share`, a value is a part of the whole, from 0 to 1,
   * as in `0.5 Half`. Each line is named beside it and in the chart's
   * description, as `reference-label` says.
   */
  @property({ attribute: 'reference-lines' })
  override referenceLines?: ReferenceLine[] | string

  /**
   * Draws each reading as a hundred percent, so each band shows its share of
   * the total.
   *
   * Absent stacks the amounts, so the top edge is the total. Set, every reading
   * fills the height and the bands are shares of it.
   */
  @property({ reflect: true, type: Boolean })
  share = false

  /**
   * The summary's sentence. `{reading}` is the latest reading's name,
   * `{totalLabel}` the name for the sum, `{total}` the sum, written in the
   * locale, and `{shares}` each part's share, listed as the locale lists.
   */
  @words
  @property({ attribute: 'summary-label' })
  summaryLabel = '{reading}: {totalLabel} {total}; {shares}.'

  /**
   * The name for the sum of the parts, shown in the tooltip and the summary.
   */
  @words
  @property({ attribute: 'total-label' })
  totalLabel = 'Total'

  /**
   * Whether the scale's numbers are drawn beside the plot, the `axis` part.
   *
   * Absent draws them, at the levels `gridlines` rules: amounts, or
   * percentages under `share`. `none` draws no axis, for bands read as a
   * composition, where the tooltip and the table hold every reading.
   *
   * Reflected, because the stylesheet gives the axis a column of its own unless
   * this is `none`, and undefaulted, so a host carries only what you wrote.
   */
  @property({ attribute: 'value-axis', reflect: true })
  valueAxis?: 'none'

  /** Whether the axis is drawn, which is every value but `none`. */
  protected get drawsAxis(): boolean {
    return this.valueAxis !== 'none'
  }

  private warnedAboutNegatives = false

  /** The scale drawn before this one, whose levels the axis and the rules leave from. */
  private readonly scaleBefore = new ScaleMemory()

  /** The scale before the one this render draws, from `scaleBefore`. */
  private domainBefore: readonly [number, number] | undefined

  /**
   * Measures the axis and says which reading names fit on it, which are the
   * names drawn and the readings `category` gridlines rule.
   */
  private readonly names = new CategoryAxisController(this)

  /** Measures the plot and says how many levels its scale has room for. */
  private readonly levels = new PlotLevelsController(this)

  /** Whether the levels are ruled, which is every value but `category` and `none`. */
  protected get rulesValue(): boolean {
    return this.gridlines !== 'category' && this.gridlines !== 'none'
  }

  /** Whether each reading is ruled, which only two values ask for. */
  protected get rulesCategory(): boolean {
    return this.gridlines === 'both' || this.gridlines === 'category'
  }

  /**
   * The table as parts of a total.
   *
   * Read from the rows rather than from `series`, because `series` drops a
   * column's empty cells and so numbers each column's readings on its own: a
   * blank in one column would slide every reading after it one place left, and
   * a sum across columns would then add different months together. A blank is
   * none of that part, which is what a blank in a breakdown means.
   */
  protected get stack(): AreaStack {
    /* **Held against the rows, the parts shown and the two modes**, since the
       pointer renders on every move and the stack is a sum over every row: at
       100,000 rows it was rebuilt on each move of the pointer. */
    const rows = this.sourceRows
    const key = `${this.share} ${this.overlap} ${this.plottedColumns
      .map((column) => (this.showsSeries(this.columnName(column)) ? 1 : 0))
      .join('')}`
    if (this.stacked?.rows === rows && this.stacked.key === key) {
      return this.stacked.stack
    }
    const stack = this.stackOf(rows)
    this.stacked = { key, rows, stack }
    return stack
  }

  /** The stack last worked out, and the rows and the key it was worked out for. */
  private stacked: { key: string; rows: Row[]; stack: AreaStack } | undefined

  /** The stack of these rows, worked out afresh. */
  private stackOf(rows: Row[]): AreaStack {
    /* The mixin's, rather than a third copy of the same filter: the tooltip
       reads it too, through `seriesOf`, and a chart whose bands and whose
       bubble disagreed about which column is which is the fault that made it
       shared. */
    const columns = this.plottedColumns
    const names = columns.map((column) => this.columnName(column))
    /* A part a legend hid is none of the total, so its band closes and the
       top edge is the sum of the parts still drawn. It keeps its place, and so
       its color. */
    const values = columns.map((column, depth) => {
      const shown = this.showsSeries(names[depth] ?? '')
      return rowValues(rows, column).map((one) => {
        if (!shown) {
          return 0
        }
        const value = one ?? 0
        if (value < 0) {
          this.warnNegative()
        }
        return Math.max(0, value)
      })
    })
    const totals = Array.from({ length: rows.length }, (_, index) =>
      values.reduce((sum, column) => sum + (column[index] ?? 0), 0),
    )
    const drawn = this.share
      ? values.map((column) =>
          column.map((value, index) => {
            const total = totals[index] ?? 0
            return total > 0 ? value / total : 0
          }),
        )
      : values
    const layers: number[][] = []
    let running: number[] = new Array(rows.length).fill(0)
    for (const column of drawn) {
      running = this.overlap ? column : running.map((sum, index) => sum + (column[index] ?? 0))
      layers.push(running)
    }
    return {
      columns,
      layers,
      names,
      totals,
      values,
    }
  }

  /**
   * Says once that a reading was below zero, and what was drawn instead.
   *
   * Once per element, and in a browser only: a server render warning per
   * request is one nobody can act on.
   */
  private warnNegative(): void {
    if (this.warnedAboutNegatives || typeof window === 'undefined') {
      return
    }
    this.warnedAboutNegatives = true
    /* The subject is interpolated and the recommendation is a family rather
       than a tag. A tag written out would be one tier's, so a headless consumer
       was being sent to an element their package does not register, and
       interpolating a second one here would make this a composition to the
       rules that read `tag()`. */
    reportRuntime({
      kind: 'negative-value',
      message:
        `<${this.localName}> read a negative number and drew it as none. Its bands are parts of a ` +
        'total, and a part cannot be less than nothing: a band drawn below its neighbor would say ' +
        'the part took some of the one beneath it away. A series that crosses zero is a line, so ' +
        'reach for the line chart in this tier instead.',
      tag: this.localName,
    })
  }

  protected override render(): TemplateResult {
    const rows = this.sourceRows
    const stack = this.stack
    if (rows.length === 0 || stack.columns.length === 0) {
      return html`${this.renderEmpty()}${LABELS_KEPT}${this.renderTitles()}`
    }
    const top = this.topOf(stack)
    /* Room above the highest total wherever the scale is drawn, for the
       reason `LineChart` gives. A share fills the height by definition, and
       its top is 100 percent, already a level. */
    /* Raised to the highest of the reference lines. The bands stand on zero,
       so one below it is off the scale. */
    const extent: [number, number] = this.share
      ? [0, 1]
      : [0, Math.max(top > 0 ? top : 1, this.withReferences([0, 0])[1])]
    const pad = (span: [number, number]): [number, number] =>
      !this.share && (this.drawsAxis || this.rulesValue) ? headroom(span, this.levels.count) : span
    /* A share is the whole, from 0 to 1, whatever `min` and `max` say. */
    const domain = this.share ? extent : boundedDomain(extent, this.min, this.max, pad)
    const { x, y } = this.scalesOf(domain, rows.length)
    this.domainBefore = this.scaleBefore.before(domain)
    return html`${this.drawsAxis ? this.renderAxis(y, domain) : nothing}${this.renderPlot(stack, rows.length, x, y, domain)}
      ${this.renderLabels(this.labelsOf(rows))}${this.renderTitles()} ${this.renderSummary(stack, rows)}${
        /* A share's axis is the whole, which the summary already says. */
        this.share
          ? nothing
          : this.renderAbout({
              count: rows.length,
              first: this.labelsOf(rows)[0] ?? '',
              high: domain[1],
              last: this.labelsOf(rows).at(-1) ?? '',
              low: domain[0],
              series: stack.names.filter((name) => this.showsSeries(name)).length,
            })
      }${this.renderOverview(stack, rows)}${this.renderReferenceWords(this.referenceScale(y, domain))}${this.renderKeys()}${this.renderSonify()}${this.renderTable()}`
  }

  /** The highest edge of each stack, held by stack, since it is a walk over every reading. */
  private readonly tops = new WeakMap<AreaStack, number>()

  /** The highest a stack reaches: its largest part under `overlap`, all of it under `share`, and its largest total otherwise. */
  private topOf(stack: AreaStack): number {
    let top = this.tops.get(stack)
    if (top === undefined) {
      top = this.overlap
        ? Math.max(0, ...stack.layers.map(highest))
        : this.share
          ? 1
          : highest(stack.totals)
      this.tops.set(stack, top)
    }
    return top
  }

  /** The reading names, held by rows, which a render the pointer asks for would map again. */
  private labeled: { labels: string[]; rows: Row[] } | undefined

  private labelsOf(rows: Row[]): string[] {
    if (this.labeled?.rows !== rows) {
      this.labeled = { labels: rowLabels(rows), rows }
    }
    return this.labeled.labels
  }

  /**
   * The two scales, held while the domain and the count are the same, so a
   * render the pointer asks for draws with the scales the bands were made
   * with and every band's path is held.
   */
  private scales:
    | {
        count: number
        domain: [number, number]
        places: AxisPlaces
        x: (value: number) => number
        y: (value: number) => number
      }
    | undefined

  private scalesOf(
    domain: [number, number],
    count: number,
  ): { x: (value: number) => number; y: (value: number) => number } {
    const held = this.scales
    const places = this.axisPlaces
    if (
      held &&
      held.places === places &&
      held.count === count &&
      held.domain[0] === domain[0] &&
      held.domain[1] === domain[1]
    ) {
      return held
    }
    /* In the middle of each reading's slot, for the reason `LineChart` gives:
       the names underneath are a row of equal columns, and a reading at the
       edge of the box sits half a slot away from its own name. */
    this.scales = {
      count,
      domain,
      places,
      x: (at) => (places.center(at) / 100) * PLOT_WIDTH,
      y: linear(domain, [PLOT_HEIGHT, 0]),
    }
    return this.scales
  }

  /** How a level of the scale is written: an amount, or a percentage under `share`. */
  private get formatLevel(): (value: number) => string {
    const locale = wordsLocale(this)
    const percent = percentIn(locale)
    return this.share ? (value) => percent.format(value) : formatNumbers(locale)
  }

  /** The value scale as `reference-lines` is drawn against it. */
  private referenceScale(
    y: (value: number) => number,
    domain: readonly [number, number],
  ): ReferenceScale {
    return {
      domain,
      format: this.formatLevel,
      place: (value) => (y(value) / PLOT_HEIGHT) * 100,
      room: this.levels.lineRoom,
    }
  }

  /**
   * The scale's numbers beside the plot, unless `value-axis` is `none`: amounts written
   * in the chart's locale, or percentages under `share`. A seam, so a
   * subclass can write the numbers its own way, such as a currency.
   */
  protected renderAxis(y: (value: number) => number, domain: [number, number]): TemplateResult {
    return drawValueAxis(
      domain,
      (value) => (y(value) / PLOT_HEIGHT) * 100,
      this.formatLevel,
      (widest) => `--area-chart-axis: ${widest}ch`,
      this.domainBefore,
      this.levels.count,
    )
  }

  /**
   * The bands, behind a seam the styled tier can move.
   *
   * **Each band is drawn as everything beneath its top edge, the widest first.**
   * The next one down then covers the lower part of it, so what shows of each is
   * the strip between its edge and the edge below. Drawing each band as its own
   * closed strip would need the edge below traced backwards, and a curve traced
   * backwards is not guaranteed to be the same curve: the two would part by a
   * hairline and the page would show through between every pair.
   */
  protected renderPlot(
    stack: AreaStack,
    count: number,
    x: (value: number) => number,
    y: (value: number) => number,
    domain: [number, number],
  ): TemplateResult {
    const order = stack.layers.map((_, depth) => depth).reverse()
    const described = [
      this.named ? 'helix-chart-summary' : '',
      this.share ? '' : CHART_ABOUT,
      this.overviewWords(stack, this.sourceRows) === '' ? '' : CHART_OVERVIEW,
      this.saysReferences(this.referenceScale(y, domain)) ? CHART_REFERENCES : '',
      this.keysLabel === '' ? '' : CHART_KEYS,
    ].filter(Boolean)
    return html`<div
      aria-describedby=${described.length > 0 ? described.join(' ') : nothing}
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
        data-mirror
        preserveAspectRatio="none"
        viewBox="0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}"
        xmlns="http://www.w3.org/2000/svg"
      >
        ${order.map((depth) =>
          this.renderLayer(
            stack.layers[depth] ?? [],
            depth,
            x,
            y,
            !this.showsSeries(stack.names[depth] ?? ''),
          ),
        )}
        ${this.renderGridlines(x, y, domain, count)}
        <line part="baseline" x1="0" x2=${PLOT_WIDTH} y1=${PLOT_HEIGHT} y2=${PLOT_HEIGHT} />
        ${this.renderReferences(this.referenceScale(y, domain))}
        ${this.renderGuide(x)}
      </svg>
      ${this.renderReferenceLabels(this.referenceScale(y, domain))}
      ${this.renderTooltip(stack, y)}
    </div>`
  }

  /**
   * One band: everything under its top edge, and the edge itself.
   *
   * `hidden` is a part a legend hid, which the stack has already closed to
   * nothing where it stood. Its band and edge stay, with `area-hidden` and
   * `line-hidden` and `visibility="hidden"`, so a stylesheet can fade them as
   * the band closes and the bands above settle onto it.
   */
  protected renderLayer(
    layer: number[],
    depth: number,
    x: (value: number) => number,
    y: (value: number) => number,
    hidden = false,
  ): TemplateResult | typeof nothing {
    const { path, wash } = this.edgeOf(layer, x, y)
    if (path === '') {
      return nothing
    }
    const index = seriesIndex(depth)
    return svg`<path
        d=${wash}
        data-series=${index}
        part="area${hidden ? ' area-hidden' : ''}"
        style="--chart-series: var(--chart-series-${index})"
        visibility=${hidden ? 'hidden' : nothing}
      /><path
        d=${path}
        data-series=${index}
        fill="none"
        part="line${hidden ? ' line-hidden' : ''}"
        style="--chart-series: var(--chart-series-${index})"
        visibility=${hidden ? 'hidden' : nothing}
      />`
  }

  /**
   * Each band's edge and wash, held against the layer, the scales, the curve
   * and the plot's width they were drawn with, so a render the pointer asks
   * for draws no path again.
   */
  private readonly edges = new WeakMap<
    number[],
    {
      columns: number
      curve: Curve
      path: string
      wash: string
      x: (value: number) => number
      y: (value: number) => number
    }
  >()

  /**
   * A band's top edge as a path, and the wash under it closed along the floor.
   *
   * **Through the readings the plot's pixels can show**, as `LineChart`'s
   * lines are: `columnPoints` keeps the first, the last, the highest and the
   * lowest reading of each pixel column, so the edge looks the same and a
   * band of 100,000 readings is a path of a few thousand points.
   */
  private edgeOf(
    layer: number[],
    x: (value: number) => number,
    y: (value: number) => number,
  ): { path: string; wash: string } {
    const curve = this.curve ?? 'straight'
    /* The device's pixels across the plot, or the window's before the plot
       is measured, for the reason `LineChart` gives. */
    const across = this.names.measured || globalThis.innerWidth || 0
    const columns = Math.round(across * (globalThis.devicePixelRatio || 1))
    const held = this.edges.get(layer)
    if (held && held.x === x && held.y === y && held.curve === curve && held.columns === columns) {
      return held
    }
    const points: Point[] = layer.map((value, index) => [x(index), y(value)])
    const path = linePath(columnPoints(points, columns, PLOT_WIDTH), curve)
    const first = points[0]
    const last = points.at(-1)
    const wash =
      path === '' || !first || !last
        ? ''
        : `${path}L${last[0]},${PLOT_HEIGHT}L${first[0]},${PLOT_HEIGHT}Z`
    this.edges.set(layer, { columns, curve, path, wash, x, y })
    return { path, wash }
  }

  /** The grid, or nothing, at the levels `ticks` picks and through each reading whose name is drawn. */
  protected renderGridlines(
    x: (value: number) => number,
    y: (value: number) => number,
    domain: [number, number],
    count: number,
  ): TemplateResult | typeof nothing {
    if (!this.rulesValue && !this.rulesCategory) {
      return nothing
    }
    const down = this.rulesCategory
      ? this.names
          .place(this.sourceRows)
          .filter((one) => one.at < count)
          .map(
            ({ at }) =>
              svg`<line part="gridline" x1=${x(at)} x2=${x(at)} y1="0" y2=${PLOT_HEIGHT} />`,
          )
      : []
    /* The floor is the baseline's, and a gridline drawn on top of it is the
       same rule twice. */
    /* Keyed by level and moved by `translate`, so a rule a new scale keeps
       moves to its new level, and one it drops stays hidden for its fade. */
    const across = this.rulesValue
      ? repeat(
          levelsOf(domain, this.domainBefore, this.levels.count).filter(
            ({ level }) => level > domain[0],
          ),
          (one) => one.level,
          ({ leaving, level }) =>
            svg`<line
              part="gridline${leaving ? ' gridline-leaving' : ''}"
              style=${`translate: 0 ${leaving ? heldInside(y(level)) : y(level)}px`}
              visibility=${leaving ? 'hidden' : nothing}
              x1="0"
              x2=${PLOT_WIDTH}
              y1="0"
              y2="0"
            />`,
        )
      : nothing
    return svg`${down}${across}`
  }

  /**
   * A rule down the reading the tooltip is about.
   *
   * Over the bands rather than under them, which is the one place this differs
   * from `LineChart`: a line leaves the ground showing, and a stack does not.
   */
  protected renderGuide(x: (value: number) => number): TemplateResult | typeof nothing {
    const at = this.pointer.at
    if (at < 0) {
      return nothing
    }
    /* At the plot's start and moved by `translate`, a property a stylesheet
       can transition in every engine, which the `x1` attribute is not. */
    return svg`<line
      part="guide"
      style=${`translate: ${x(at)}px 0`}
      x1="0"
      x2="0"
      y1="0"
      y2=${PLOT_HEIGHT}
    />`
  }

  /**
   * The reading names, as HTML beside the drawing so they do not scale with it:
   * the names that fit, each in the room `--chart-label-start` and
   * `--chart-label-size` place along the axis, as `LineChart` draws them.
   */
  protected renderLabels(readings: string[]): TemplateResult {
    return html`<div aria-hidden="true" part="labels">
      ${this.names.place(this.sourceRows).map(
        ({ at, size, start }) =>
          html`<span
              part="label"
              style="--chart-label-start: ${start}%; --chart-label-size: ${size}%"
              >${readings[at]}</span
            >`,
      )}
    </div>`
  }

  /**
   * What a reader who cannot see the bands is told.
   *
   * The latest reading, because that is the question a composition is asked
   * first, and the table has every other one. Each part in the table's order,
   * which is the legend's and the bands' order, so the words and the picture
   * name the parts the same way round.
   */
  protected renderSummary(stack: AreaStack, rows: Row[]): TemplateResult {
    const last = rows.length - 1
    const total = stack.totals[last] ?? 0
    const locale = wordsLocale(this)
    const shares = stack.names.flatMap((name, depth) =>
      this.showsSeries(name)
        ? [
            `${name} ${percentIn(locale).format(total > 0 ? (stack.values[depth]?.[last] ?? 0) / total : 0)}`,
          ]
        : [],
    )
    const named = this.named ? `${this.named}, ` : ''
    /* One string and one text node: a space standing alone between two
       bindings is a text node of its own, which Chromium's description drops,
       and the summary was read as "Total14". */
    const said = `${named}${formatWords(this, 'summaryLabel', {
      reading: rows[last]?.label ?? '',
      shares: new Intl.ListFormat(locale, { style: 'short', type: 'unit' }).format(shares),
      total,
      totalLabel: this.totalLabel,
    })}`
    return html`<p id="helix-chart-summary" part="summary">${said}</p>`
  }

  /** The overview's words last written, held against the stack, the rows and the words. */
  private overviewed: { key: string; rows: Row[]; stack: AreaStack; words: string } | undefined

  /**
   * What each part shown came to, as `overview-label` says it, from the
   * part's own readings as the table holds them.
   * Held, since the highest and the lowest are a walk over every reading.
   */
  private overviewWords(stack: AreaStack, rows: Row[]): string {
    const key = [this.overviewLabel, wordsLocale(this)].join(' ')
    const held = this.overviewed
    if (held?.stack === stack && held.rows === rows && held.key === key) {
      return held.words
    }
    const said = stack.columns.flatMap((column, depth) => {
      const name = stack.names[depth] ?? ''
      if (!this.showsSeries(name)) {
        return []
      }
      const slots = rowValues(rows, column)
      const places = overviewOf(slots)
      if (places === undefined) {
        return []
      }
      const write = (at: number): string => rows[at]?.cells[column]?.text ?? ''
      return [
        formatWords(this, 'overviewLabel', {
          count: places.count,
          first: write(places.first),
          high: write(places.high),
          last: write(places.last),
          low: write(places.low),
          series: name,
        }),
      ]
    })
    const words = said.length === 0 ? '' : `${said.join('; ')}.`
    this.overviewed = { key, rows, stack, words }
    return words
  }

  /**
   * The `overview` part: what each part came to, which the plot names with
   * `aria-describedby` after the summary. `hidden`, since it is read through
   * the description. Nothing where no part has two readings.
   */
  protected renderOverview(stack: AreaStack, rows: Row[]): TemplateResult | typeof nothing {
    const words = this.overviewWords(stack, rows)
    return words === ''
      ? nothing
      : html`<p hidden id=${CHART_OVERVIEW} part="overview">${words}</p>`
  }

  /**
   * The rows the tooltip reads, with each part's share and the total added.
   *
   * The total is a cell of its own with no number on it, so the tooltip gives it
   * no series color: it is the sum of the bands, not a band.
   */
  private tallied(rows: Row[], stack: AreaStack): Row[] {
    /* Held, since the pointer renders on every move and this is a new row
       for every reading. */
    const key = [wordsLocale(this), this.totalLabel].join(' ')
    const held = this.tallies
    if (held?.rows === rows && held.stack === stack && held.key === key) {
      return held.tallied
    }
    const tallied = this.tally(rows, stack)
    this.tallies = { key, rows, stack, tallied }
    return tallied
  }

  /** The rows the tooltip last read, and the rows, stack and words they were made from. */
  private tallies: { key: string; rows: Row[]; stack: AreaStack; tallied: Row[] } | undefined

  /**
   * Each row with its total, and each part's share under `share`, built when
   * the tooltip asks for the row: built ahead, it was a second copy of every
   * reading.
   */
  private tally(rows: Row[], stack: AreaStack): Row[] {
    const locale = wordsLocale(this)
    const format = formatNumbers(locale)
    const shape = rowShape(rows)
    const cells = (index: number): RowCell[] => {
      const row = rows[index] as Row
      const total = stack.totals[index] ?? 0
      return [
        ...row.cells.map((cell, column) =>
          this.share && cell.value !== undefined && stack.columns.includes(column) && total > 0
            ? {
                ...cell,
                text: `${cell.text} (${percentIn(locale).format(Math.max(0, cell.value) / total)})`,
              }
            : cell,
        ),
        { name: this.totalLabel, text: format(total) },
      ]
    }
    const heading = (index: number): RowHeading => {
      const { label, when } = rows[index] as Row
      return when ? { label, when } : { label }
    }
    return lazyRows(rows.length, heading, cells, {
      names: [...shape.names, this.totalLabel],
      numeric: [...shape.numeric, false],
    })
  }

  /** What a pointer resting on a reading shows, above the top of the stack. */
  protected renderTooltip(
    stack: AreaStack,
    y: (value: number) => number,
  ): TemplateResult | typeof nothing {
    const at = this.pointer.at
    const rows = this.tallied(this.sourceRows, stack)
    if (at < 0) {
      return drawTooltip(rows, at, this.tag('tooltip'), undefined, undefined, this.pointer)
    }
    return drawTooltip(
      rows,
      at,
      this.tag('tooltip'),
      {
        placement: 'top',
        x: `${this.axisPlaces.center(at)}%`,
        y: `${y(Math.max(0, ...stack.layers.map((layer) => layer[at] ?? 0)))}%`,
      },
      (cell) => this.seriesOf(cell),
      this.pointer,
    )
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-area-chart': HelixHeadlessAreaChart
  }
}
