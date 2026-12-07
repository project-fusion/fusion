import {
  customElement,
  deepActiveElement,
  deepContains,
  focusableElements,
  HelixElement,
  isRtl,
  words,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import '../../drawer/index.js'
import { HelixStageInsetsEvent } from '../events/index.js'
import {
  boxAround,
  cornersOf,
  insetsOf,
  NO_CORNERS,
  NO_INSETS,
  REGIONS,
  type StageBox,
  type StageCornerInsets,
  type StageInsets,
  type StageRegion,
  sameCorners,
  sameInsets,
} from '../insets.js'

/**
 * The regions that fold into the sheet on a narrow stage, in the order the
 * sheet stacks them: the bottom row first, being what a resting sheet shows,
 * then the sides.
 */
const SHEETED: readonly StageRegion[] = ['bottom-start', 'bottom', 'bottom-end', 'start', 'end']

/** The fraction of the sheet on screen while it rests. */
const SHEET_REST = 0.34

/** Below this width, in pixels, `presentation="auto"` folds the sides into a sheet. */
const SHEET_BELOW = 640

/**
 * The first thing in a panel or a canvas that takes focus: the host where it
 * delegates focus, then its own shadow root, which is where a Map or a Graph
 * draws the region a reader pans with the keys, then its children.
 */
const firstFocusable = (element: HTMLElement): HTMLElement | undefined => {
  if (element.shadowRoot?.delegatesFocus === true) {
    return element
  }
  const own = element.shadowRoot
    ? focusableElements(element.shadowRoot as unknown as HTMLElement).find(
        (one) => one.localName !== 'slot',
      )
    : undefined
  return own ?? focusableElements(element)[0]
}

/**
 * @summary A full-bleed canvas, such as a map or a graph, with panels docked over it at its edges and corners.
 *
 * @description
 * The default slot is the canvas. It covers the stage, and the stage gives it
 * a position, so a Map with `fill` or a Graph takes the whole box. Every
 * other child names one of eight regions in its `slot`: `top-start`, `top`,
 * `top-end`, `start`, `end`, `bottom-start`, `bottom`, and `bottom-end`.
 * Panels in one region stack in the order you write them. The regions never
 * overlap: the top and bottom rows take the height their panels need, and
 * `start` and `end` sit between them. **Each side is one column**: its two
 * corners and its edge share it, as wide as the widest panel on that side,
 * and every panel there takes the column's width, so a toolbar in the corner
 * and a list under it share an edge. `top` and `bottom` are centered between
 * the two sides. Start and end follow the writing direction.
 *
 * A press between panels reaches the canvas, so a map still pans in the
 * space a region does not fill. The stage keeps its panels inside the safe
 * area of a phone with a notch or a home indicator.
 *
 * **The stage reports the space its panels take.** Each figure runs from the
 * stage's edge to the far side of the panels there. A panel in a corner
 * counts toward the edge it reaches into less, so a wide search field in the
 * top start corner takes space at the top and a tall list takes space at the
 * start. The canvas gets the figures as `--stage-inset-top`,
 * `--stage-inset-bottom`, `--stage-inset-start`, and `--stage-inset-end`, so
 * a canvas's own bars along an edge, such as a legend, can sit clear of the
 * panels. `insets` holds them in pixels, and `helix-stage-insets` is sent when
 * they change, for a map or a graph to pad its camera and fit its places in
 * the space left.
 *
 * **A control in a corner of the canvas clears only its own corner and its
 * own side.** The canvas also gets `--stage-inset-top-end-block` and
 * `--stage-inset-top-end-inline`, and the same pair for each corner: how far
 * down a control in that corner moves to clear the panels in the same corner,
 * and how far in to clear the panels along the same side. A status line
 * centered at the bottom leaves a map's credit in its corner.
 *
 * **On a phone, the lower panels fold into a sheet.** With `presentation`
 * set to `auto`, a stage narrower than 640 pixels draws its bottom row and
 * its `start` and `end` panels in a sheet across the bottom, a Drawer that
 * rests a third open and that you drag up to read the rest. The bottom row
 * comes first, so a status line or a key shows while the sheet rests.
 * `sheet` draws the sheet at every width. The top row stays where it is, and
 * the space the resting sheet covers counts toward the bottom edge.
 *
 * **Keyboard.** Tab moves through the panels in reading order: the top row,
 * the start panels, the canvas, the end panels, and the bottom row.
 *
 * | Key | What it does |
 * |---|---|
 * | F6 | Moves focus to the next panel, or to the canvas, from the last round to the first. |
 * | Shift+F6 | Moves focus to the panel before, from the first round to the last. |
 *
 * F6 moves to the first control in a panel, or to the panel itself where it
 * holds none. Name each panel with a Stage Panel's `label`, so a screen
 * reader lists it among the page's regions.
 *
 * @since 0.254.0
 * @status experimental
 * @category layout
 * @aliases Overlay layout, Map layout, Floating panels, Dock, HUD
 * @use Toolbars, legends, and panels over a full-bleed map, graph, or board.
 * @instead splitter - Panels beside the content, each taking its own share of the width.
 * @instead drawer - One panel that slides in over the page and leaves again.
 * @anatomy canvas
 * @anatomy region
 * @anatomy sheet?
 * @practice Put each group of controls in a Stage Panel with a `label`. - A named panel is a region a screen reader can list and jump to.
 * @practice Pad a map's camera by the figures in `insets`, and again when they change. - The map then frames its places in the space the panels leave.
 * @practice Set `presentation="auto"` where the stage fills a phone. - The lower panels move into a sheet and the canvas keeps the width.
 * @documentation https://fusion.dev/design/components/stage
 *
 * @slot - The canvas, such as a Map with `fill`, a Graph, or a Canvas.
 * @slot bottom - Panels centered on the bottom edge.
 * @slot bottom-end - Panels in the bottom corner at the inline end.
 * @slot bottom-start - Panels in the bottom corner at the inline start.
 * @slot end - Panels along the inline end edge, between the corners.
 * @slot start - Panels along the inline start edge, between the corners.
 * @slot top - Panels centered on the top edge.
 * @slot top-end - Panels in the top corner at the inline end.
 * @slot top-start - Panels in the top corner at the inline start.
 *
 * @event {HelixStageInsetsEvent} helix-stage-insets - Fired when the space the panels take at an edge changes by a pixel or more, with the four edges in pixels.
 *
 * @csspart bottom - The `bottom` region.
 * @csspart bottom-end - The `bottom-end` region.
 * @csspart bottom-start - The `bottom-start` region.
 * @csspart canvas - The box behind the panels that holds the canvas, which the inset properties are written on.
 * @csspart container - The stage's box, which lays the regions out.
 * @csspart end - The `end` region.
 * @csspart region - Each of the eight regions, a column of panels.
 * @csspart row - The top row and the bottom row, each holding its two corners and its center.
 * @csspart sheet - The Drawer the lower panels move into under `presentation`.
 * @csspart sheet-content - Forwarded from the Drawer: the box the panels are listed in.
 * @csspart sheet-dismiss - Forwarded from the Drawer. Not drawn, since the sheet stays open.
 * @csspart sheet-dismiss-mark - Forwarded from the Drawer. Not drawn, since the sheet stays open.
 * @csspart sheet-footer - Forwarded from the Drawer. Empty, since the panels are in its content.
 * @csspart sheet-header - Forwarded from the Drawer. Empty, since the sheet is named by `sheet-label`.
 * @csspart sheet-panel - Forwarded from the Drawer: the sheet's own box, which slides.
 * @csspart start - The `start` region.
 * @csspart top - The `top` region.
 * @csspart top-end - The `top-end` region.
 * @csspart top-start - The `top-start` region.
 *
 * @cssproperty --stage-inset-bottom - The space the panels take at the bottom edge, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-bottom-end-block - How far a control in the canvas's bottom end corner moves up to clear the panels in that corner, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-bottom-end-inline - How far a control in the canvas's bottom end corner moves in to clear the panels along the end side, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-bottom-start-block - How far a control in the canvas's bottom start corner moves up to clear the panels in that corner, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-bottom-start-inline - How far a control in the canvas's bottom start corner moves in to clear the panels along the start side, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-end - The space the panels take at the inline end, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-start - The space the panels take at the inline start, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top - The space the panels take at the top edge, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top-end-block - How far a control in the canvas's top end corner moves down to clear the panels in that corner, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top-end-inline - How far a control in the canvas's top end corner moves in to clear the panels along the end side, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top-start-block - How far a control in the canvas's top start corner moves down to clear the panels in that corner, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top-start-inline - How far a control in the canvas's top start corner moves in to clear the panels along the start side, in pixels, written on `canvas`.
 *
 * @cssstate sheet - While the side panels are in the sheet.
 */
@customElement('helix-headless-stage')
export class HelixHeadlessStage extends HelixElement {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-stage': { sheetLabel: 'Bereiche' } })`.
   */
  static words = 'helix-stage'

  /**
   * Where the `start` and `end` panels are drawn. Unset, they are docked at
   * their edges. `sheet` draws them in a sheet across the bottom, and `auto`
   * does that while the stage is narrower than 640 pixels.
   */
  @property({ reflect: true })
  presentation?: 'auto' | 'docked' | 'sheet'

  /** The name of the sheet the side panels move into, read by screen readers. */
  @words
  @property({ attribute: 'sheet-label' })
  sheetLabel = 'Panels'

  /** Whether the side panels are drawn in the sheet now. */
  @state()
  protected sheeted = false

  /** The space each corner's control moves by, as last written. */
  @state()
  private corners: StageCornerInsets = NO_CORNERS

  /** The figures last written and sent. */
  @state()
  private written: StageInsets = NO_INSETS

  /**
   * The space the panels take at each edge, in pixels, as last measured.
   * Zero at every edge before the stage has drawn, and on the server.
   */
  get insets(): StageInsets {
    return this.written
  }

  private observer: ResizeObserver | undefined

  private frame = 0

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.hasUpdated) {
      this.observe()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.observer?.disconnect()
    this.observer = undefined
    cancelAnimationFrame(this.frame)
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.observe()
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    if (changed.has('presentation')) {
      this.sheeted = this.sheetAt(this.hasUpdated ? this.getBoundingClientRect().width : Infinity)
    }
    this.toggleState('sheet', this.sheeted)
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('sheeted')) {
      this.observe()
    }
  }

  /** Whether a stage this wide draws its sides in the sheet. */
  private sheetAt(width: number): boolean {
    return this.presentation === 'sheet' || (this.presentation === 'auto' && width < SHEET_BELOW)
  }

  /** The panels each region holds now, in the order they are written. */
  private panelsOf(region: StageRegion): HTMLElement[] {
    const slot = this.renderRoot.querySelector?.<HTMLSlotElement>(`slot[name="${region}"]`)
    return (slot?.assignedElements({ flatten: true }) ?? []) as HTMLElement[]
  }

  /** Watches the stage and every panel, so a change in either is measured again. */
  private observe(): void {
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    this.observer?.disconnect()
    this.observer ??= new ResizeObserver(() => this.schedule())
    this.observer.observe(this)
    for (const region of REGIONS) {
      for (const panel of this.panelsOf(region)) {
        this.observer.observe(panel)
      }
    }
    const sheet = this.sheetPanel()
    if (sheet) {
      this.observer.observe(sheet)
    }
    this.schedule()
  }

  /**
   * The Drawer's own panel, whose height says how much of the stage the
   * resting sheet covers. Read for its size alone.
   */
  private sheetPanel(): HTMLElement | null {
    return (
      this.partNamed('sheet')?.shadowRoot?.querySelector<HTMLElement>('[part~="panel"]') ?? null
    )
  }

  /** Measures once in the next frame, however many changes arrive before it. */
  private schedule(): void {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => this.measure())
  }

  /** Reads where each region's panels are, and writes and sends the space they take. */
  private measure(): void {
    const stage = this.getBoundingClientRect()
    const sheeted = this.sheetAt(stage.width)
    if (sheeted !== this.sheeted) {
      this.sheeted = sheeted
      return
    }
    const boxes: Partial<Record<StageRegion, StageBox>> = {}
    for (const region of REGIONS) {
      if (this.sheeted && SHEETED.includes(region)) {
        continue
      }
      const box = boxAround(
        this.panelsOf(region)
          .map((panel) => panel.getBoundingClientRect())
          .filter((rect) => rect.width > 0 && rect.height > 0)
          .map((rect) => ({
            height: rect.height,
            width: rect.width,
            x: rect.left - stage.left,
            y: rect.top - stage.top,
          })),
      )
      if (box) {
        boxes[region] = box
      }
    }
    const next = insetsOf(stage, boxes, isRtl(this))
    const corners = cornersOf(stage, boxes, isRtl(this))
    const sheet = this.sheeted ? this.sheetPanel()?.offsetHeight : undefined
    if (sheet) {
      const covered = Math.ceil(sheet * SHEET_REST)
      next.bottom = Math.max(next.bottom, covered)
      for (const corner of ['bottom-start', 'bottom-end'] as const) {
        corners[corner] = { ...corners[corner], block: Math.max(corners[corner].block, covered) }
      }
    }
    if (!sameCorners(corners, this.corners)) {
      this.corners = corners
    }
    if (!sameInsets(next, this.written)) {
      this.written = next
      void this.updateComplete.then(() => this.dispatchEvent(new HelixStageInsetsEvent(next)))
    }
  }

  /** The panels, and the canvas, that F6 moves between, in reading order. */
  private stops(): HTMLElement[] {
    /* A panel that draws no box, hidden or empty, is passed over. Asked of
       the panels and not of the canvas, whose host is often `display:
       contents`, as Map's and Graph's are, and has no box of its own. */
    const panels = (regions: readonly StageRegion[]) =>
      regions
        .flatMap((region) => this.panelsOf(region))
        .filter((one) => one.getClientRects().length > 0)
    const canvas = (
      this.renderRoot.querySelector?.<HTMLSlotElement>('slot:not([name])')?.assignedElements({
        flatten: true,
      }) ?? []
    ).slice(0, 1) as HTMLElement[]
    return [
      ...panels(['top-start', 'top', 'top-end', 'start']),
      ...canvas,
      ...panels(['end', 'bottom-start', 'bottom', 'bottom-end']),
    ]
  }

  /** Moves focus into the next panel, or the one before. */
  private cycle(by: 1 | -1): boolean {
    const stops = this.stops()
    if (stops.length === 0) {
      return false
    }
    const active = deepActiveElement()
    const at = stops.findIndex((one) => deepContains(one, active))
    const next = stops[(at + by + stops.length) % stops.length] as HTMLElement
    const into = firstFocusable(next)
    const target = into ?? next
    if (!into && !target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1')
    }
    target.focus()
    return true
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'F6' || event.altKey || event.ctrlKey || event.metaKey) {
      return
    }
    if (this.cycle(event.shiftKey ? -1 : 1)) {
      event.preventDefault()
    }
  }

  /** A region's slot, or nothing while its panels are in the sheet. */
  protected regionSlot(region: StageRegion): TemplateResult | typeof nothing {
    return this.sheeted && SHEETED.includes(region)
      ? nothing
      : html`<slot name=${region} @slotchange=${() => this.observe()}></slot>`
  }

  /** The sheet the lower panels fold into on a narrow stage. */
  protected renderSheet(): TemplateResult | typeof nothing {
    if (!this.sheeted) {
      return nothing
    }
    const drawer = this.tag('drawer')
    return html`<${drawer}
      part="sheet"
      exportparts="content: sheet-content, dismiss: sheet-dismiss, dismiss-mark: sheet-dismiss-mark, footer: sheet-footer, header: sheet-header, panel: sheet-panel"
      default-open
      label=${this.sheetLabel}
      modal="false"
      persistent
      placement="bottom"
      snap-points="${SHEET_REST} 1"
    >
      ${SHEETED.map(
        (region) => html`<slot name=${region} @slotchange=${() => this.observe()}></slot>`,
      )}
    </${drawer}>`
  }

  /**
   * The corner figures, written on the canvas beside the edge ones. Each name
   * is spelled out, so a search for one finds where it is written.
   */
  private cornerStyle(): string {
    const at = this.corners
    return [
      `--stage-inset-top-start-block: ${at['top-start'].block}px`,
      `--stage-inset-top-start-inline: ${at['top-start'].inline}px`,
      `--stage-inset-top-end-block: ${at['top-end'].block}px`,
      `--stage-inset-top-end-inline: ${at['top-end'].inline}px`,
      `--stage-inset-bottom-start-block: ${at['bottom-start'].block}px`,
      `--stage-inset-bottom-start-inline: ${at['bottom-start'].inline}px`,
      `--stage-inset-bottom-end-block: ${at['bottom-end'].block}px`,
      `--stage-inset-bottom-end-inline: ${at['bottom-end'].inline}px`,
    ].join('; ')
  }

  protected override render(): TemplateResult {
    const { bottom, end, start, top } = this.written
    return html`<div part="container" @keydown=${this.onKey}>
      <div part="row" data-row="top">
        <div part="region top-start" data-region="top-start">${this.regionSlot('top-start')}</div>
        <div part="region top" data-region="top">${this.regionSlot('top')}</div>
        <div part="region top-end" data-region="top-end">${this.regionSlot('top-end')}</div>
      </div>
      <div part="region start" data-region="start">${this.regionSlot('start')}</div>
      <div
        part="canvas"
        style="--stage-inset-top: ${top}px; --stage-inset-bottom: ${bottom}px; --stage-inset-start: ${start}px; --stage-inset-end: ${end}px; ${this.cornerStyle()}"
      >
        <slot></slot>
      </div>
      <div part="region end" data-region="end">${this.regionSlot('end')}</div>
      <div part="row" data-row="bottom">
        <div part="region bottom-start" data-region="bottom-start">
          ${this.regionSlot('bottom-start')}
        </div>
        <div part="region bottom" data-region="bottom">${this.regionSlot('bottom')}</div>
        <div part="region bottom-end" data-region="bottom-end">
          ${this.regionSlot('bottom-end')}
        </div>
      </div>
      ${this.renderSheet()}
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-stage': HelixHeadlessStage
  }
}
