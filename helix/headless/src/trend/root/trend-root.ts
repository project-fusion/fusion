import {
  CountController,
  customElement,
  formatWords,
  HelixElement,
  numberConverter,
  reportRuntime,
  SPOKEN_RULE,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { arrowDown, arrowUp, minus } from '@fusion.dev/helix-icons'
import { html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { figureOf, movementOf } from '../figure.js'

/**
 * The three ways a measurement can have moved, how each is drawn, and the
 * property that holds its word.
 */
const DIRECTIONS = {
  down: { icon: arrowDown, word: 'downLabel' },
  neutral: { icon: minus, word: 'unchangedLabel' },
  up: { icon: arrowUp, word: 'upLabel' },
} as const

type Direction = keyof typeof DIRECTIONS

/**
 * Reads the movement, treating an absent or unrecognised one as neutral.
 *
 * The cast is a lie the fallback catches: an attribute is a string and a
 * consumer can write anything into it, so an unrecognised word has to draw
 * something rather than fail to index and throw inside `render`.
 */
const readDirection = (value: string | undefined): (typeof DIRECTIONS)[Direction] =>
  DIRECTIONS[value as Direction] ?? DIRECTIONS.neutral

/**
 * @summary An indicator that shows which way a measurement moved, and whether the change is good.
 *
 * @description
 * A trend has three parts: a `movement` of up, down, or neutral, the metric
 * that moved, and a label for the period it moved over. The arrow shows the
 * movement and its color shows whether the change is good. Movement and
 * judgment are separate properties because they are separate facts.
 *
 * `good` is unset by default, so a trend with no judgment is gray. The
 * judgment is also a custom state, `better` or `worse`, and so is the
 * movement, `up` or `down`, for a sheet of your own.
 *
 * The movement is also written as a word, so a screen reader reads it. The
 * styled tier hides `part="direction"` visually and keeps it in the
 * accessibility tree. The words are properties, `up-label` through
 * `worse-label`, so a page in another language can set its own. The arrow and
 * any glyph slotted in its place are hidden from screen readers.
 *
 * **Or give the change as a number.** `value` is the signed change, such as
 * `0.12` or `-8`: its sign is the movement, and its size is written as the
 * metric with `Intl.NumberFormat`, in `locale` and with `format-options`,
 * such as `{"style":"percent"}` for `12%`. `movement` still wins when it is
 * written. Without `value` the metric is what the page slots.
 *
 * **A new `value` counts to the new change** from the one before, as Stat's
 * figure does, and a screen reader reads only the new change. The trend times
 * the count from `--trend-count-duration` and `--trend-count-easing`, which
 * the styled tier sets from the duration and easing tokens. Here neither is
 * set, so the change shows at once until you set them, and under reduced
 * motion it always does.
 *
 * Slot one glyph per movement into `up-icon`, `down-icon` and `neutral-icon`,
 * and the trend shows the one that matches; a glyph in `icon` stands in for
 * all three. Inside a `Stat`, put the trend in the stat's `trend` slot so it is
 * read with the figure it qualifies.
 *
 * The metric and the label are bare slots. An element that assigned its own
 * slot on connect would add an attribute to its host after upgrade, which the
 * React server markup did not have.
 *
 * @since 0.1.0
 * @status stable
 * @category charts
 * @aliases Delta, Change, Movement
 * @use Which way a measurement moved, such as revenue up 12.4%, and whether that is good.
 * @instead stat - One measurement, with a label that names what it measures.
 * @instead sparkline - The shape of a series over time, in a small space.
 * @instead line-chart - Every reading over a period, read against a scale.
 * @anatomy icon
 * @anatomy label?
 * @practice {good-direction} Set `good` to the direction that is good for the metric. - Up is bad for churn, latency, error rate, cost, and bounce rate, and the color follows from `movement`.
 * @documentation https://fusion.dev/design/components/trend
 *
 * @slot - The metric that moved. Not needed with `value`, which writes it.
 * @slot down-icon - Replaces the arrow while `movement` is `down`. Hidden from screen readers.
 * @slot icon - Replaces the arrow for every movement, such as with a glyph of your own set. Hidden from screen readers, since the movement is also a word.
 * @slot label - The period the metric moved over.
 * @slot neutral-icon - Replaces the bar while the trend has not moved. Hidden from screen readers.
 * @slot up-icon - Replaces the arrow while `movement` is `up`. Hidden from screen readers.
 *
 * @csspart direction - The movement as a word, for people who cannot see the arrow.
 * @csspart icon - The arrow.
 * @csspart value - The change written from `value`, hidden while `value` is no number.
 *
 * @cssproperty --trend-count-duration - How long a new `value` takes to count from the one before. Unset, the change shows at once.
 * @cssproperty --trend-count-easing - The curve a new `value` counts along.
 *
 * @cssstate better - The trend moved the way `good` names.
 * @cssstate down - The trend moved down, as `movement`, the old `direction`, or the sign of `value` says.
 * @cssstate up - The trend moved up, as `movement`, the old `direction`, or the sign of `value` says.
 * @cssstate worse - The trend moved against the way `good` names.
 */
@customElement('helix-headless-trend')
export class HelixHeadlessTrend extends HelixElement {
  protected static override markRules = [SPOKEN_RULE]

  /** Counting a new `value` from the one before. */
  protected readonly count = new CountController(this, {
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--trend-count-duration'),
        easing: style.getPropertyValue('--trend-count-easing'),
      }
    },
  })

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-trend': { upLabel: 'Gestiegen' } })`.
   */
  static words = 'helix-trend'

  /**
   * The word read out after the direction when the move is an improvement,
   * `{betterLabel}` in `judgment-label`.
   */
  @words
  @property({ attribute: 'better-label' })
  betterLabel = 'better'

  /**
   * Which way the measurement moved, as `movement` says it.
   *
   * @deprecated Use `movement`. `direction` is a layout on `Stat` and `Flex`,
   * which are written beside a trend, so one word meant two things. Still read
   * when `movement` is absent.
   */
  @property({ reflect: true })
  direction?: 'down' | 'neutral' | 'up'

  /**
   * The word read out for a move down.
   */
  @words
  @property({ attribute: 'down-label' })
  downLabel = 'Down'

  /**
   * `Intl.NumberFormat` options `value` is written with, as React Aria's
   * NumberField takes them: a percent, a currency, a unit or a number of
   * decimals. Written as JSON in the attribute.
   *
   * ```html
   * <helix-trend value="-0.084" format-options='{"style":"percent","maximumFractionDigits":1}'></helix-trend>
   * ```
   *
   * The example says "Down 8.4%". The size is written without a sign, since
   * the arrow and the word say which way; set `signDisplay` for one. Absent
   * writes the number as the locale writes any number.
   */
  @property({ attribute: 'format-options', type: Object })
  formatOptions?: Intl.NumberFormatOptions

  /**
   * Which movement counts as an improvement for this metric.
   *
   * Absent states the movement without judging it, which is the honest default:
   * revenue up is good news and latency up is bad news, and only the consumer
   * knows which one this is. Set it once per metric and it holds while the
   * movement changes underneath.
   */
  @property({ reflect: true })
  good?: 'down' | 'up'

  /**
   * What the `direction` part says. `{direction}` is the word for the
   * movement, `up-label`, `down-label` or `unchanged-label`, and
   * `{judgment}` is `better` or `worse` where `good` judges the move, so a
   * language whose words agree with the movement writes each phrase whole:
   * `{judgment, select, better {...} worse {...} other {...}}`.
   * `{betterLabel}` and `{worseLabel}` are `better-label` and `worse-label`.
   */
  @words
  @property({ attribute: 'judgment-label' })
  judgmentLabel =
    '{judgment, select, better {{direction}, {betterLabel}} worse {{direction}, {worseLabel}} other {{direction}}}'

  /**
   * The locale the words and `value` are in, such as `de` for `1.234,5`.
   *
   * Absent reads the nearest `lang`, then the runtime's own. Set it on a page rendered on a server, so
   * the server and the browser write the figure alike.
   */
  @property()
  locale = ''

  /**
   * Which way the measurement moved.
   *
   * Absent is neutral, so a trend with nothing to report draws a bar rather
   * than picking a direction. Optional rather than defaulted: a reflecting
   * property with a default writes its attribute onto the host the moment the
   * element upgrades, and the host is markup the consumer rendered, which React
   * compares against what it rendered and reports as a hydration mismatch.
   */
  @property({ reflect: true })
  movement?: 'down' | 'neutral' | 'up'

  /**
   * The word read out for no move, or for a direction that is not one of the
   * three.
   */
  @words
  @property({ attribute: 'unchanged-label' })
  unchangedLabel = 'Unchanged'

  /**
   * The word read out for a move up.
   */
  @words
  @property({ attribute: 'up-label' })
  upLabel = 'Up'

  /**
   * The change as a signed number, such as `0.12` or `-8`, which sets the
   * movement by its sign and is written as the metric.
   *
   * Above zero is up, below is down, and zero is neutral; `movement` wins when
   * both are written. The size is written in the `value` part with
   * `format-options` and `locale`, in place of a slotted metric. Absent leaves
   * the movement to `movement` and the metric to the slot.
   */
  @property({ converter: numberConverter('value', undefined) })
  value?: number

  /**
   * The word read out after the direction when the move is a setback,
   * `{worseLabel}` in `judgment-label`.
   */
  @words
  @property({ attribute: 'worse-label' })
  worseLabel = 'worse'

  /**
   * The arrow for the direction, as the fallback of the `icon` slot.
   *
   * Slot fallback, so the page replaces it by slotting a glyph of its own and
   * a trend with none draws the arrow it always did; and a method, so the tier
   * above replaces it by overriding. The word beside it still says the
   * direction either way.
   */
  protected renderIcon(icon: { content: string; viewBox: string }): TemplateResult {
    /* Written out rather than through `drawIcon`, because this one needs a
       `part` and a part behind an interpolation is one the manifest cannot see:
       the helper's `part=${…}` binding took `[part="icon"]` out of the
       stylesheet's reach.

       **Hidden on the slot, so a glyph the page slots is hidden too.** The
       word beside it says the movement; a slotted `^` or an unlabeled image
       read as well put "^ Up, better 8%" into the name of a button holding
       the trend. */
    return html`<slot aria-hidden="true" name="icon"
      ><svg
        aria-hidden="true"
        data-glyph
        fill="currentColor"
        part="icon"
        viewBox=${icon.viewBox}
      >
        ${unsafeSVG(icon.content)}
      </svg></slot
    >`
  }

  /** The movement, read from `movement`, then from the old `direction`, then from the sign of `value`. */
  private get moved(): 'down' | 'neutral' | 'up' | undefined {
    return this.movement ?? this.direction ?? movementOf(this.value)
  }

  /** Better or worse, or neither when `good` is unset or nothing moved. */
  private get judged(): 'better' | 'worse' | undefined {
    const moved = this.moved
    if (!this.good || !moved || !(moved in DIRECTIONS) || moved === 'neutral') {
      return undefined
    }
    return this.good === moved ? 'better' : 'worse'
  }

  /* Said once for an element that writes the old `direction`, which reads on
     but has a replacement. A server runs no `updated`, so nothing is said there. */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('direction') && this.direction && changed.get('direction') === undefined) {
      reportRuntime({
        kind: 'deprecated',
        message:
          `<${this.localName} direction="${this.direction}"> is deprecated: write ` +
          `movement="${this.direction}", which says the same. \`direction\` is a layout on Stat and Flex.`,
        tag: this.localName,
      })
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    const was = changed.get('value') as number | undefined
    if (changed.has('value') && this.hasUpdated && was !== undefined) {
      this.count.start(was, this.value)
    }
    const judged = this.judged
    this.toggleState('better', judged === 'better')
    this.toggleState('worse', judged === 'worse')
    /* The movement as worked out, so a sheet can color by direction when
       `value` set it and no attribute says which way. */
    const moved = this.moved
    this.toggleState('down', moved === 'down')
    this.toggleState('up', moved === 'up')
  }

  protected override render(): TemplateResult {
    const moved = this.moved
    const direction = readDirection(moved)
    /* Silent on a neutral move, whatever `good` says. Neither better nor worse
       is a reading of "unchanged" that the word already carries. */
    const said = formatWords(this, 'judgmentLabel', {
      betterLabel: this.betterLabel,
      direction: this[direction.word],
      judgment: this.judged ?? 'none',
      worseLabel: this.worseLabel,
    })

    /* A slot per movement around the one for all three, so a page slots three
       glyphs once and the trend shows the one that matches. Unmatched slots
       are not rendered, and what is slotted into them draws nothing. Written
       as three literal slots, since a name behind an interpolation is one the
       manifest cannot read. */
    const icon = this.renderIcon(direction.icon)
    const glyph =
      moved === 'up'
        ? html`<slot aria-hidden="true" name="up-icon">${icon}</slot>`
        : moved === 'down'
          ? html`<slot aria-hidden="true" name="down-icon">${icon}</slot>`
          : html`<slot aria-hidden="true" name="neutral-icon">${icon}</slot>`

    /* One interpolation rather than two, so the phrase is one text node.
       Lit SSR writes a `<!--lit-part-->` marker around every binding, and two
       bindings put a pair of comments between "Up" and ", worse" in the served
       markup, which a spec then cannot assert in one string. */
    /* The figure before the slot the metric arrives through, where a slotted
       one would be, and hidden without a number, so a trend with none draws
       what it always did.

       **Always rendered, and hidden, rather than rendered only for a
       number.** A conditional is a child part, and Lit marks one with a
       comment; Chromium leaves the space out of a name where a comment
       stands between the space and the next element, so a trend inside a
       button was named "Down, worse8.4%". */
    const value = this.value
    const figure =
      value === undefined || !Number.isFinite(value)
        ? ''
        : figureOf(value, wordsLocale(this), this.formatOptions)
    /* **While it counts, the passing changes are hidden from screen readers**
       and the change it is counting to is read in their place, so a reader who
       reaches the trend mid-count hears the new change. */
    const counting = this.count.counting
    const shown =
      counting === undefined
        ? figure
        : html`<span aria-hidden="true">${figureOf(counting, wordsLocale(this), this.formatOptions)}</span><span data-spoken>${figure}</span>`
    return html`${glyph}
      <span part="direction">${said}</span>
      <span part="value" ?hidden=${figure === ''}>${shown}</span><slot></slot>
      <slot name="label"></slot>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-trend': HelixHeadlessTrend
  }
}
