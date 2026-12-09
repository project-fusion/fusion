import {
  customElement,
  drawIcon,
  HelixBeforeChangeEvent,
  HelixElement,
  numberConverter,
  stopPress,
  words,
} from '@fusion.dev/helix-core'
import {
  code,
  link,
  listBullets,
  listNumbers,
  quotes,
  textB,
  textH,
  textItalic,
  textStrikethrough,
} from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { styleMap } from 'lit/directives/style-map.js'
import { html } from 'lit/static-html.js'
import {
  boxesConverter,
  type EditBox,
  lineBoxesOf,
  originOf,
  type Placed,
  placeBar,
  placeBarClear,
  shiftBoxes,
  unionOf,
} from '../geometry.js'
/* Side-effect, for the controls this renders. Both tiers import them, because
   this tier writes the template and the styled tier inherits it. */
import '../../icon-button/index.js'
import '../../toolbar/index.js'

/** A mark the bar can offer, in the order it draws them. */
export const EDIT_MARKS = [
  'bold',
  'italic',
  'strike',
  'code',
  'link',
  'heading',
  'bullet-list',
  'ordered-list',
  'quote',
] as const

/** A mark the bar can offer. */
export type EditMark = (typeof EDIT_MARKS)[number]

const ICONS = {
  bold: textB,
  'bullet-list': listBullets,
  code,
  heading: textH,
  italic: textItalic,
  link,
  'ordered-list': listNumbers,
  quote: quotes,
  strike: textStrikethrough,
} as const

/** A list of words separated by white space, with none for an empty string. */
const listOf = (value: string): string[] => value.split(/\s+/).filter(Boolean)

/**
 * @summary A bar over selected text that offers the marks its field allows, such as bold, italic, and link.
 *
 * @description
 * Set `marks` to the marks the field allows, read from your schema, and the
 * bar offers those and no others. A field that allows none, such as a plain
 * title, gets no bar: with `marks` empty it draws nothing.
 *
 * Give it the selection's boxes in `rect`, in the overlay's coordinates, or
 * name an element in the same document with `for`, and it sits centered above
 * them where that covers no text the overlay knows: the other fields' outlines,
 * with a status or without one, and the field's own lines. Otherwise it goes
 * below the selection, below the field, or above the field, in that order. It is a `Toolbar`, so it is one tab stop
 * and the arrow keys move between its marks.
 *
 * `value` is the marks the selection carries, each pressed. A press asks with
 * `helix-before-change`, which you can refuse, then presses or releases the
 * mark and sends `change`: apply the mark to the selection, and set `value`
 * again as the selection moves.
 *
 * | Mark | Icon |
 * |---|---|
 * | `bold` | B |
 * | `italic` | I |
 * | `strike` | Struck S |
 * | `code` | Angle brackets |
 * | `link` | Chain |
 * | `heading` | H |
 * | `bullet-list` | Bullets |
 * | `ordered-list` | Numbers |
 * | `quote` | Quotation marks |
 *
 * @since 0.274.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @slot - Your own controls, after the marks.
 *
 * @event {Event} change - Fired after a mark is pressed or released.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before a mark is pressed or released, with the marks `value` would hold. Cancelable: call `preventDefault()` to leave the marks as they are.
 *
 * @csspart controls - The bar, a `Toolbar`. It carries where it goes as `--edit-overlay-format-bar-x` and `-y`, and `data-placed` once it has been measured.
 * @csspart controls-focus - The bar's focus ring, which travels from mark to mark.
 * @csspart controls-toolbar - The bar's row of marks.
 * @csspart mark - Each mark's button.
 * @csspart mark-button - Each mark button's inner button.
 * @csspart mark-live - Each mark button's live region.
 * @csspart mark-pressed - A mark's button while the selection carries the mark, beside `mark`.
 * @csspart mark-spinner - The ring a mark button turns while it is pending.
 * @csspart mark-text - The box a mark button's icon sits in.
 *
 * @cssproperty --edit-overlay-format-bar-x - The bar's left edge, from the overlay's left edge, in pixels. Written on the `controls` part.
 * @cssproperty --edit-overlay-format-bar-y - The bar's top edge, from the overlay's top edge, in pixels. Written on the `controls` part.
 *
 * @cssstate below - The bar sits below the selection or the field, there being no clear room above.
 */
@customElement('helix-headless-edit-overlay-format-bar')
export class HelixHeadlessEditOverlayFormatBar extends HelixElement {
  /**
   * The key this element's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-edit-overlay-format-bar': { boldLabel: 'Fett' } })`.
   */
  static words = 'helix-edit-overlay-format-bar'

  /** The name of the bold mark. */
  @words
  @property({ attribute: 'bold-label' })
  boldLabel = 'Bold'

  /** The name of the bulleted list mark. */
  @words
  @property({ attribute: 'bullet-list-label' })
  bulletListLabel = 'Bulleted list'

  /** The name of the code mark. */
  @words
  @property({ attribute: 'code-label' })
  codeLabel = 'Code'

  /** The name the bar gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Format'

  /**
   * The id of an element in the same document whose text is the selection, in
   * place of `rect`, such as a highlight you draw over the selected words. The
   * bar measures the lines of its text.
   */
  @property()
  for = ''

  /** The name of the heading mark. */
  @words
  @property({ attribute: 'heading-label' })
  headingLabel = 'Heading'

  /** The name of the italic mark. */
  @words
  @property({ attribute: 'italic-label' })
  italicLabel = 'Italic'

  /** The name of the bar, read by screen readers. Empty leaves the name to `fallbackLabel`. */
  @property()
  label = ''

  /** The name of the link mark. */
  @words
  @property({ attribute: 'link-label' })
  linkLabel = 'Link'

  /**
   * The marks the field allows, as a list of `bold`, `italic`, `strike`,
   * `code`, `link`, `heading`, `bullet-list`, `ordered-list`, and `quote`. They
   * are always drawn in that order. Empty, the default, draws no bar.
   */
  @property()
  marks = ''

  /** The gap between the bar and the selected text, in pixels. */
  @property({ converter: numberConverter('offset', 8, 'pixels') })
  offset = 8

  /** The name of the numbered list mark. */
  @words
  @property({ attribute: 'ordered-list-label' })
  orderedListLabel = 'Numbered list'

  /** Where the bar goes, once it has been measured. */
  @state()
  private placed: Placed | undefined

  /** The name of the quote mark. */
  @words
  @property({ attribute: 'quote-label' })
  quoteLabel = 'Quote'

  /**
   * The boxes of the selected text, in the overlay's coordinates, moved by the
   * overlay's `origin-x` and `origin-y`, which the bar sits above. As an attribute, four numbers to a box, `x y width
   * height`, with boxes separated by commas, or JSON. Without any, the bar
   * draws nothing.
   */
  @property({ converter: boxesConverter })
  rect: EditBox[] = []

  /** The name of the strikethrough mark. */
  @words
  @property({ attribute: 'strike-label' })
  strikeLabel = 'Strikethrough'

  /** The marks the selection carries, each pressed, as a list like `marks`. */
  @property()
  value = ''

  /** The marks the bar draws: the ones `marks` allows, in the bar's order. */
  get offered(): EditMark[] {
    const allowed = listOf(this.marks)
    return EDIT_MARKS.filter((mark) => allowed.includes(mark))
  }

  private nameOf(mark: EditMark): string {
    return {
      bold: this.boldLabel,
      'bullet-list': this.bulletListLabel,
      code: this.codeLabel,
      heading: this.headingLabel,
      italic: this.italicLabel,
      link: this.linkLabel,
      'ordered-list': this.orderedListLabel,
      quote: this.quoteLabel,
      strike: this.strikeLabel,
    }[mark]
  }

  /** Presses or releases a mark, asking first. */
  toggleMark(mark: EditMark): boolean {
    const now = listOf(this.value)
    const next = now.includes(mark) ? now.filter((one) => one !== mark) : [...now, mark]
    const value = EDIT_MARKS.filter((one) => next.includes(one)).join(' ')
    const asked = new HelixBeforeChangeEvent({ value })
    this.dispatchEvent(asked)
    if (asked.defaultPrevented) {
      return false
    }
    this.value = value
    this.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('below', this.placed?.side === 'below')
    if (['for', 'marks', 'offset', 'rect'].some((name) => changed.has(name))) {
      this.placed = undefined
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (this.placed === undefined) {
      this.place()
    }
  }

  /** @internal The bar's own box, which crowds an outline's tag. Read by the overlay. */
  get surface(): HTMLElement | null {
    return this.partNamed('controls')
  }

  /** Where the bar went last time, so a move it made asks the overlay to place the tags again. */
  private lastPlaced = ''

  /**
   * @internal Measures and places the bar again, after the overlay or the
   * selection moved. Called by the overlay as it places its outlines.
   */
  replace(): void {
    this.placed = undefined
  }

  /** Measures the bar and places it against the selection, inside the overlay. */
  private place(): void {
    const overlayBox = this.parentElement?.getBoundingClientRect()
    const target =
      this.for === ''
        ? null
        : (this.getRootNode() as Document | ShadowRoot).getElementById?.(this.for)
    const anchor = unionOf(
      target && overlayBox
        ? lineBoxesOf(target, { x: overlayBox.left, y: overlayBox.top })
        : shiftBoxes(this.rect, originOf(this).x, originOf(this).y),
    )
    const bar = this.partNamed('controls')
    const overlay = this.parentElement as (HTMLElement & { insetTop?: number }) | null
    if (!anchor || !bar || !overlay) {
      return
    }
    const top = overlay.insetTop ?? 0
    const size = { height: bar.offsetHeight, width: bar.offsetWidth }
    const bounds = { height: overlay.clientHeight - top, width: overlay.clientWidth, x: 0, y: top }
    const crowd = (
      overlay as {
        crowdingFor?: (anchor: EditBox) => { field: EditBox | undefined; others: EditBox[] }
      }
    ).crowdingFor?.(anchor)
    const placed = crowd?.field
      ? placeBarClear(anchor, crowd.field, size, bounds, this.offset, crowd.others)
      : placeBar(anchor, size, bounds, this.offset)
    this.placed = placed
    const where = `${placed.side} ${placed.x} ${placed.y}`
    if (where !== this.lastPlaced) {
      this.lastPlaced = where
      ;(overlay as { arrangeSoon?: () => void }).arrangeSoon?.()
    }
  }

  protected override render(): TemplateResult | typeof nothing {
    const offered = this.offered
    if (offered.length === 0 || (this.rect.length === 0 && this.for === '')) {
      return nothing
    }
    const toolbar = this.tag('toolbar')
    const button = this.tag('icon-button')
    const pressed = listOf(this.value)
    const placed = this.placed
    const facts = placed
      ? {
          '--edit-overlay-format-bar-x': `${placed.x}px`,
          '--edit-overlay-format-bar-y': `${placed.y}px`,
        }
      : {}
    return html`<${toolbar}
      part="controls"
      exportparts="focus: controls-focus, toolbar: controls-toolbar"
      label=${this.label || this.fallbackLabel}
      style=${styleMap(facts)}
      ?data-placed=${placed !== undefined}
    >
      ${offered.map((mark) => {
        const on = pressed.includes(mark)
        return html`<${button}
          part="mark${on ? ' mark-pressed' : ''}"
          exportparts="button: mark-button, live: mark-live, spinner: mark-spinner, text: mark-text"
          aria-pressed=${on ? 'true' : 'false'}
          label=${this.nameOf(mark)}
          value=${mark}
          @click=${() => this.toggleMark(mark)}
          @helix-press=${stopPress}
        >${drawIcon(ICONS[mark])}</${button}>`
      })}<slot></slot>
    </${toolbar}>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-edit-overlay-format-bar': HelixHeadlessEditOverlayFormatBar
  }
}
