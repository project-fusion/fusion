import {
  CategoryAxisController,
  CHART_PLOT,
  type Curve,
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
  levelsOf,
  linear,
  linePath,
  MIRROR_RULE,
  MixinChartSource,
  MixinChartStatus,
  PLOT_HEIGHT,
  PLOT_WIDTH,
  type Point,
  type Row,
  reportRuntime,
  ScaleMemory,
  seriesIndex,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { html, nothing, svg, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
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
 * Use this chart to show the composition: it measures from zero and stacks
 * the series. Use `LineChart` with `area` to show how each series moved: it
 * measures from the data's own range and fills each series down to the floor
 * of that range, so the fills overlap and a small change still shows.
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
 * compare the parts with each other. The scale then fits the largest part.
 *
 * The scale's numbers stand beside the plot, at the levels the gridlines
 * rule: amounts in `locale`, or percentages under `share`. The top of the
 * scale is a level above the highest total. `value-axis="none"` and
 * `gridlines="none"` take them away, for bands read as a composition.
 *
 * The drawing is hidden from screen readers. The text summary gives the latest
 * reading's total and each part's share of it, and the table beside the chart
 * has every number.
 *
 * **The plot is read by key.** It takes focus, named by `label` or the caption.
 * The left and right arrows move from reading to reading, Home and End go to
 * the first and the last, and the up and down arrows move among the series of
 * a reading. The tooltip follows, the `live` part says the reading in words,
 * and Escape puts the tooltip away.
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
 * @csspart area - One part's band.
 * @csspart area-hidden - The band of a part a legend hid, closed to nothing where it stood and hidden, so a stylesheet can fade it as it closes. Set alongside `area`.
 * @csspart axis - The numbers of the scale beside the plot, unless `value-axis` is `none`.
 * @csspart baseline - The rule at zero, which is the floor of the drawing.
 * @csspart empty - The words in place of the drawing when the table has no readings: the `empty` slot, falling back to `empty-text`. Not drawn while the table cannot be read yet, on the server and during hydration.
 * @csspart error - The words in place of the drawing while `error-text` is set and there are no readings, followed by the `error` slot. Announced as it appears.
 * @csspart gridline - One rule across the plot, unless `gridlines` is `none`.
 * @csspart gridline-leaving - A rule at a level the scale no longer has, kept hidden at its place on the new scale, so a stylesheet can fade it out as it moves. Set alongside `gridline`.
 * @csspart guide - A rule down the reading a pointer is resting on, moved to it with `translate`, so a stylesheet can glide it from one to the next.
 * @csspart label - One reading's name, placed along the row by `--chart-label-start` and `--chart-label-size` with its text centered. Only the names that fit are drawn, the first and the last always.
 * @csspart labels - The row of reading names, which the names share: lay it out as one grid cell they all stand in.
 * @csspart line - The top edge of one part's band.
 * @csspart line-hidden - The top edge of a part a legend hid, hidden. Set alongside `line`.
 * @csspart live - The readout: a polite live region that says the reading the keys moved to. Hide it visually.
 * @csspart loading - The words in place of the drawing while `loading` is set and there are no readings: the `loading` slot, falling back to `loading-text`.
 * @csspart mark - The invisible point the tooltip is anchored to.
 * @csspart plot - The drawing, which takes focus to be read by key. With nothing to draw, a group named as the chart is, holding the `empty` or `loading` part.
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
export class HelixHeadlessAreaChart extends MixinChartStatus(MixinChartSource(HelixElement)) {
  protected static override markRules = [MIRROR_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-area-chart': { totalLabel: 'Summe' } })`.
   */
  static words = 'helix-area-chart'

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
    const rows = this.sourceRows
    /* The mixin's, rather than a third copy of the same filter: the tooltip
       reads it too, through `seriesOf`, and a chart whose bands and whose
       bubble disagreed about which column is which is the fault that made it
       shared. */
    const columns = this.plottedColumns
    const names = columns.map((column) => this.columnName(column))
    /* A part a legend hid is none of the total, so its band closes and the
       top edge is the sum of the parts still drawn. It keeps its place, and so
       its color. */
    const values = columns.map((column, depth) =>
      rows.map((row) => {
        if (!this.showsSeries(names[depth] ?? '')) {
          return 0
        }
        const value = row.cells[column]?.value ?? 0
        if (value < 0) {
          this.warnNegative()
        }
        return Math.max(0, value)
      }),
    )
    const totals = rows.map((_, index) =>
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
    let running = rows.map(() => 0)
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
      return html`${this.renderEmpty()}${LABELS_KEPT}`
    }
    const top = this.overlap
      ? Math.max(0, ...stack.layers.map(highest))
      : this.share
        ? 1
        : highest(stack.totals)
    /* Room above the highest total wherever the scale is drawn, for the
       reason `LineChart` gives. A share fills the height by definition, and
       its top is 100 percent, already a level. */
    const extent: [number, number] = [0, top > 0 ? top : 1]
    const domain = !this.share && (this.drawsAxis || this.rulesValue) ? headroom(extent) : extent
    const y = linear(domain, [PLOT_HEIGHT, 0])
    this.domainBefore = this.scaleBefore.before(domain)
    /* In the middle of each reading's slot, for the reason `LineChart` gives:
       the names underneath are a row of equal columns, and a reading at the
       edge of the box sits half a slot away from its own name. */
    const slot = PLOT_WIDTH / rows.length
    const x = linear([0, Math.max(rows.length - 1, 1)], [slot / 2, PLOT_WIDTH - slot / 2])
    return html`${this.drawsAxis ? this.renderAxis(y, domain) : nothing}${this.renderPlot(stack, rows.length, x, y, domain)}
      ${this.renderLabels(rows.map((row) => row.label))} ${this.renderSummary(stack, rows)}${this.renderSonify()}${this.renderTable()}`
  }

  /**
   * The scale's numbers beside the plot, unless `value-axis` is `none`: amounts written
   * in the chart's locale, or percentages under `share`. A seam, so a
   * subclass can write the numbers its own way, such as a currency.
   */
  protected renderAxis(y: (value: number) => number, domain: [number, number]): TemplateResult {
    const locale = wordsLocale(this)
    const percent = percentIn(locale)
    return drawValueAxis(
      domain,
      (value) => (y(value) / PLOT_HEIGHT) * 100,
      this.share ? (value) => percent.format(value) : formatNumbers(locale),
      (widest) => `--area-chart-axis: ${widest}ch`,
      this.domainBefore,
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
    return html`<div
      aria-describedby=${this.named ? 'helix-chart-summary' : nothing}
      aria-label=${this.named || nothing}
      aria-labelledby=${this.named ? nothing : 'helix-chart-summary'}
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
        ${this.renderGuide(x)}
      </svg>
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
    const points: Point[] = layer.map((value, index) => [x(index), y(value)])
    const path = linePath(points, this.curve ?? 'straight')
    if (path === '') {
      return nothing
    }
    const index = seriesIndex(depth)
    const first = points[0] as Point
    const last = points.at(-1) as Point
    const wash = `${path}L${last[0]},${PLOT_HEIGHT}L${first[0]},${PLOT_HEIGHT}Z`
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
          levelsOf(domain, this.domainBefore).filter(({ level }) => level > domain[0]),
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

  /**
   * The rows the tooltip reads, with each part's share and the total added.
   *
   * The total is a cell of its own with no number on it, so the tooltip gives it
   * no series color: it is the sum of the bands, not a band.
   */
  private tallied(rows: Row[], stack: AreaStack): Row[] {
    const locale = wordsLocale(this)
    const format = formatNumbers(locale)
    return rows.map((row, index) => {
      const total = stack.totals[index] ?? 0
      return {
        ...row,
        cells: [
          ...row.cells.map((cell, column) =>
            this.share && cell.value !== undefined && stack.columns.includes(column) && total > 0
              ? {
                  ...cell,
                  text: `${cell.text} (${percentIn(locale).format(Math.max(0, cell.value) / total)})`,
                }
              : cell,
          ),
          { name: this.totalLabel, text: format(total) },
        ],
      }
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
    const slot = 100 / rows.length
    return drawTooltip(
      rows,
      at,
      this.tag('tooltip'),
      {
        placement: 'top',
        x: `${at * slot + slot / 2}%`,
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
