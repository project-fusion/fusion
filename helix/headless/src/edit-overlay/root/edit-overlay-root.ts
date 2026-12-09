import {
  customElement,
  drawStatus,
  formatWords,
  HelixElement,
  numberConverter,
  placeKey,
  ReorderController,
  type ReorderMove,
  requestReorder,
  StatusController,
  whenHydrated,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { styleMap } from 'lit/directives/style-map.js'
import { type EditBox, lineBoxesOf, overlaps, tagCorner } from '../geometry.js'

/** An element's own box, in the coordinates of the overlay whose box is `origin`. */
const boxOf = (element: Element, origin: DOMRect): EditBox => {
  const box = element.getBoundingClientRect()
  return {
    height: box.height,
    width: box.width,
    x: box.left - origin.left,
    y: box.top - origin.top,
  }
}

import { HelixHeadlessEditOverlayOutline } from '../outline/edit-overlay-outline.js'

/** Whether two lists of boxes are the same boxes, so a measure that found nothing new writes nothing. */
const sameBoxes = (one: readonly EditBox[] | undefined, other: readonly EditBox[]): boolean =>
  one !== undefined &&
  one.length === other.length &&
  one.every(
    (box, at) =>
      box.x === other[at]?.x &&
      box.y === other[at]?.y &&
      box.width === other[at]?.width &&
      box.height === other[at]?.height,
  )

/**
 * @summary The selection chrome an editor draws over content it does not own: outlines with name tags, block tools, a format bar, and moves.
 *
 * @description
 * Lay the overlay over the content, the same size, and put an `Edit Overlay
 * Outline` in it for each block and field you show. The overlay draws nothing
 * of its own and takes no pointer events, so the content under it keeps its
 * clicks, its text selection, and its caret.
 *
 * **Content in another document.** Every outline takes its boxes as data, in
 * `rects`, in the overlay's coordinates. An overlay laid exactly over a frame
 * takes the boxes the frame's own script measures there, as they are, so a
 * studio can draw the chrome for a site in a frame from the messages its
 * script sends. Where the overlay covers more than the frame, set
 * `origin-x` and `origin-y` to where the frame's top left corner sits in it,
 * and send the boxes in the frame's viewport coordinates as they are. Send
 * them again when the frame scrolls or changes size. Measure a field as the lines of its text: a `Range` over
 * its contents gives one box per line from `getClientRects()`, which is what
 * the family's `lineBoxesOf` does. For content in the same document, give an
 * outline `for` and the overlay measures it.
 *
 * ```html
 * <helix-edit-overlay inset-top="56">
 *   <helix-edit-overlay-outline value="hero" name="Hero" status="chosen" movable rects="0 0 1200 640">
 *     <helix-edit-overlay-tools slot="toolbar"></helix-edit-overlay-tools>
 *   </helix-edit-overlay-outline>
 *   <helix-edit-overlay-outline value="facts" name="Facts" status="hover" addable rects="0 640 1200 180"></helix-edit-overlay-outline>
 * </helix-edit-overlay>
 * ```
 *
 * **Moving blocks.** A `movable` block's tag is its grip. Drag it, and a
 * line marks the gap the block lands in while a copy of the tag follows the
 * pointer. Or press it with Enter, Space, or a click to pick the block up,
 * move it with the arrow keys, and press it again to drop it. With focus on a
 * block's tag or tools, Alt with Up or Down moves the block a place at once,
 * and Alt with Home or End moves it to either end. Every step is said in the
 * overlay's live region.
 *
 * The overlay moves no block itself. A drop sends `helix-before-reorder`,
 * which you can refuse, and then `helix-reorder`, whose `keys` hold every
 * block's `value` in the new order: move your content, and give the outlines
 * their new boxes.
 *
 * | Key, on a held block's tag | What it does |
 * |---|---|
 * | Up, Down | Moves the block a place up or down. |
 * | Home, End | Moves the block to the start or the end. |
 * | Enter, Space | Drops the block where the line is. |
 * | Escape | Puts the block back where it was. |
 *
 * @since 0.274.0
 * @status experimental
 * @category editors
 * @aliases Selection overlay, Canvas editor, Visual editor, Block outline
 * @use Editing content in place, such as a page in a site builder, where the editor does not own the markup it outlines.
 * @instead editor - Rich text that Helix draws and edits itself.
 * @instead canvas - A free board of cards placed anywhere and linked.
 * @instead tree - The page's blocks as a list in a sidebar, reordered by their grips.
 * @anatomy outline, tools, format-bar, insertion
 * @practice Write an outline for every block, with a `value`, and give a `status` to the ones you show. - The overlay finds where a dragged block lands among all of them.
 * @practice Lay the overlay over the frame at the frame's own size. - The boxes a frame measures are then the overlay's coordinates as they are.
 * @practice Set `inset-top` to the height of the site's fixed header. - Tags and tools then stay below the header the site draws over its content.
 * @documentation https://fusion.dev/design/components/edit-overlay
 *
 * @slot - The outlines, and a format bar.
 *
 * @event {HelixBeforeReorderEvent} helix-before-reorder - Fired when a block is dropped at a new place, with every block's value in the new order. Cancelable: cancel it to keep the block where it is.
 * @event {HelixReorderEvent} helix-reorder - Fired after `helix-before-reorder` when nobody canceled it. Move your blocks to the order in `keys`.
 *
 * @csspart drag-preview - A copy of the tag a pointer drags, which follows the pointer in the top layer until the block is let go. Hidden from assistive technology.
 * @csspart insertion - The line that marks the gap a moved block lands in. It carries `--edit-overlay-insertion-x`, `-y`, and `-width`, and is hidden while no block is moved.
 * @csspart live - The region that says each step of a move to screen readers. Drawn from the first move. Visually hidden in the styled tier.
 *
 * @cssproperty --edit-overlay-insertion-width - The width of the gap a moved block lands in, in pixels. Written on the `insertion` part.
 * @cssproperty --edit-overlay-insertion-x - The left edge of the gap, from the overlay's left edge, in pixels. Written on the `insertion` part.
 * @cssproperty --edit-overlay-insertion-y - The middle of the gap, from the overlay's top edge, in pixels. Written on the `insertion` part.
 *
 * @cssstate moving - A block is held, by a pointer or the keys.
 */
@customElement('helix-headless-edit-overlay')
export class HelixHeadlessEditOverlay extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-edit-overlay': { droppedLabel: 'Abgelegt' } })`.
   */
  static words = 'helix-edit-overlay'

  /** What screen readers hear when a held block is put back, or a move is refused. */
  @words
  @property({ attribute: 'canceled-label' })
  canceledLabel = 'Canceled'

  /** What screen readers hear when a block is dropped. `{name}` is the block's name. */
  @words
  @property({ attribute: 'dropped-label' })
  droppedLabel = 'Dropped {name}'

  /**
   * How far down the overlay the content's own fixed header reaches, in
   * pixels, such as a site's sticky navigation. Tags and tools stay below it.
   */
  @property({ attribute: 'inset-top', converter: numberConverter('inset-top', 0) })
  insetTop = 0

  /**
   * What screen readers hear each time a block moves. `{name}` is the block's
   * name, `{position}` the place it would go, counting from 1, and `{count}`
   * the number of blocks.
   */
  @words
  @property({ attribute: 'moved-label' })
  movedLabel = '{name} moved to position {position} of {count}'

  /**
   * Where the origin of every outline's `rects` and the format bar's `rect`
   * sits across the overlay, in pixels: the left edge of the frame whose
   * viewport the boxes were measured in, when the overlay covers more than
   * that frame. 0, the default, lays the boxes from the overlay's own left
   * edge.
   */
  @property({ attribute: 'origin-x', converter: numberConverter('origin-x', 0) })
  originX = 0

  /**
   * Where the origin of the boxes sits down the overlay, in pixels: the top
   * edge of the frame whose viewport they were measured in. 0, the default,
   * lays them from the overlay's own top edge.
   */
  @property({ attribute: 'origin-y', converter: numberConverter('origin-y', 0) })
  originY = 0

  /** What screen readers hear when a key or a click picks up a block. `{name}` is the block's name. */
  @words
  @property({ attribute: 'picked-up-label' })
  pickedUpLabel = 'Picked up {name}'

  /** The region that says each step of a move. */
  private readonly status = new StatusController(this)

  /** Moving blocks by their tags. The blocks are the page's, so a drop asks the page to move them. */
  private readonly reorder = new ReorderController(this, {
    axis: 'block',
    box: (key) => this.viewportBox(this.blockFor(key)),
    current: (event) => this.outlineOf(event)?.value,
    drop: (move) => this.requestMove(move),
    enabled: () => this.blocks.some((block) => block.grips),
    grip: (event) => {
      const outline = this.outlineOf(event)
      const element = outline?.grips ? outline.tagElement : null
      return outline && element && event.composedPath().includes(element)
        ? { element, key: outline.value }
        : undefined
    },
    item: (event) => this.outlineOf(event)?.value,
    keys: () => this.blocks.map((block) => block.value),
    name: (key) => this.blockFor(key)?.name || key,
    preview: (key) => this.blockFor(key)?.tagElement,
    refocus: (key) => this.blockFor(key)?.tagElement?.focus(),
    say: (said) => this.status.say(said),
  })

  /** Every outline in the overlay, in order. */
  get outlines(): HelixHeadlessEditOverlayOutline[] {
    return this.knownChildren.filter(
      (child): child is HelixHeadlessEditOverlayOutline =>
        child instanceof HelixHeadlessEditOverlayOutline,
    )
  }

  /** The blocks a move goes among: every block outline with a `value`, in order. */
  get blocks(): HelixHeadlessEditOverlayOutline[] {
    return this.outlines.filter((outline) => outline.block && outline.value !== '')
  }

  /**
   * Moves the block with that value `by` places, as Alt with an arrow does,
   * and says where it went. Asks with `helix-before-reorder` first, and
   * returns whether the move stood. Used by a block's tools.
   */
  moveBlock(value: string, by: number): boolean {
    const keys = this.blocks.map((block) => block.value)
    const from = keys.indexOf(value)
    const to = Math.max(0, Math.min(keys.length - 1, from + by))
    if (from < 0 || to === from) {
      return false
    }
    const stood = this.requestMove({ from, key: value, to })
    this.status.say(
      stood
        ? formatWords(this, 'movedLabel', {
            count: keys.length,
            name: this.blockFor(value)?.name || value,
            position: to + 1,
          })
        : this.canceledLabel,
    )
    return stood
  }

  /** The outline that stands for a value. */
  private blockFor(key: string): HelixHeadlessEditOverlayOutline | undefined {
    return this.blocks.find((block) => block.value === key)
  }

  /** The outline an event passed through. */
  private outlineOf(event: Event): HelixHeadlessEditOverlayOutline | undefined {
    return event
      .composedPath()
      .find(
        (one): one is HelixHeadlessEditOverlayOutline =>
          one instanceof HelixHeadlessEditOverlayOutline && this.outlines.includes(one),
      )
  }

  /** An outline's box as the window measures it, for the pointer to be read against. */
  private viewportBox(outline: HelixHeadlessEditOverlayOutline | undefined): DOMRect | undefined {
    const box = outline?.box
    if (!box) {
      return undefined
    }
    const origin = this.getBoundingClientRect()
    return new DOMRect(origin.left + box.x, origin.top + box.y, box.width, box.height)
  }

  /**
   * Asks the page to move a block: `helix-before-reorder`, which can refuse
   * it, then `helix-reorder`. Reports whether it stood.
   */
  private requestMove({ from, key, to }: ReorderMove): boolean {
    const old = this.blocks.map((block) => block.value)
    const keys = placeKey(old, old, key, to)
    return requestReorder(this, {
      from,
      key,
      keys,
      kind: 'item',
      to: keys.indexOf(key),
      value: keys.join(','),
    })
  }

  /** The frame the next arrangement waits for. */
  private arranging = 0

  /** Watches the overlay and every measured element for a change of size. */
  private sizes: ResizeObserver | undefined

  /** The elements `sizes` watches, besides the overlay. */
  private watched = new Set<Element>()

  /** How far in from its corner each field's tag sits, measured the first time it is drawn. */
  private readonly insets = new WeakMap<HelixHeadlessEditOverlayOutline, number>()

  /**
   * Measures and places the outlines again on the next frame: the boxes of
   * every `for`, the edge each tag sits on, and how much of each the header
   * covers. An outline asks for it when its boxes or status change.
   */
  arrangeSoon(): void {
    if (typeof requestAnimationFrame !== 'function' || this.arranging) {
      return
    }
    this.arranging = requestAnimationFrame(() => {
      this.arranging = 0
      this.arrange()
    })
  }

  /** Measures and places the outlines now. */
  private arrange(): void {
    if (!this.isConnected) {
      return
    }
    const origin = this.getBoundingClientRect()
    const scope = this.getRootNode() as Document | ShadowRoot
    const outlines = this.outlines
    const targets = new Set<Element>()
    for (const outline of outlines) {
      if (outline.for === '') {
        continue
      }
      const target = scope.getElementById?.(outline.for)
      if (!target) {
        continue
      }
      targets.add(target)
      const boxes = outline.block
        ? [boxOf(target, origin)]
        : lineBoxesOf(target, { x: origin.left, y: origin.top })
      if (!sameBoxes(outline.measured, boxes)) {
        whenHydrated(outline, () => {
          outline.measured = boxes
        })
      }
    }
    this.watch(targets)
    for (const child of this.knownChildren) {
      ;(child as { replace?: () => void }).replace?.()
    }
    const crowding = this.crowders(origin)
    const bounds = this.bounds
    for (const outline of outlines) {
      const box = outline.box
      if (!box) {
        continue
      }
      const obscured = Math.max(0, Math.min(box.height, this.insetTop - box.y))
      if (outline.block) {
        /* The tools read the block's place, which a move changes. */
        for (const child of outline.children) {
          if (child.slot === 'toolbar') {
            ;(child as Partial<HelixElement>).requestUpdate?.()
          }
        }
      }
      const tag = outline.tagElement
      if (!tag || outline.status === undefined) {
        whenHydrated(outline, () => {
          outline.obscured = obscured
        })
        continue
      }
      const drawn = this.drawnBox(outline, origin)
      const size = tag.getBoundingClientRect()
      const left = size.left - origin.left - drawn.x
      const right = drawn.x + drawn.width - (size.right - origin.left)
      const inset = this.insets.get(outline) ?? Math.max(0, outline.tagAt === 'left' ? left : right)
      this.insets.set(outline, inset)
      /* A block's tag keeps off every field and the tools, its own among
         them; a field's off the other fields and the tools. */
      const others = this.fieldBoxes(origin, outline).concat(crowding)
      const corner = tagCorner(
        drawn,
        { height: size.height, width: size.width },
        inset,
        others,
        bounds,
        outline.block ? 'inside' : 'outside',
      )
      const clipped = outline.block
        ? Math.max(0, drawn.y + drawn.height - (bounds.y + bounds.height))
        : 0
      whenHydrated(outline, () => {
        outline.tagEdge = corner.edge
        outline.tagAlign = corner.side
        outline.obscured = obscured
        outline.clipped = clipped
      })
    }
  }

  /** The overlay's box less the site's fixed header, where tags and the bar may go. */
  private get bounds(): EditBox {
    return {
      height: Math.max(0, this.clientHeight - this.insetTop),
      width: this.clientWidth,
      x: 0,
      y: this.insetTop,
    }
  }

  /** An outline's drawn box, padding included, or its boxes' union while it draws none. */
  private drawnBox(outline: HelixHeadlessEditOverlayOutline, origin: DOMRect): EditBox {
    const part = outline.shadowRoot?.querySelector('[part="outline"]')
    const box = part ? boxOf(part, origin) : undefined
    return box && box.width > 0 ? box : (outline.box ?? { height: 0, width: 0, x: 0, y: 0 })
  }

  /**
   * The fields a tag or the format bar must not cover: every field outline,
   * with a status or without one, but `except`.
   */
  private fieldBoxes(origin: DOMRect, except?: HelixHeadlessEditOverlayOutline): EditBox[] {
    return this.outlines
      .filter((outline) => !outline.block && outline !== except && outline.box)
      .map((outline) => this.drawnBox(outline, origin))
  }

  /** The chrome a field's tag must not cover: a shown block's tools, and the format bar. */
  private crowders(origin: DOMRect): EditBox[] {
    return this.outlines
      .filter((outline) => outline.status !== undefined)
      .flatMap((outline) => [...outline.children].filter((child) => child.slot === 'toolbar'))
      .concat(
        this.knownChildren.flatMap((child) => {
          const surface = (child as { surface?: HTMLElement | null }).surface
          return surface ? [surface] : []
        }),
      )
      .map((child) => boxOf(child, origin))
      .filter((box) => box.width > 0 && box.height > 0)
  }

  /**
   * @internal What the format bar must not cover over a selection: the field
   * the selection is in, and every other field and line of text the overlay
   * knows, with the field's own lines but the selected one. Read by the bar.
   */
  crowdingFor(anchor: EditBox): { field: EditBox | undefined; others: EditBox[] } {
    const origin = this.getBoundingClientRect()
    const middle = { x: anchor.x + anchor.width / 2, y: anchor.y + anchor.height / 2 }
    const holder = this.outlines.find((outline) => {
      const box = outline.box
      return (
        !outline.block &&
        box !== undefined &&
        middle.x >= box.x &&
        middle.x <= box.x + box.width &&
        middle.y >= box.y &&
        middle.y <= box.y + box.height
      )
    })
    const lines = (holder?.boxes ?? []).filter((line) => !overlaps(line, anchor))
    const tools = this.crowders(origin).filter((box) => box.width > 0)
    return {
      field: holder ? this.drawnBox(holder, origin) : undefined,
      others: this.fieldBoxes(origin, holder).concat(lines, tools),
    }
  }

  /** Watches the overlay and these elements for a change of size, and no others. */
  private watch(targets: Set<Element>): void {
    if (typeof ResizeObserver !== 'function') {
      return
    }
    this.sizes ??= new ResizeObserver(() => this.arrangeSoon())
    if (this.watched.size === 0) {
      this.sizes.observe(this)
    }
    for (const gone of this.watched) {
      if (!targets.has(gone) && gone !== this) {
        this.sizes.unobserve(gone)
        this.watched.delete(gone)
      }
    }
    for (const target of targets) {
      if (!this.watched.has(target)) {
        this.sizes.observe(target)
        this.watched.add(target)
      }
    }
    this.watched.add(this)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    /* Moved in the page, so the overlay is watched again; the elements its
       outlines measure are watched again as it arranges. */
    if (this.sizes) {
      this.sizes.observe(this)
      this.watched.add(this)
    }
    this.arrangeSoon()
    void document.fonts?.ready.then(() => this.arrangeSoon())
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.sizes?.disconnect()
    this.watched.clear()
    cancelAnimationFrame(this.arranging)
    this.arranging = 0
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('moving', this.reorder.held !== undefined)
    if (changed.has('insetTop')) {
      this.arrangeSoon()
    }
    /* The outlines and the bar draw their boxes from the origin. */
    if (this.hasUpdated && (changed.has('originX') || changed.has('originY'))) {
      for (const child of this.knownChildren) {
        ;(child as Partial<HelixElement>).requestUpdate?.()
        ;(child as { replace?: () => void }).replace?.()
      }
      this.arrangeSoon()
    }
    for (const block of this.blocks) {
      const move = this.reorder.moveOf(block.value)
      if (block.move !== move) {
        whenHydrated(block, () => {
          block.move = move
        })
      }
    }
  }

  /** Where the line goes for the gap a moved block would land in, or nothing. */
  private get insertion(): Record<string, string> | undefined {
    const mark = this.reorder.mark
    const blocks = this.blocks
    const at = mark ? blocks.findIndex((block) => block.value === mark.key) : -1
    const box = blocks[at]?.box
    if (!mark || !box) {
      return undefined
    }
    const beside = blocks[mark.edge === 'before' ? at - 1 : at + 1]?.box
    const edge = mark.edge === 'before' ? box.y : box.y + box.height
    const y = beside
      ? mark.edge === 'before'
        ? (beside.y + beside.height + box.y) / 2
        : (edge + beside.y) / 2
      : edge
    return {
      '--edit-overlay-insertion-width': `${box.width}px`,
      '--edit-overlay-insertion-x': `${box.x}px`,
      '--edit-overlay-insertion-y': `${y}px`,
    }
  }

  protected override render(): TemplateResult {
    const insertion = this.insertion
    return html`<slot @slotchange=${() => this.arrangeSoon()}></slot><span
        part="insertion"
        aria-hidden="true"
        ?hidden=${!insertion}
        style=${insertion ? styleMap(insertion) : nothing}
      ></span>${drawStatus(this.status)}${this.reorder.drawDragPreview()}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-edit-overlay': HelixHeadlessEditOverlay
  }
}
