import { customElement, HelixElement, numberConverter } from '@fusion.dev/helix-core'
import { type CSSResultGroup, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { styles } from './cursor-root.css.js'

/** How many colors the series palette holds. */
const SERIES = 20

/** How long a caret rests before its name folds, in milliseconds. */
const REST = 2000

/**
 * @summary Another person's pointer on a shared surface, or their caret in shared text, with their name beside it.
 *
 * @description
 * The pointer glides from each place to the next as `x` and `y` change, so
 * updates that arrive a few times a second read as a hand moving.
 *
 * **In text, set `caret`.** The cursor is then a bar as tall as the
 * line, and `x` and `y` are where the line starts at the caret, which is the
 * left and the top of the caret's own box. The name stands above the bar. It
 * stays inside the positioned box the cursor is in: at the right edge it moves
 * left, and on the first line it stands below. Set `line-height` for each
 * line, since a heading's is taller than a paragraph's.
 *
 * **A caret's name shows while the caret moves.** After two seconds in one
 * place the name folds to a dot in the person's color, which keeps the line
 * above readable. It comes back when the place or the name changes. Set
 * `keep-name` to leave the name up.
 *
 * **Each person in a color of their own** from the series palette, by
 * `series`.
 *
 * **Nothing to a screen reader, and nothing to the pointer.** Where another
 * person is matters to the eye of someone working beside them; a page that
 * says who is present says so once, such as in an `Avatar` group. Where the
 * reader asked for less movement, the pointer moves to each place at once.
 *
 * A single tier, as `Marquee` is: the pointer is the whole of the component.
 *
 * @since 0.241.0
 * @status experimental
 * @category content
 * @aliases Presence cursor, Multiplayer cursor, Collaborator pointer, Live cursor, Collaboration caret, Remote caret
 * @use Where another person points, on a board or a document you edit together.
 * @instead avatar - Who is present, shown once for the whole surface.
 * @instead spotlight - A light under your own pointer as it moves over a card.
 * @anatomy arrow
 * @anatomy label
 * @practice Put one Cursor for each person in a positioned box, and set `x` and `y` in pixels from its top left. - The pointer is placed as a collaboration service reports it.
 * @practice {selection} Draw a person's other marks, such as a selection, in the color their `series` names. - Their pointer and their marks then read as one person's.
 * @practice {text} In text, set `caret`, and give `x`, `y`, and `line-height` from the caret's own box. - The name shows who is writing and then leaves the line above it readable.
 * @documentation https://fusion.dev/design/components/cursor
 *
 * @csspart arrow - The pointer's arrow.
 * @csspart caret - The bar that stands at the person's place in text, with `caret`.
 * @csspart label - The person's name, in their color, beside the arrow or above the caret.
 * @csspart label-below - The name while it stands below the caret, on the first line. Set alongside `label`.
 * @csspart label-folded - The name of a caret that has rested, while it is folded. Set alongside `label`.
 * @csspart mark - The dot at the top of a caret whose name is folded.
 * @csspart pointer - The arrow or the caret with the name, which moves to each place.
 * @csspart pointer-caret - The pointer with `caret`. Set alongside `pointer`.
 *
 * @cssproperty --cursor-color - The person's color. Defaults to the series color `series` names, or `--helix-color-primary` without one.
 * @cssproperty --cursor-duration - How long the pointer takes to reach a new place. Defaults to `--helix-duration-normal`.
 * @cssproperty --cursor-on-color - The color drawn on the person's: the name's words and the edge of the arrow. Defaults to `--helix-color-background`, which stands clear of a series color in either mode.
 */
@customElement('helix-cursor')
export class HelixCursor extends HelixElement {
  static override styles: CSSResultGroup = styles

  /** Draws a caret, for a place in text. Without it, the cursor is an arrow. */
  @property({ type: Boolean })
  caret = false

  /** Keeps the name up, with `caret`. Without it, the name folds after two seconds in one place. */
  @property({ attribute: 'keep-name', type: Boolean })
  keepName = false

  /**
   * How tall the line is, in pixels, with `caret`. Without it, the
   * caret takes the line height of the text the cursor is placed in.
   */
  @property({ attribute: 'line-height', converter: numberConverter('line-height', 0) })
  lineHeight = 0

  /** The person's name, drawn beside the pointer. No label where it is empty. */
  @property()
  name = ''

  /** Which series color the person takes, from 1 to 20. */
  @property({ converter: numberConverter('series', 0) })
  series = 0

  /** How far the pointer is from the box's left edge, in pixels. */
  @property({ converter: numberConverter('x', 0) })
  x = 0

  /** How far the pointer is from the box's top edge, in pixels. */
  @property({ converter: numberConverter('y', 0) })
  y = 0

  /** Whether the cursor has rested long enough for its name to fold. */
  @state()
  private rested = false

  /** Whether the name stands below the caret, where above it would leave the box. */
  @state()
  private below = false

  /** How wide the box is, in pixels, which a caret's name may fill. */
  @state()
  private room = 0

  /** How far a caret's name moves to stay inside the box's right edge, in pixels. */
  @state()
  private shift = 0

  /** Places the name again when the box a caret is in changes size. */
  private sizes: ResizeObserver | undefined

  private watched: Element | null = null

  private resting: ReturnType<typeof setTimeout> | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.hasUpdated) {
      this.wake()
      this.fit()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    clearTimeout(this.resting)
    this.watch(null)
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    if (['caret', 'keepName', 'name', 'x', 'y'].some((name) => changed.has(name))) {
      this.rested = false
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (['caret', 'keepName', 'name', 'x', 'y'].some((name) => changed.has(name))) {
      this.wake()
    }
    if (['caret', 'lineHeight', 'name', 'x', 'y'].some((name) => changed.has(name))) {
      this.fit()
    }
  }

  /** Shows the name, and folds a caret's once the caret has rested. */
  private wake(): void {
    clearTimeout(this.resting)
    this.rested = false
    if (this.caret && !this.keepName) {
      this.resting = setTimeout(() => {
        this.rested = true
      }, REST)
    }
  }

  /**
   * Keeps a caret's name inside the box the cursor is placed in: moved left by
   * what would pass the right edge, and below the caret where it would pass
   * the top. A name wider than the box ends in an ellipsis.
   */
  private fit(): void {
    const label = this.renderRoot.querySelector<HTMLElement>('[part~="label"]')
    const box = this.caret ? this.offsetParent : null
    this.watch(box)
    if (!label || !box) {
      this.below = false
      return
    }
    this.room = box.clientWidth
    const past = this.x + Math.min(label.offsetWidth, this.room) - box.scrollLeft - this.room
    this.shift = -Math.max(0, past)
    this.below = this.y - label.offsetHeight < box.scrollTop
  }

  private watch(box: Element | null): void {
    if (box === this.watched) {
      return
    }
    this.sizes?.disconnect()
    this.watched = box
    if (box) {
      this.sizes ??= new ResizeObserver(() => this.fit())
      this.sizes.observe(box)
    }
  }

  protected override render(): TemplateResult {
    const series =
      this.series >= 1
        ? `--_cursor-series: var(--helix-color-series-${((Math.round(this.series) - 1) % SERIES) + 1});`
        : ''
    const line = this.caret && this.lineHeight > 0 ? `; --_cursor-line: ${this.lineHeight}px` : ''
    const folded = this.rested && this.name !== ''
    return html`<div
      part="pointer${this.caret ? ' pointer-caret' : ''}"
      aria-hidden="true"
      style="${series}--_cursor-x: ${this.x}px; --_cursor-y: ${this.y}px${line}"
    >
      ${
        this.caret
          ? html`<span part="caret"></span>`
          : html`<svg part="arrow" viewBox="0 0 16 16"><path d="M2 1.5 14 7.2 8.6 8.6 6.6 14Z"></path></svg>`
      }
      ${
        this.name
          ? html`<span
              part="label${this.below ? ' label-below' : ''}${folded ? ' label-folded' : ''}"
              style=${this.caret && this.room > 0 ? `--_cursor-room: ${this.room}px; --_cursor-shift: ${this.shift}px` : nothing}
            >${this.name}</span>`
          : nothing
      }${this.caret ? html`<span part="mark"></span>` : nothing}
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-cursor': HelixCursor
  }
}
