import { html, nothing, svg, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { auditReferences } from '#audit-source'
import type { HelixElement } from '../../helix-element/helix-element.js'
import {
  placeReferences,
  type ReferenceLine,
  referenceLinesOf,
  rowReferences,
} from '../../utils/reference-lines/reference-lines.js'
import { formatWords, words } from '../../words/words.js'
import { PLOT_HEIGHT, PLOT_WIDTH } from '../mixin-chart-source/mixin-chart-source.js'

// biome-ignore lint/suspicious/noExplicitAny: mixin constructors are variadic by nature
type Constructor<T> = new (...args: any[]) => T

/** The id of the `references` part, which the plot names with `aria-describedby`. */
export const CHART_REFERENCES = 'helix-chart-references'

/** How much of a plot a line of words takes before the plot is measured, as a share of its height. */
const RESTING_ROOM = 10

/** One of the scales a chart draws its lines against. */
export interface ReferenceScale {
  /** The scale's lowest and highest values, which a line outside of is not drawn. */
  domain: readonly [number, number]
  /** How a value is written, as the axis beside it is. */
  format: (value: number) => string
  /** Where a value sits along the scale, from 0 to 100, from the top or from the start. */
  place: (value: number) => number
  /** How much of the plot a line of words takes, where it is measured. */
  room?: number | undefined
  /** Whether the scale runs across the plot, so its lines stand upright. */
  upright?: boolean
  /** The measure the scale is of, which is `y` unless it says so. */
  axis?: 'x' | 'y'
}

/**
 * Declared separately and then cast onto the returned constructor, because an
 * intersection type is what makes the members visible to the class that
 * extends the mixin: TypeScript cannot infer them through a returned class
 * expression.
 */
export declare class MixinChartAxesInterface {
  /** Lines across the plot at values to measure the readings against. */
  referenceLines?: ReferenceLine[] | string
  /** How each reference line is named, drawn beside it and said with the chart. */
  referenceLabel: string
  /** What the axis along the bottom measures or lists. */
  xTitle?: string
  /** What the axis up the side measures or lists. */
  yTitle?: string
  /** The lines the page asked for on one measure. */
  protected referencesOn(axis?: 'x' | 'y'): ReferenceLine[]
  /** What the lines of one measure add to a key that holds a scale. */
  protected referenceKey(axis?: 'x' | 'y'): string
  /** An extent widened to hold the lines on its measure, so each is on the chart. */
  protected withReferences(extent: readonly [number, number], axis?: 'x' | 'y'): [number, number]
  /** The rules, for inside the plot's drawing. */
  protected renderReferences(scale: ReferenceScale): TemplateResult | typeof nothing
  /** The rules' words, for over the plot. */
  protected renderReferenceLabels(scale: ReferenceScale): TemplateResult | typeof nothing
  /** The `references` part, which says the lines with the chart. */
  protected renderReferenceWords(...scales: ReferenceScale[]): TemplateResult | typeof nothing
  /** Whether there is a line to say on these scales. */
  protected saysReferences(...scales: ReferenceScale[]): boolean
  /** The `x-name` and `y-name` parts, where the page titled the axes. */
  protected renderTitles(): TemplateResult
}

/**
 * What a chart with scales writes beside them: a title for each axis, and
 * lines across the plot at values a reader measures the readings against,
 * such as a target or last year's figure.
 *
 * **A line is said as well as drawn.** The table a chart reads does not hold
 * the target, so a line only drawn would tell a sighted reader what a screen
 * reader never says. The `references` part names each one, and the plot's
 * description ends with it. The titles are drawn alone: a screen reader hears
 * the column's heading with each reading.
 *
 * **The words are HTML over the plot**, for the reason the axis's numbers
 * are: text in an `<svg>` that fills its box scales with the box.
 *
 * The words are in a `bdi`, which reads each in its own direction. `dir` on the
 * placed element would turn its logical insets as well.
 *
 * Applied by Line, Area, Bar, and Scatter Chart. The parts are documented on
 * each of them, a class-level tag on a mixin reaching no manifest.
 */
export const MixinChartAxes = <T extends Constructor<HelixElement>>(
  Base: T,
): T & Constructor<MixinChartAxesInterface> => {
  class ChartAxesElement extends Base {
    /** Declared for `reference-label`; each chart names its own tag over this. */
    static words = ''

    /**
     * How each reference line is named, beside it and in the chart's
     * description. `{label}` is its name and `{value}` its value, written as
     * the axis writes it. A line with no name is named by its value.
     */
    @words
    @property({ attribute: 'reference-label' })
    referenceLabel = '{label} {value}'

    /**
     * Lines across the plot at values to measure the readings against, such
     * as a target: `reference-lines="500 Target; 320 Last year"`. Each is a
     * value, a space, and its name, with `;` between two. Write the value as
     * `1000`, since an entry that does not start with a number is left out. As
     * a property, it also takes a list of `{ value, label }`.
     *
     * The scale stretches to hold every line, unless `min` or `max` sets its
     * end, and a line past a set end is left out. Each is named beside it and
     * in the chart's description, as `reference-label` says.
     */
    @property({ attribute: 'reference-lines' })
    referenceLines?: ReferenceLine[] | string

    /**
     * What the axis along the bottom shows, such as `Month`, centered under
     * it. Absent draws no title.
     */
    @property({ attribute: 'x-title', reflect: true })
    xTitle?: string

    /**
     * What the axis up the side shows, such as `Orders`, over its start and
     * read straight across. Absent draws no title.
     */
    @property({ attribute: 'y-title', reflect: true })
    yTitle?: string

    /** The lines as they were last read, held against what the page wrote. */
    private readLines:
      | { lines: ReferenceLine[]; written: ReferenceLine[] | string | undefined }
      | undefined

    protected referencesOn(axis: 'x' | 'y' = 'y'): ReferenceLine[] {
      if (this.readLines === undefined || this.readLines.written !== this.referenceLines) {
        const written = this.referenceLines
        this.readLines = { lines: referenceLinesOf(written), written }
        if (typeof written === 'string') {
          const missed = written
            .split(';')
            .find((entry) => entry.trim() !== '' && referenceLinesOf(entry).length === 0)
          if (missed !== undefined) {
            auditReferences(this, missed.trim())
          }
        }
      }
      return this.readLines.lines.filter((one) => (one.axis ?? 'y') === axis)
    }

    protected referenceKey(axis: 'x' | 'y' = 'y'): string {
      return this.referencesOn(axis)
        .map((one) => one.value)
        .join(',')
    }

    protected withReferences(
      extent: readonly [number, number],
      axis: 'x' | 'y' = 'y',
    ): [number, number] {
      const values = this.referencesOn(axis).map((one) => one.value)
      return [Math.min(extent[0], ...values), Math.max(extent[1], ...values)]
    }

    /** The lines a scale holds, each with its place and its words. */
    private linesIn(scale: ReferenceScale): Array<{ at: number; words: string }> {
      const [low, high] = scale.domain
      return this.referencesOn(scale.axis)
        .filter((one) => one.value >= low && one.value <= high)
        .map((one) => {
          const value = scale.format(one.value)
          return {
            at: scale.place(one.value),
            words: one.label
              ? formatWords(this, 'referenceLabel', { label: one.label, value })
              : value,
          }
        })
    }

    protected renderReferences(scale: ReferenceScale): TemplateResult | typeof nothing {
      const lines = this.linesIn(scale)
      if (lines.length === 0) {
        return nothing
      }
      /* Moved by `translate`, as a gridline is, so a rule rides its scale to
         new readings. */
      return svg`${lines.map(
        ({ at }) =>
          svg`<line
            part="reference-line"
            style=${scale.upright ? `translate: ${at}px 0` : `translate: 0 ${at}px`}
            x1="0"
            x2=${scale.upright ? '0' : PLOT_WIDTH}
            y1="0"
            y2=${scale.upright ? PLOT_HEIGHT : '0'}
          />`,
      )}`
    }

    protected renderReferenceLabels(scale: ReferenceScale): TemplateResult | typeof nothing {
      const lines = this.linesIn(scale)
      if (lines.length === 0) {
        return nothing
      }
      const ats = lines.map(({ at }) => at)
      if (scale.upright) {
        const rows = rowReferences(ats)
        /* Beside its line, on the side with more room. */
        return html`${lines.map(
          ({ at, words: said }, index) =>
            html`<span
              aria-hidden="true"
              data-side=${at > 50 ? 'before' : 'after'}
              part="reference-label"
              style="inset-block-start: ${(rows[index] ?? 0) * 1.25}em; inset-inline-start: ${at}%"
              ><bdi>${said}</bdi></span
            >`,
        )}`
      }
      const places = placeReferences(ats, scale.room ?? RESTING_ROOM)
      return html`${lines.map(({ words: said }, index) => {
        const place = places[index]
        return html`<span
          aria-hidden="true"
          data-side=${place?.side ?? 'above'}
          part="reference-label"
          style="inset-block-start: ${place?.at ?? 0}%"
          ><bdi>${said}</bdi></span
        >`
      })}`
    }

    protected saysReferences(...scales: ReferenceScale[]): boolean {
      return scales.some((scale) => this.linesIn(scale).length > 0)
    }

    protected renderReferenceWords(...scales: ReferenceScale[]): TemplateResult | typeof nothing {
      const said = scales.flatMap((scale) => this.linesIn(scale).map((one) => one.words))
      return said.length === 0
        ? nothing
        : html`<p hidden id=${CHART_REFERENCES} part="references">${said.join('; ')}.</p>`
    }

    protected renderTitles(): TemplateResult {
      return html`${
        this.yTitle
          ? html`<span aria-hidden="true" part="y-name"><bdi>${this.yTitle}</bdi></span>`
          : nothing
      }${
        this.xTitle
          ? html`<span aria-hidden="true" part="x-name"><bdi>${this.xTitle}</bdi></span>`
          : nothing
      }`
    }
  }

  return ChartAxesElement as unknown as T & Constructor<MixinChartAxesInterface>
}
