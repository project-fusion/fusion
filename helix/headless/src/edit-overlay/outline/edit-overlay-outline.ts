import { customElement, drawIcon, formatWords, HelixElement, words } from '@fusion.dev/helix-core'
import { dotsSixVertical, plus } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styleMap } from 'lit/directives/style-map.js'
import { HelixBlockAddEvent } from '../events/index.js'
import {
  boxesConverter,
  type EditBox,
  originOf,
  shiftBoxes,
  type TagSide,
  unionOf,
} from '../geometry.js'

/**
 * @summary One outline over a block or a field of content the editor does not own, with its name on a tag.
 *
 * @description
 * An outline is one rounded rectangle around every box you give it, so a
 * heading that wraps onto three lines has one outline, never three. Give it
 * the boxes in `rects`, in the overlay's coordinates, or name an element in the
 * same document with `for` and the overlay measures it.
 *
 * `status` says what the outline shows, and an outline without one draws
 * nothing: write one outline for every block on the page, so the overlay knows
 * where each block is for a move, and give a status to the ones you show.
 *
 * - `hover` is the block or field under the pointer.
 * - `chosen` is the one being edited, with its tools.
 * - `presence` is one another person is editing, in their `color`, with their
 *   name on the tag.
 * - `proposed` is a change the assistant proposes, not yet kept.
 *
 * A tag takes the first corner where it covers nothing the overlay knows. A
 * block's tag sits inside the block, trying top left, top right, bottom left,
 * then bottom right. A field's stands just outside its edge, trying top
 * right, top left, bottom right, then bottom left. Both keep off every field
 * outline, with a status or without one, a block's tools, the format bar,
 * and the overlay's `inset-top`, so write a field outline without a status
 * for text you want kept clear.
 *
 * **A `movable` block's tag is its grip.** Drag the tag to move the block, or
 * press it to pick the block up and move it with the arrow keys, as `Edit
 * Overlay` says. An `addable` block draws a button on its lower edge that
 * adds a block after it.
 *
 * @since 0.274.0
 * @status experimental
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @slot toolbar - The block's tools, an `Edit Overlay Tools`, drawn at the outline's top end corner.
 *
 * @event {HelixBlockAddEvent} helix-block-add - Fired when the add button on an `addable` block's lower edge is pressed, with the place the new block takes.
 *
 * @csspart add - The button on an `addable` block's lower edge that adds a block after it.
 * @csspart outline - The rounded rectangle around the content. It carries the union of the boxes as `--edit-overlay-outline-x`, `-y`, `-width`, and `-height`.
 * @csspart tag - The name on the outline's edge: a button that moves the block on a `movable` block.
 *
 * @cssproperty --edit-overlay-outline-clipped - How far a block runs past the foot of the overlay, in pixels, so its tag at a bottom corner sits in view. Written on the `outline` part.
 * @cssproperty --edit-overlay-outline-height - The height of the union of the boxes, in pixels. Written on the `outline` part.
 * @cssproperty --edit-overlay-outline-obscured - How much of the outline's top `inset-top` covers, in pixels, so the tools sit below it. Written on the `outline` part.
 * @cssproperty --edit-overlay-outline-person-color - Another person's color, from `color`. Written on the `outline` part while `color` is set.
 * @cssproperty --edit-overlay-outline-width - The width of the union of the boxes, in pixels. Written on the `outline` part.
 * @cssproperty --edit-overlay-outline-x - The left edge of the union of the boxes, from the overlay's left edge, in pixels. Written on the `outline` part.
 * @cssproperty --edit-overlay-outline-y - The top edge of the union of the boxes, from the overlay's top edge, in pixels. Written on the `outline` part.
 *
 * @cssstate chosen - The status is `chosen`.
 * @cssstate dragging - The block is being moved, by a pointer or the keys.
 * @cssstate drop-after - A moved block would land after this one.
 * @cssstate drop-before - A moved block would land before this one.
 * @cssstate field - The kind is `field`.
 * @cssstate hover - The status is `hover`.
 * @cssstate presence - The status is `presence`.
 * @cssstate proposed - The status is `proposed`.
 * @cssstate tag-bottom - The tag sits on the bottom edge, its top edge being crowded.
 * @cssstate tag-left - The tag sits at the left corner: a block's unless its left corners are crowded, a field's where its right ones are.
 */
@customElement('helix-headless-edit-overlay-outline')
export class HelixHeadlessEditOverlayOutline extends HelixElement {
  /**
   * The key this element's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-edit-overlay-outline': { moveLabel: '{name} verschieben' } })`.
   */
  static words = 'helix-edit-overlay-outline'

  /** Draws a button on the block's lower edge that adds a block after it. */
  @property({ type: Boolean })
  addable = false

  /** The name of the add button. `{name}` is the block's `name`. */
  @words
  @property({ attribute: 'add-label' })
  addLabel = 'Add a block after {name}'

  /**
   * @internal How far the outline runs past the foot of the overlay, so a
   * block's tag at a bottom corner sits in view. Set by the overlay.
   */
  @property({ attribute: false })
  clipped = 0

  /**
   * Another person's color, for a `presence` outline: any CSS color. Drawn on
   * the outline and its tag.
   */
  @property()
  color = ''

  /**
   * The id of an element in the same document that the outline goes around,
   * in place of `rects`. The overlay measures a block's own box and the lines
   * of a field's text, and measures again when the element or the overlay
   * changes size.
   */
  @property()
  for = ''

  /**
   * What the outline goes around: a `block`, which can be moved and carries
   * tools, or a `field` inside one. Unset is `block`.
   */
  @property()
  kind?: 'block' | 'field'

  /**
   * @internal The boxes the overlay measured for `for`. Set by the overlay.
   */
  @property({ attribute: false })
  measured: EditBox[] | undefined

  /**
   * Makes the tag the block's grip, which drags or picks up the block to move
   * it. Only a block moves: a `field` outline ignores it.
   */
  @property({ type: Boolean })
  movable = false

  /**
   * @internal Where the block stands in a move. Set by the overlay.
   */
  @property({ attribute: false })
  move: 'dragging' | 'drop-after' | 'drop-before' | undefined

  /** The name of a `movable` block's grip. `{name}` is the block's `name`. */
  @words
  @property({ attribute: 'move-label' })
  moveLabel = 'Move {name}'

  /** The name on the tag, such as Hero or Title. */
  @property()
  name = ''

  /**
   * @internal How much of the outline's top the overlay's `inset-top` covers.
   * Set by the overlay.
   */
  @property({ attribute: false })
  obscured = 0

  /** The name of the person a `presence` outline stands for, shown on its tag. */
  @property()
  person = ''

  /** What the tag says on a `proposed` outline. `{name}` is the block's `name`. */
  @words
  @property({ attribute: 'proposed-label' })
  proposedLabel = '{name}, proposed'

  /**
   * The boxes the outline goes around, in the overlay's coordinates, moved by
   * the overlay's `origin-x` and `origin-y`: the line boxes of a field's text,
   * or a block's box. As an attribute, four numbers to
   * a box, `x y width height`, with boxes separated by commas, or JSON.
   */
  @property({ converter: boxesConverter })
  rects: EditBox[] = []

  /**
   * What the outline shows: `hover`, `chosen`, `presence`, or `proposed`.
   * Unset, it draws nothing, and still marks where its block is.
   */
  @property()
  status?: 'chosen' | 'hover' | 'presence' | 'proposed'

  /**
   * @internal Which side of its edge a field's tag sits at. Set by the
   * overlay, which knows the other outlines.
   */
  @property({ attribute: false })
  tagAlign: 'left' | 'right' | undefined

  /**
   * The side of its edge the tag sits at: the one the overlay chose, or the
   * left for a block and the right for a field before it has chosen.
   */
  get tagAt(): 'left' | 'right' {
    return this.tagAlign ?? (this.block ? 'left' : 'right')
  }

  /**
   * @internal Which edge the tag sits on. Set by the overlay, which knows the
   * other outlines.
   */
  @property({ attribute: false })
  tagEdge: TagSide = 'top'

  /** The key of the block, which moves and tool events carry. */
  @property()
  value = ''

  /** The boxes in force: the measured ones for `for`, or `rects`. */
  get boxes(): EditBox[] {
    if (this.for !== '' && this.measured) {
      return this.measured
    }
    const origin = originOf(this)
    return shiftBoxes(this.rects, origin.x, origin.y)
  }

  /** The one rectangle around every box, or nothing while there are none. */
  get box(): EditBox | undefined {
    return unionOf(this.boxes)
  }

  /** Whether the outline goes around a block, which moves and carries tools. */
  get block(): boolean {
    return this.kind !== 'field'
  }

  /** The tag's element, the grip of a movable block. */
  get tagElement(): HTMLElement | null {
    return this.partNamed('tag')
  }

  /** What the tag says. */
  get tagWords(): string {
    if (this.status === 'presence' && this.person !== '') {
      return this.person
    }
    if (this.status === 'proposed') {
      return formatWords(this, 'proposedLabel', { name: this.name })
    }
    return this.name
  }

  /** Whether the tag moves the block. */
  get grips(): boolean {
    return this.movable && this.block
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('chosen', this.status === 'chosen')
    this.toggleState('hover', this.status === 'hover')
    this.toggleState('presence', this.status === 'presence')
    this.toggleState('proposed', this.status === 'proposed')
    this.toggleState('field', !this.block)
    this.toggleState('tag-bottom', this.tagEdge === 'bottom')
    this.toggleState('tag-left', this.tagAt === 'left')
    this.toggleState('dragging', this.move === 'dragging')
    this.toggleState('drop-after', this.move === 'drop-after')
    this.toggleState('drop-before', this.move === 'drop-before')
  }

  /**
   * Asks the overlay to place the outlines again when this one's boxes, its
   * status, or its tag's words change, since a tag moves to the bottom edge
   * where another outline crowds it.
   */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    const placed = ['for', 'name', 'person', 'kind', 'rects', 'status']
    if (placed.some((name) => changed.has(name))) {
      ;(this.parentElement as { arrangeSoon?: () => void } | null)?.arrangeSoon?.()
    }
  }

  /** The blocks beside this one, in their order, for the place an add takes. */
  private get siblings(): HelixHeadlessEditOverlayOutline[] {
    return [...(this.parentElement?.children ?? [])].filter(
      (one): one is HelixHeadlessEditOverlayOutline =>
        one instanceof HelixHeadlessEditOverlayOutline && one.block,
    )
  }

  private readonly handleAdd = (): void => {
    this.dispatchEvent(
      new HelixBlockAddEvent({ index: this.siblings.indexOf(this) + 1, value: this.value }),
    )
  }

  protected override render(): TemplateResult | typeof nothing {
    const box = this.box
    if (!box || this.status === undefined) {
      return html`<slot name="toolbar" hidden></slot>`
    }
    const facts: Record<string, string> = {
      '--edit-overlay-outline-clipped': `${this.clipped}px`,
      '--edit-overlay-outline-height': `${box.height}px`,
      '--edit-overlay-outline-obscured': `${this.obscured}px`,
      '--edit-overlay-outline-width': `${box.width}px`,
      '--edit-overlay-outline-x': `${box.x}px`,
      '--edit-overlay-outline-y': `${box.y}px`,
    }
    if (this.color !== '') {
      facts['--edit-overlay-outline-person-color'] = this.color
    }
    const said = this.tagWords
    const tag = this.grips
      ? html`<button
          part="tag"
          type="button"
          aria-label=${formatWords(this, 'moveLabel', { name: this.name })}
        >${drawIcon(dotsSixVertical)}<span>${said}</span></button>`
      : said === ''
        ? nothing
        : html`<span part="tag" aria-hidden="true">${said}</span>`
    const add =
      this.addable && this.block
        ? html`<button
            part="add"
            type="button"
            aria-label=${formatWords(this, 'addLabel', { name: this.name })}
            @click=${this.handleAdd}
          >${drawIcon(plus)}</button>`
        : nothing
    return html`<div part="outline" style=${styleMap(facts)}>${tag}<slot name="toolbar" ?hidden=${!this.block}></slot>${add}</div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-edit-overlay-outline': HelixHeadlessEditOverlayOutline
  }
}
