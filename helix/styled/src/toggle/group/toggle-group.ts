import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessToggleGroup } from '@fusion.dev/helix-headless/toggle'
import { type CSSResultGroup, html, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styles as fieldStyles } from '../../shared/field/field.css.js'
import { styles as fieldStackedStyles } from '../../shared/field/field-stacked.css.js'
import { styles as focusRingStyles } from '../../shared/focus-ring/focus-ring.css.js'
import { styles } from './toggle-group.css.js'

/**
 * @summary A row of joined options with the selection marked by a moving indicator.
 *
 * @description
 * The items are joined in one frame, and the indicator, a quiet fill with an
 * ink underline, moves between them, so a change of selection is one moving
 * object the eye can follow. `marker="segmented"` draws a groove with a
 * raised thumb instead.
 *
 * Each item is as wide as its own words. `layout="even"` makes them all as
 * wide as the widest.
 *
 * It animates `translate` and `inline-size`. Animating width is an exception to
 * the transform and opacity rule, and it is safe because the indicator is out
 * of flow and its width reflows nothing else. Scaling would distort the corner
 * radius.
 *
 * @since 0.1.0
 * @status stable
 * @aliases SegmentedControl, Segmented, Navigation, Switcher
 * @documentation https://fusion.dev/design/components/toggle
 *
 * @slot - The group's items.
 * @slot end - Content after the track, on the same line, such as a count or a reset.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - Help under the control, for content richer than the `hint` text.
 * @slot label - The label, for content richer than the `label` text.
 * @slot start - Content before the track, on the same line, such as an icon or a caption.
 *
 * @csspart frame - Holds the marker and the hover wash. On a touch screen, in a joined group on one row, it takes the rounded cut the track makes elsewhere, so an item's press can reach past the track. It has no box otherwise.
 * @csspart indicator - The moving marker behind the selected item.
 *
 * @cssproperty --field-label-color - Color of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-size - Size of the label of every field, set once for all of them.
 * @cssproperty --field-label-font-weight - Weight of the label of every field, set once for all of them.
 * @cssproperty --toggle-group-background-color - Behind the items: the groove under `marker="segmented"`, and nothing by default.
 * @cssproperty --toggle-group-border-color - The group's frame and the hairlines between joined segments, and the groove's edge under `marker="segmented"`.
 * @cssproperty --toggle-group-hover-background-color - The wash under the pointer, which glides from item to item.
 * @cssproperty --toggle-group-indicator-color - The fill of the moving marker, and of each pressed item under `selection-mode="multiple"`.
 * @cssproperty --toggle-group-indicator-shadow - The shadow of the moving marker and of each pressed item.
 * @cssproperty --toggle-group-item-radius - Corner radius of each item, the marker, and a pressed item's fill. Without it, the curve stays concentric with the groove.
 * @cssproperty --toggle-group-radius - Corner radius of the group's frame, or of the groove under `marker="segmented"`.
 */
@customElement('helix-toggle-group')
export class HelixToggleGroup extends HelixHeadlessToggleGroup {
  /**
   * Sets the first item's words on the group's own edge, with the thumb
   * hanging past it, under `marker="segmented"`.
   *
   * The thumb, which is the state fill, starts `--helix-space-fill-outdent`,
   * 12px, before the group's edge, and each item's inset is the outdent, so
   * the first label lands on the keyline the content around it starts on, and
   * the thumb hangs as a selected row's fill below it does. The groove keeps
   * its padding and its edge, drawn clear, and starts that much further out,
   * and its corner is the thumb's plus that inset, so the two nest.
   *
   * **Off by default**, because only you know that the group starts a line on
   * the keyline. The parent leaves the room. The joined form is a bordered
   * control, which puts its outer edge on the keyline, so `bleed` changes
   * nothing there.
   */
  @property({ reflect: true, type: Boolean })
  bleed = false

  /**
   * How the items share the row. Unset, each is as wide as its own words.
   * `even` gives every item the width of the widest one, with its words
   * centered.
   *
   * Use `even` for two to four short words of different lengths, where uneven
   * items read as uneven weight. The group is then as wide as its items need,
   * and a group you stretch shares the row equally. Where the row is too
   * narrow for every item at that width, the items take their own widths
   * and wrap, as they do with no `layout`.
   *
   * It applies to a row. A column of items is one width whatever `layout` says.
   */
  @property({ reflect: true })
  layout?: 'even'

  /**
   * How the chosen item is marked: unset, joined segments with a quiet fill
   * and an ink underline along the chosen one's foot; `segmented`, a groove with a
   * raised thumb that slides to it.
   *
   * **Joined is the resting form**: it tells
   * the choice by a fill, an underline and the label's strength, never by hue,
   * and its hairline frame matches a field's. `segmented` is the groove this
   * group drew until then, the same word and the same groove as `Tabs`'
   * `marker="segmented"`, offered for a softer look.
   *
   * Reflected and left unset by default, so the host carries nothing a
   * consumer's server markup does not already have.
   */
  @property({ reflect: true })
  marker?: 'segmented'

  /**
   * How the group is set apart from the page.
   *
   * Separation rather than emphasis, because what `plain` drops is the
   * background *and* the border: the question is where the group ends, not how
   * much ink it claims. Unset, the group is framed: joined segments in a
   * hairline frame, or under `marker="segmented"` a groove with a fill and an
   * edge. `plain` drops the frame and keeps the hairlines between joined
   * segments. There is no `outlined`: with no fill, a white thumb on a white
   * page disappears.
   *
   * **The track itself is not on this axis.** Which marker the group draws
   * is `marker`; `segmented` there is the same groove `Tabs` opts into with
   * its own `marker="segmented"`.
   */
  @property({ reflect: true })
  separation?: 'plain'

  /** Watches what decides how the row is laid out: the room for an even one, and whether a joined one wrapped. */
  private room: ResizeObserver | undefined

  /** The frame the row is measured again in. */
  private measuring = 0

  override connectedCallback(): void {
    super.connectedCallback()
    /* A group moved to a new parent has a new one to watch. */
    if (this.hasUpdated) {
      this.requestUpdate()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.unwatch()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    const row = this.orientation !== 'vertical'
    const even = row && this.layout === 'even'
    const joined = row && this.marker === undefined
    if (!even) {
      this.track?.removeAttribute('data-uneven')
    }
    if (!joined) {
      this.track?.removeAttribute('data-one-row')
    }
    if (!(even || joined)) {
      this.unwatch()
      return
    }
    this.watch(even)
    this.readRow()
  }

  /** Reads the row as it is laid out now, and marks the track with what it found. */
  private readRow(): void {
    if (this.layout === 'even') {
      this.fitRow()
    }
    if (this.marker === undefined) {
      this.markOneRow()
    }
  }

  /**
   * Marks the track `data-one-row` while every item stands on one line.
   *
   * **On a touch screen an item's press then reaches above and below the
   * group**, which the sheet reads this for. A sheet cannot tell a wrapped
   * row, where the reach would take the press from the row beside it. An item
   * in a wrapper of the page's own leaves the group unmarked, since the sheet
   * cannot round the fill of an item it does not hold.
   */
  private markOneRow(): void {
    const items = [...this.children].filter((one) => one.matches('helix-toggle')) as HTMLElement[]
    const own = items.length > 0 && items.length === this.querySelectorAll('helix-toggle').length
    this.track?.toggleAttribute(
      'data-one-row',
      own && items.every((one) => one.offsetTop === items[0]?.offsetTop),
    )
  }

  protected override renderMarks(): TemplateResult {
    return html`<div part="frame">${super.renderMarks()}</div>`
  }

  private get track(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>('[part="track"]') ?? null
  }

  /**
   * Observes the group and its items, and for an even row its parent and the
   * page.
   *
   * **The group alone is not enough.** One that fell back is as wide as its
   * words, so it keeps its width while the room around it grows, and it would
   * never be even again. The page is for a parent that is itself as wide as
   * what it holds. Read again on every update, as items come and go;
   * observing an element twice does nothing.
   */
  private watch(even: boolean): void {
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    /* In a frame of its own: falling back changes the group's height, and a
       size changed inside the callback that reported it raises the browser's
       resize loop error on the page. */
    this.room ??= new ResizeObserver(() => {
      cancelAnimationFrame(this.measuring)
      this.measuring = requestAnimationFrame(() => this.readRow())
    })
    const around = even ? [this.parentElement, document.documentElement] : []
    for (const one of [this, ...around, ...this.children]) {
      if (one) {
        this.room.observe(one)
      }
    }
  }

  private unwatch(): void {
    cancelAnimationFrame(this.measuring)
    this.room?.disconnect()
    this.room = undefined
  }

  /**
   * Keeps the row even where every item fits at the widest one's width, and
   * marks the track `data-uneven` where one does not.
   *
   * **The sheet draws the even row without this**, so a server's first paint
   * has it. What a sheet cannot do is wrap one: a grid keeps its
   * columns in one row, and a flex row wraps and is as wide as its words. Always
   * measured from the even row, whichever is shown, so the answer never
   * depends on the last one.
   */
  private fitRow(): void {
    const track = this.track
    if (!track) {
      return
    }
    track.removeAttribute('data-uneven')
    const given = widthOf(track)
    /* Nothing is laid out, as in a closed dialog. Its opening reports a size. */
    if (given === 0) {
      return
    }
    track.setAttribute('data-measuring', '')
    const needed = widthOf(track)
    track.removeAttribute('data-measuring')
    track.toggleAttribute('data-uneven', given < needed - 0.5)
  }

  static override styles: CSSResultGroup = [
    fieldStyles,
    fieldStackedStyles,
    focusRingStyles,
    styles,
  ]
}

/** How wide a box is laid out, which a group drawn turned or scaled keeps. */
const widthOf = (box: Element): number => Number.parseFloat(getComputedStyle(box).inlineSize) || 0

declare global {
  interface HTMLElementTagNameMap {
    'helix-toggle-group': HelixToggleGroup
  }
}
