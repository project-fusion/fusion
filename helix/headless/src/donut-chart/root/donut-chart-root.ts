import {
  CHART_KEYS,
  CHART_PLOT,
  customElement,
  DONUT_GAP,
  type DonutRing,
  type DonutShare,
  donutBearing,
  donutEdge,
  donutRing,
  donutSeam,
  donutShares,
  drawTooltip,
  HelixElement,
  HelixReadingChangeEvent,
  HelixReadingPressEvent,
  MIRROR_RULE,
  MixinChartSource,
  MixinChartStatus,
  percentIn,
  type Row,
  rowsWithShare,
  seriesIndex,
  sliceLabelAt,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { html, nothing, svg, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import '../../tooltip/index.js'

/** One slice: its share of the whole, where it starts, and the row it was read from. */
export type { DonutShare }

/**
 * @summary A chart that shows parts of a whole as a ring, read from a table.
 *
 * @description
 * **Negative values are skipped.** An arc cannot show a negative number, so
 * those rows are left out and the total is the sum of the remaining rows.
 *
 * The ring is hidden from screen readers. The `summary` part names the chart,
 * from `label` or the table's caption, and gives each slice's share, and the
 * table beside the chart has every amount.
 *
 * **The ring is read by key.** The plot takes focus, named by `label` or the
 * caption. Every arrow moves from slice to slice, the right and down arrows to
 * the next, and Home and End go to the first and the last. The tooltip
 * follows, the `live` part says the slice in words, and Escape puts the
 * tooltip away.
 *
 * **A tap shows the slice under it**, and keeps it until a tap lands
 * elsewhere. `helix-reading-change` says each move of the slice shown, by
 * pointer, tap or key, and `helix-reading-press` says a slice was clicked,
 * tapped, or pressed with Enter or Space, for a page that opens what a slice
 * stands for. `index` is the slice's row in the table.
 *
 * **A chart with nothing to draw says so.** A table with no readings shows
 * `empty-text`, "No readings", in the plot, and `loading` shows `loading-text`
 * there until readings arrive. The `empty` and `loading` slots take markup in
 * their place.
 * When the readings did not load, set `error-text`, such as "The visits did
 * not load": it stands in the plot in place of both, and the `error` slot
 * takes a button that tries again, shown after the words.
 *
 * **Keyboard.** The plot is one tab stop.
 *
 * | Key | What it does |
 * |---|---|
 * | Tab | Moves focus to the plot and shows the first slice. |
 * | Any arrow | Right and Down move to the next slice, Left and Up to the previous. On a right-to-left page, Left moves to the next. |
 * | Home, End | Moves to the first or the last slice. |
 * | Enter, Space | Presses the slice shown, which sends `helix-reading-press`. |
 * | Escape | Puts the slice and its tooltip away. |
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @aliases Pie Chart, Ring Chart, Share Chart
 * @use Parts of one whole, such as sessions by source, with a total in the middle.
 * @instead bar-chart - Many parts, or parts close in size that you compare.
 * @instead area-chart - Parts of a whole as they change over time.
 * @instead meter - One measurement against its full range, such as disk used.
 * @anatomy segment
 * @anatomy center
 * @practice Set the ring's thickness with `hole`. - The stroke width and the ring's radius must agree, so no CSS hook sets it.
 * @practice Point `for` at a table with one row per slice, its amount in the first column of numbers. - A donut divides one whole, so it reads one column where other Helix charts read one per series.
 * @documentation https://fusion.dev/design/components/donut-chart
 *
 * @slot - Content in the middle of the ring, usually a total. It is read by screen readers, while the ring itself is hidden from them.
 * @slot empty - Content shown in place of the ring when the table has no readings. Falls back to `empty-text`.
 * @slot error - Content shown after `error-text` while it is set and there are no readings, such as a button that tries again.
 * @slot loading - Content shown in place of the ring while `loading` is set and there are no readings yet. Falls back to `loading-text`.
 *
 * @event {HelixReadingChangeEvent} helix-reading-change - The slice shown moved, or was put away: `index` is the slice's row, or `-1` for none, with its `label` and the `pointerType` that moved it.
 * @event {HelixReadingPressEvent} helix-reading-press - A slice was clicked, tapped, or pressed with Enter or Space, with the same detail as `helix-reading-change`.
 *
 * @csspart about - Not drawn by this chart, which has no value axis. Line, Area, and Bar Chart draw it: what the chart is, its series and readings, and its value axis, in `about-label`.
 * @csspart center - The middle of the ring, holding whatever is slotted.
 * @csspart empty - The words in place of the ring when the table has no readings: the `empty` slot, falling back to `empty-text`. Not drawn while the table cannot be read yet, on the server and during hydration.
 * @csspart error - The words in place of the ring while `error-text` is set and there are no readings, followed by the `error` slot. Announced as it appears.
 * @csspart keys - What the keys do on the plot, in `keys-label`, which describes the plot. Rendered `hidden`, since it is read through the description and not shown.
 * @csspart live - The readout: a polite live region that says the slice the keys moved to. Hide it visually.
 * @csspart loading - The words in place of the ring while `loading` is set and there are no readings: the `loading` slot, falling back to `loading-text`.
 * @csspart mark - The invisible point the tooltip is anchored to.
 * @csspart plot - The drawing, which takes focus to be read by key. With nothing to draw, a group named as the chart is, holding the `empty` or `loading` part.
 * @csspart reading - The reading the keys rest on, named with the reading in words, which the plot names with `aria-activedescendant` so a screen reader's focus follows the keys. One pixel square, placed at the reading, so a screen magnifier follows it.
 * @csspart ring - The drawing of the ring, its track and its slices, which a phone draws as the same shapes.
 * @csspart segment - One slice.
 * @csspart segment-active - The slice under the pointer. Set alongside `segment`.
 * @csspart segment-edge - One slice as a closed shape, used to draw its outline.
 * @csspart slice-label - One slice's share, written on the slice under `slice-labels`. Placed with `left` and `top`, or `inset-inline-start` and `top` on a half ring, and carries its series color as `--chart-series`.
 * @csspart sonify - The button that plays the chart as sound, under `sonify`.
 * @csspart summary - The chart's name and each slice's share, written as a sentence for screen readers. Hide it visually.
 * @csspart table - The readings as a table, for a screen reader, rendered only where they were drawn from `data`, a page of them at a time past a few hundred. Hide it visually.
 * @csspart table-pages - Which readings a page of the `table` holds, and the buttons that show the previous and the next page, rendered only while it holds a page. Hide it visually.
 * @csspart tooltip-anchor - The `Tooltip` element itself.
 * @csspart tooltip-arrow - The bubble's point, forwarded from `Tooltip`.
 * @csspart tooltip-arrow-bottom - The point while the bubble is below the reading, on its top edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-left - The point while the bubble is left of the reading, on its right edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-right - The point while the bubble is right of the reading, on its left edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-arrow-top - The point while the bubble is above the reading, on its bottom edge. Set alongside `tooltip-arrow`.
 * @csspart tooltip-cell - One column's name and value inside the tooltip.
 * @csspart tooltip-cell-current - The cell the series keys rest on, in the charts whose readings hold several series. A ring draws one, so it is never set here.
 * @csspart tooltip-label - The slice's own name inside the tooltip.
 * @csspart tooltip-name - A column's name inside the tooltip.
 * @csspart tooltip-surface - The bubble, forwarded from `Tooltip`.
 * @csspart tooltip-surface-bottom - The bubble while it is below the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-left - The bubble while it is left of the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-right - The bubble while it is right of the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-surface-top - The bubble while it is above the reading. Set alongside `tooltip-surface`.
 * @csspart tooltip-value - A column's value inside the tooltip.
 * @csspart track - The ring the slices are drawn on.
 *
 * @cssproperty --donut-chart-stroke - How thick the ring is drawn, derived from `hole`.
 *
 * @cssstate active - While a slice is shown, under the pointer or the keys, with its tooltip open.
 * @cssstate empty - While the `empty` part stands in place of the ring.
 * @cssstate error - While the `error` part stands in place of the ring.
 * @cssstate loading - While the `loading` part stands in place of the ring.
 */
@customElement('helix-headless-donut-chart')
export class HelixHeadlessDonutChart extends MixinChartStatus(MixinChartSource(HelixElement)) {
  protected static override markRules = [MIRROR_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-donut-chart': { positionLabel: '{position} von {count}' } })`.
   */
  static words = 'helix-donut-chart'

  /**
   * The pointer is not mapped across this one.
   *
   * Every other chart lays its readings out along the line, so the nearest is
   * arithmetic on x. A ring's slices are real elements at every angle, and x
   * alone would answer with whichever slice shared a horizontal position with
   * the pointer: at three o'clock and at nine o'clock it would give the same
   * reading for opposite sides of the chart. So the slices say which one they
   * are and this only holds the answer.
   *
   * Set here rather than in a constructor, and it must not move there: the
   * analyzer reads `this.pointer.axis = 'none'` in a constructor body as the
   * declaration of a public field, and fails the build demanding a description
   * for a member this class does not have.
   */
  override connectedCallback(): void {
    super.connectedCallback()
    this.pointer.axis = 'none'
    /* Sent with the slice's row, which is not its place among the slices
       once a row with no amount is left out. */
    this.pointer.onReading = (heard, detail) => {
      const row = this.shares[detail.index]?.row ?? -1
      const told = { ...detail, index: row, label: this.sourceRows[row]?.label ?? '' }
      this.dispatchEvent(
        heard === 'press' ? new HelixReadingPressEvent(told) : new HelixReadingChangeEvent(told),
      )
    }
  }

  /**
   * The size of the hole in the middle of the ring.
   *
   * Absent is a ring with room for a total in it. `small` and `large` move the
   * hole without moving the outer edge, so a chart keeps its footprint.
   *
   * **`none` is a pie**, and it is the same drawing rather than another one:
   * the radius follows the thickness, so the inner edge reaching the center is
   * what closing the hole means. A pie reads less accurately than a ring, angle
   * being harder to judge than length, but it is not *misleading* the way a bar
   * measured from anything but zero is, which is why this is a value here and
   * the bar chart's baseline is not a property at all.
   *
   * **Geometry rather than a CSS hook.** The dash arithmetic needs the
   * circumference, which needs the radius, and reading a custom property means
   * `getComputedStyle`, which is client-only: a server would draw a different
   * ring than the client. A plot's proportions are markup for the same reason
   * `curve` is.
   *
   * **And so it does not reflect**, which is the same argument read forward. No
   * selector on either tier asks about it and none can want to: everything the
   * thickness decides is arithmetic done here and published as
   * `--donut-chart-stroke`, which is a number a rule can do sums with where the
   * word is not. Reflected, it wrote a value onto every host a script had set
   * it on for nothing to read. `sweep` beside it is the converse and reflects,
   * because the styled sheet selects on it.
   */
  @property()
  hole?: 'large' | 'none' | 'small'

  /**
   * Writes each slice's share on the slice, the `slice-label` part, so a
   * reader sees the parts without a legend or a pointer: "29%" in the middle
   * of the band.
   *
   * Absent writes none. A slice under a twentieth of the whole takes no
   * label, there being no room on it for one. A screen reader hears every
   * share in the summary, and the labels are hidden from it.
   */
  @property({ attribute: 'slice-labels', reflect: true, type: Boolean })
  sliceLabels = false

  /**
   * How much of the circle the whole occupies.
   *
   * Absent is the full turn. `half` is a semi-donut: the same shares spread
   * over a half circle that opens downward, which is the shape a dashboard
   * uses when the ring sits above a figure and the space below it is doing
   * something else.
   *
   * **A second property rather than another `hole` value**, because the two are
   * different axes and can both be true: `hole` is radial and says how thick
   * the band is, this is angular and says how far round it goes. A `half`
   * `none` is a semi-pie and is a real thing to want.
   *
   * **Not a gauge.** A gauge is one value against a range, which is a different
   * data shape entirely and is `Meter`, whose `round` example already draws the
   * reading as a ring. This divides a whole into parts and then declines to use
   * the bottom half of the circle.
   *
   * Reflected, because the stylesheet has three things to say about it: the
   * rotation that puts the first slice at nine o'clock, the aspect ratio of a
   * box that is no longer square, and where the middle sits once the bottom of
   * the circle is not drawn.
   */
  @property({ reflect: true })
  sweep?: 'half'

  /** The ring `hole` and `sweep` ask for, as core draws it. */
  private get ring(): DonutRing {
    return donutRing(this.hole, this.sweep)
  }

  /** How thick the ring is drawn, in the drawing's own units. */
  private get thickness(): number {
    return this.ring.thickness
  }

  /** The ring's radius, which follows its thickness so the outer edge holds. */
  private get radius(): number {
    return this.ring.radius
  }

  /**
   * Each slice's share of the circle, where it starts, and the row it was read
   * from.
   *
   * The row because a slice is not its row once a row is left out: a value
   * that does not parse has no slice, and the tooltip counting slices against
   * the table's rows named the row before the one under the pointer.
   */
  private get shares(): DonutShare[] {
    const points = this.series[0]?.points ?? []
    /* A slice a legend hid is none of the whole, so the others close over
       it. A ring's legend names its rows, the slices being the rows. */
    return donutShares(points, (index) => this.showsSeries(points[index]?.label ?? ''))
  }

  /**
   * The palette slot for a cell, which a ring gives its first plotted column
   * alone: it draws that column and no other, so a second numeric column is
   * no series the keys could move to.
   */
  override seriesOf(cell: number): number | undefined {
    return cell === this.plottedColumns[0] ? seriesIndex(0) : undefined
  }

  /**
   * The number of slices, which the keys walk.
   *
   * The mixin counts the table's rows, and a row with no amount draws no
   * slice, so a key stepping by rows would land on a slice that is not there.
   */
  override get readings(): number {
    return this.shares.length
  }

  /**
   * Whether the slice at this place is drawn, which a slice a legend hid is
   * not. The keys pass over it, as the ring closes over it.
   */
  showsReading(at: number): boolean {
    return (this.shares[at]?.fraction ?? 0) > 0
  }

  protected override render(): TemplateResult {
    const shares = this.shares
    /* The ring's frame is served before the readings are known, so the page
       does not move when they arrive, and the empty words once they are. */
    if (shares.length === 0 && (this.readingsKnown || this.loading)) {
      return this.renderEmpty()
    }
    /* No middle where there is no hole. A `center` part over a pie would put
       slotted content on top of the slices, and a slot nobody can see is worse
       than one that is not there: a consumer fills it and nothing happens. */
    return html`${this.renderPlot(shares)}${shares.length === 0 ? nothing : html`${this.renderSummary(shares)}${this.renderKeys()}`}${this.renderSonify()}${this.renderTable()}`
  }

  /**
   * What a reader who cannot see the ring is told: the chart's name and each
   * slice's share of the whole.
   *
   * The shares, because they are what the ring shows and the table does not:
   * the table holds the amounts, and the percentages are this chart's
   * arithmetic. In the ring's order, which is the table's and the legend's.
   * A row the ring leaves out, a negative amount or a slice a legend hid, is
   * left out here too.
   */
  protected renderSummary(shares: DonutShare[]): TemplateResult {
    const rows = this.sourceRows
    const locale = wordsLocale(this)
    const parts = shares
      .filter((share) => share.fraction > 0)
      .map((share) => `${rows[share.row]?.label ?? ''} ${percentIn(locale).format(share.fraction)}`)
    const named = this.named ? `${this.named}: ` : ''
    /* Listed as the locale lists, which in English is with commas. */
    const listed = new Intl.ListFormat(locale, { style: 'short', type: 'unit' }).format(parts)
    return html`<p id="helix-chart-summary" part="summary">${named}${listed}.</p>`
  }

  /**
   * The plot with no readings to draw, the ring's track under the words.
   *
   * **The track stays**, so an empty donut is still a donut. The words alone
   * stood in a blank square, which reads as a chart that did not draw, and the
   * frame served before the readings arrive already drew the track: it went
   * the moment the table turned out to be empty.
   */
  protected override renderEmpty(): TemplateResult {
    const named = this.named
    return html`<div
      aria-label=${named || nothing}
      id=${CHART_PLOT}
      part="plot"
      role=${named ? 'group' : nothing}
    >
      <svg
        aria-hidden="true"
        data-mirror=${this.sweep === 'half' ? '' : nothing}
        viewBox=${this.ring.frame}
        xmlns="http://www.w3.org/2000/svg"
      >
        ${this.renderTrack()}
      </svg>
      ${this.renderStatus()}
    </div>`
  }

  /** The whole ring the slices are drawn on. */
  private renderTrack(): TemplateResult {
    return svg`<circle
      cx=${this.ring.center}
      cy=${this.ring.center}
      fill="none"
      part="track"
      r=${this.radius}
      stroke-dasharray="${2 * Math.PI * this.radius * this.ring.span} ${DONUT_GAP}"
      stroke-width=${this.thickness}
    />`
  }

  /**
   * The ring itself, behind a seam the styled tier can move.
   *
   * The drawing is `aria-hidden`, because the table it was read from is the
   * readable version and a screen reader hearing both hears the same numbers
   * twice. The middle is not: a total slotted there is usually a number the
   * table does not hold.
   */
  protected renderPlot(shares: DonutShare[]): TemplateResult {
    /* The thickness is declared here, on the box that holds both the ring and
       the middle, and never on the slices. A custom property inherits down and
       never sideways, so `[part="center"]` is a sibling of the circles and would
       only ever read the fallback, sizing the hole as if every ring were the
       resting thickness. */
    /* A frame served before the readings are known has no summary to point
       at and no slice to walk, so it is a group until they arrive. */
    const drawn = shares.length > 0
    return html`<div
      aria-describedby=${
        drawn
          ? [
              this.named ? 'helix-chart-summary' : '',
              this.named && this.hole !== 'none' ? 'helix-chart-center' : '',
              this.keysLabel === '' ? '' : CHART_KEYS,
            ]
              .filter(Boolean)
              .join(' ') || nothing
          : nothing
      }
      aria-label=${this.named || nothing}
      aria-labelledby=${drawn && !this.named ? 'helix-chart-summary' : nothing}
      aria-roledescription=${drawn ? this.roleDescriptionLabel || nothing : nothing}
      id=${CHART_PLOT}
      part="plot"
      role=${drawn ? 'application' : this.named ? 'group' : nothing}
      style="--donut-chart-stroke: ${this.thickness}"
      tabindex=${drawn ? '0' : nothing}
    >
      <svg
        aria-hidden="true"
        data-mirror=${this.sweep === 'half' ? '' : nothing}
        part="ring"
        viewBox=${this.ring.frame}
        xmlns="http://www.w3.org/2000/svg"
      >
        ${this.renderTrack()}
        ${shares.map((share, index) => this.renderSegment(share, index))}
      </svg>
      ${this.hole === 'none' ? nothing : html`<div id="helix-chart-center" part="center"><slot></slot></div>`}
      ${this.sliceLabels ? this.renderSliceLabels(shares) : nothing}
      ${this.renderTooltip()}
    </div>`
  }

  /**
   * Each slice's share, written in the middle of its band at its mid-angle,
   * as an element beside the drawing so the text is not stretched with it.
   * Placed as the tooltip's point is placed: from the left on a whole ring,
   * whose bearing is a clock's, and from the inline start on a half one.
   */
  protected renderSliceLabels(shares: DonutShare[]): TemplateResult {
    const ring = this.ring
    const half = ring.half
    const format = percentIn(wordsLocale(this))
    return html`${shares.map((share, index) => {
      const place = sliceLabelAt(share, ring)
      if (!place) {
        return nothing
      }
      const { x, y } = place
      return html`<span
        aria-hidden="true"
        data-series=${seriesIndex(index)}
        part="slice-label"
        style=${`--chart-series: var(--chart-series-${seriesIndex(index)}); ${
          half ? 'inset-inline-start' : 'left'
        }: ${x}%; top: ${y}%`}
        >${format.format(share.fraction)}</span
      >`
    })}`
  }

  /**
   * The seam each slice leaves at either end, as a length along the ring:
   * half a `DONUT_SEAM`, and none where one slice is the whole.
   */
  private get seam(): number {
    return donutSeam(this.shares)
  }

  /** One slice, as a dash the length of its share, less the seam at each end. */
  protected renderSegment(share: DonutShare, index: number): TemplateResult {
    const span = this.ring.span
    const circumference = 2 * Math.PI * this.radius
    const seam = this.seam
    const length = Math.max(0, share.fraction * circumference * span - seam * 2)
    /* Negative, because `stroke-dashoffset` counts backwards along the path:
       a positive offset would run the slices anticlockwise from twelve. The
       rotation that puts zero at the top is the stylesheet's, since it is a
       fact about how the picture is presented rather than about the numbers. */
    const active = this.pointer.at === index
    return svg`<circle
      cx=${this.ring.center}
      cy=${this.ring.center}
      data-active=${active ? '' : nothing}
      data-series=${seriesIndex(index)}
      fill="none"
      style="--chart-series: var(--chart-series-${seriesIndex(index)})"
      @pointerenter=${(event: PointerEvent) => {
        if (this.pointer.accepts(event)) {
          this.pointer.set(index)
        }
      }}
      @pointerup=${(event: PointerEvent) => {
        if (event.pointerType === 'touch') {
          this.pointer.tapTo(index)
        }
      }}
      part="segment${active ? ' segment-active' : ''}"
      r=${this.radius}
      stroke-dasharray="${length} ${DONUT_GAP}"
      stroke-dashoffset=${-(share.start * circumference * span + seam)}
    />
    ${this.renderEdge(share, index)}`
  }

  /**
   * The same slice again, as a shape with an inside.
   *
   * **A stroked arc has no boundary to draw, which is why this exists.** The
   * segment above is a dash on a circle: the mark *is* the edge, so there is
   * nothing for an outline to trace and nothing within it to fade. Anything
   * wanting those two separately needs the slice as a closed path, and this is
   * it: the outer arc, a step inward, the inner arc back, closed.
   *
   * **Rendered always and painted only sometimes**, which is what keeps this on
   * this tier. Whether a boundary is drawn is a styled question and the answer
   * lives in a stylesheet; whether the geometry a boundary would need exists at
   * all is structural, and a component cannot conjure a shape from CSS. So the
   * path is here for every donut and is `fill: none; stroke: none` until
   * something asks for it.
   *
   * **Not a replacement for the dash.** The dash carries three jobs and only
   * one of them is the shape: a share growing is a `stroke-dasharray`
   * interpolating with no reflow, and `@starting-style` on that same property is
   * the whole reason the ring sweeps in rather than appearing. A `d` cannot do
   * either. CSS interpolates one only between paths of identical command
   * structure, and the large-arc flag flips the moment a slice crosses a half
   * turn, so a growing slice would pop partway through the transition it was
   * meant to smooth. Both animations stay on the dash and this path follows it.
   *
   * The turn to twelve o'clock, or to nine for a half, is `origin` here rather
   * than the rotation the stylesheet gives the circles. That rule uses
   * `transform-box: fill-box`, so it spins each element about its own bounding
   * box, which is the ring's center for a circle and is not for a sector.
   */
  protected renderEdge(share: DonutShare, index: number): TemplateResult {
    const shape = donutEdge(share, this.ring, 0, this.seam)
    /* **Clipped to itself, because a stroke straddles the line it is drawn on.**
       Half of it falls outside the wedge: past the fill on both arcs, and across
       the seam into the neighbor on both radial sides, where that neighbor is
       drawing the same line from the other direction and the two overlap. Seen
       as a doubled edge at every join and a halo around the ring.

       Clipping to the same path keeps the inner half and drops the outer, so an
       edge stays inside the slice it belongs to and two adjacent edges meet
       exactly. The clip is the shape itself, so it costs no second geometry and
       cannot drift from it.

       Ids are scoped to the shadow root, so an index is enough to keep them
       apart, and two donuts on a page cannot collide. */
    /* **`fill="none"` as an attribute, not a rule, because this tier has
         no rules.** An SVG path fills black by default, and a `fill: none` in
         some sheet covers only the pages that load it: everywhere else these
         closed shapes paint over the ring.

         A presentation attribute loses to any CSS rule, so a sheet still
         decides and a consumer can still fill this if they want one.
         What it cannot do is fill by accident on the tier whose whole premise
         is that it ships no CSS. */
    const clip = `helix-donut-edge-${index}`
    return svg`<clipPath id=${clip}><path d=${shape} /></clipPath>
    <path
      clip-path="url(#${clip})"
      d=${shape}
      data-active=${this.pointer.at === index ? '' : nothing}
      data-series=${seriesIndex(index)}
        fill="none"
      part="segment-edge"
      style="--chart-series: var(--chart-series-${seriesIndex(index)})"
    />`
  }
  /**
   * The rows the tooltip reads, with the slice's share of the whole after its
   * amount, as `AreaChart` writes a part's share under `share`: "612 (24%)".
   *
   * The share is what the ring shows and the table does not, so a reading
   * said by key gives it too, as the summary does.
   */
  private withShare(share: DonutShare): Row[] {
    return rowsWithShare(
      this.sourceRows,
      this.plottedColumns[0],
      share,
      percentIn(wordsLocale(this)),
    )
  }

  /**
   * What a pointer resting on a slice shows.
   *
   * Placed in the middle rather than along an axis, a ring having none, and the
   * middle is where a reader is already looking: the hole usually holds a
   * total, so a tooltip over it replaces one figure with the one being asked
   * about rather than covering something else.
   */
  protected renderTooltip(): TemplateResult | typeof nothing {
    const at = this.pointer.at
    const share = this.shares[at]
    if (!share) {
      return drawTooltip(
        this.sourceRows,
        -1,
        this.tag('tooltip'),
        undefined,
        undefined,
        this.pointer,
      )
    }
    /* Outside the ring, on the slice's own bearing: see `donutBearing`. */
    const bearing = donutBearing(share, this.ring, this.pointer.mirrored)
    return drawTooltip(
      this.withShare(share),
      share.row,
      this.tag('tooltip'),
      {
        fixed: bearing.fixed,
        placement: bearing.placement,
        x: `${bearing.x}%`,
        y: `${bearing.y}%`,
      },
      /* **A ring's series are its rows and not its columns**, which is the one
         place the mixin's answer is wrong by more than an offset. The bubble is
         about one slice, so every cell in it belongs to that slice's color;
         counted by column every slice's bubble came out series one, the first
         slice's own, beside a ring painting the third slice something else. */
      () => seriesIndex(at),
      this.pointer,
    )
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-donut-chart': HelixHeadlessDonutChart
  }
}
