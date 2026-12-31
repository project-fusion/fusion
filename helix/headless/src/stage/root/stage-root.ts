import {
  customElement,
  deepActiveElement,
  deepContains,
  firstTabStop,
  HelixElement,
  isRtl,
  words,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import '../../drawer/index.js'
import { HelixStageInsetsEvent, HelixStageSafeAreaEvent } from '../events/index.js'
import {
  boxAround,
  cornersOf,
  insetsOf,
  NO_CORNERS,
  NO_INSETS,
  REGIONS,
  type StageBox,
  type StageCorner,
  type StageCornerControls,
  type StageCornerInsets,
  type StageInsets,
  type StageRegion,
  type StageSafeArea,
  safeAreaOf,
  sameCorners,
  sameInsets,
  sameSafeArea,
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
 * delegates focus, then what is inside it in Tab's order, so a Map or a Graph
 * gives the region it draws for a reader to pan with the keys.
 */
const firstFocusable = (element: HTMLElement): HTMLElement | undefined => {
  if (element.shadowRoot?.delegatesFocus === true) {
    return element
  }
  return firstTabStop((element.shadowRoot ?? element).children)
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
 * **A control in a corner of the canvas moves only as far as it must.** The
 * canvas reports how big its corner controls are with `cornerBoxes()`, as
 * Map, Graph, and Canvas do, and the stage moves each corner's controls just
 * far enough to overlap no panel, by the shorter way: down or up along the
 * edge, or in from the side. A wide panel across a row, a status line
 * centered at the bottom, and the resting sheet each move the controls they
 * would cover, and nothing else does. The canvas gets the moves as
 * `--stage-inset-top-end-block` and `--stage-inset-top-end-inline` and the
 * same pair for each corner, and `cornerInsets` and the event hold them too.
 *
 * **A canvas gets a safe area of its own.** The stage sets `safeArea` on each
 * element in its default slot, the space at each edge measured against that
 * element's box and held to half of each axis, and sends it
 * `helix-stage-safe-area`. A map connected with `connectMap` pads its camera
 * by it, so it frames and centers places in the space the panels leave.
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
 * holds none, and passes over a Canvas Minimap, which is a picture for a
 * pointer. Name each panel with a Stage Panel's `label`, so a screen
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
 * @practice Connect a map in a stage with connectMap, and leave its camera padding to it. - The connector pads the camera by the map's safe area, and padding added on top would count the panels twice.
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
 * @event {HelixStageInsetsEvent} helix-stage-insets - Fired when the space the panels take at an edge, or how far a corner's controls move, changes by a pixel or more, with the four edges and the four corners in pixels.
 * @event {HelixStageSafeAreaEvent} helix-stage-safe-area - Sent to each element in the default slot, and not bubbling, when its safe area changes, with its four physical edges in pixels.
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
 * @cssproperty --stage-inset-bottom-end-block - How far the canvas's controls in its bottom end corner move up from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving in is shorter.
 * @cssproperty --stage-inset-bottom-end-inline - How far the canvas's controls in its bottom end corner move in from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving along the edge is shorter.
 * @cssproperty --stage-inset-bottom-start-block - How far the canvas's controls in its bottom start corner move up from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving in is shorter.
 * @cssproperty --stage-inset-bottom-start-inline - How far the canvas's controls in its bottom start corner move in from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving along the edge is shorter.
 * @cssproperty --stage-inset-end - The space the panels take at the inline end, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-start - The space the panels take at the inline start, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top - The space the panels take at the top edge, in pixels, written on `canvas`.
 * @cssproperty --stage-inset-top-end-block - How far the canvas's controls in its top end corner move down from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving in is shorter.
 * @cssproperty --stage-inset-top-end-inline - How far the canvas's controls in its top end corner move in from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving along the edge is shorter.
 * @cssproperty --stage-inset-top-start-block - How far the canvas's controls in its top start corner move down from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving in is shorter.
 * @cssproperty --stage-inset-top-start-inline - How far the canvas's controls in its top start corner move in from where they rest to clear the panels, in pixels, written on `canvas`. 0 where moving along the edge is shorter.
 * @cssproperty --stage-room-bottom-end - The same room for the bottom end corner, before the bottom center or the bottom start corner.
 * @cssproperty --stage-room-bottom-start - How far the canvas's controls in its bottom start corner can reach along the bottom edge before the panels in the bottom center or the bottom end corner, less the gap, in pixels, written on `canvas`. The whole width where there are none.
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
  /** How far each bottom corner reaches before the next bottom panel, less the gap. */
  private room = { end: 0, start: 0 }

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

  /**
   * How far the controls in each corner of the canvas move to clear the
   * panels, in pixels, from where they rest: `block` or `inline`, whichever is
   * shorter, as last measured.
   */
  get cornerInsets(): StageCornerInsets {
    return this.corners
  }

  private observer: ResizeObserver | undefined

  /** Watches the writing direction, which moves the start corners with no resize. */
  private direction: MutationObserver | undefined

  /** The safe area last handed to each canvas. */
  private readonly handed = new WeakMap<Element, StageSafeArea>()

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
    this.direction?.disconnect()
    this.direction = undefined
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
      /* **And again once the sheet has drawn its panel.** The Drawer renders
         its shadow root in an update of its own, after this one, so the panel
         was not there to watch: a sheet dragged open and let go covered 512
         pixels of a 390 by 800 stage, and the canvas still kept clear of the
         174 it covers at rest, because nothing watched the snap. */
      const sheet = this.partNamed('sheet') as
        | (HTMLElement & { updateComplete?: Promise<unknown> })
        | null
      if (this.sheeted && sheet?.updateComplete) {
        void sheet.updateComplete.then(() => {
          if (this.isConnected && this.sheeted) {
            this.observe()
          }
        })
      }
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
    if (!this.direction && typeof MutationObserver !== 'undefined') {
      this.direction = new MutationObserver(() => this.schedule())
      for (const root of [this.ownerDocument.documentElement, this]) {
        this.direction.observe(root, { attributeFilter: ['dir'], attributes: true })
      }
    }
    for (const canvas of this.canvases()) {
      this.observer.observe(canvas)
    }
    for (const region of REGIONS) {
      for (const panel of this.panelsOf(region)) {
        this.observer.observe(panel)
      }
    }
    const sheet = this.sheetPanel()
    if (sheet) {
      this.observer.observe(sheet)
      /* A snap moves the sheet without resizing it: the Drawer writes where
         it rests on the panel's style. */
      this.direction?.observe(sheet, { attributeFilter: ['style'], attributes: true })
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

  /**
   * How much of the stage the sheet covers where it rests: the panel's height
   * less the distance the Drawer rests it toward the edge, which it writes as
   * `--drawer-swipe-y`. Read where it rests, so a sheet gliding there is
   * measured at the end of its glide.
   */
  private sheetCovers(): number {
    const panel = this.sheetPanel()
    if (!panel) {
      return 0
    }
    const travel = Number.parseFloat(panel.style.getPropertyValue('--drawer-swipe-y')) || 0
    return Math.max(0, Math.ceil(panel.offsetHeight - travel))
  }

  /** Measures once in the next frame, however many changes arrive before it. */
  private schedule(): void {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => this.measure())
  }

  /** The elements in the default slot: the canvas, and anything laid over it the same way. */
  private canvases(): HTMLElement[] {
    const slot = this.renderRoot.querySelector?.<HTMLSlotElement>('slot:not([name])')
    return (slot?.assignedElements({ flatten: true }) ?? []) as HTMLElement[]
  }

  /**
   * The controls each corner of the canvas holds, as the canvas reports them
   * with `cornerBoxes()`: Map, Graph, and Canvas do. Two in one corner, such
   * as a map's buttons over its credit, are taken as one stack.
   */
  private cornerControls(): Partial<Record<StageCorner, StageCornerControls>> {
    const held: Partial<Record<StageCorner, StageCornerControls>> = {}
    for (const canvas of this.canvases()) {
      const boxes =
        (
          canvas as { cornerBoxes?: () => (StageCornerControls & { corner: StageCorner })[] }
        ).cornerBoxes?.() ?? []
      for (const { block, corner, height, inline, width } of boxes) {
        const there = held[corner]
        held[corner] = there
          ? {
              block: Math.min(there.block, block),
              height: there.height + height + 4,
              inline: Math.min(there.inline, inline),
              width: Math.max(there.width, width),
            }
          : { block, height, inline, width }
      }
    }
    return held
  }

  /** Reads where the panels are, and writes and sends the space they take. */
  private measure(): void {
    const stage = this.getBoundingClientRect()
    const sheeted = this.sheetAt(stage.width)
    if (sheeted !== this.sheeted) {
      this.sheeted = sheeted
      return
    }
    const within = (rect: DOMRect): StageBox => ({
      height: rect.height,
      width: rect.width,
      x: rect.left - stage.left,
      y: rect.top - stage.top,
    })
    const boxes: Partial<Record<StageRegion, StageBox>> = {}
    const panels: StageBox[] = []
    for (const region of REGIONS) {
      if (this.sheeted && SHEETED.includes(region)) {
        continue
      }
      const each = this.panelsOf(region)
        .map((panel) => panel.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0)
        .map(within)
      panels.push(...each)
      const box = boxAround(each)
      if (box) {
        boxes[region] = box
      }
    }
    const rtl = isRtl(this)
    const next = insetsOf(stage, boxes, rtl)
    const covered = this.sheeted ? this.sheetCovers() : 0
    if (covered > 0) {
      next.bottom = Math.max(next.bottom, covered)
      panels.push({ height: covered, width: stage.width, x: 0, y: stage.height - covered })
    }
    const container = this.partNamed('container')
    const gap = container ? Number.parseFloat(getComputedStyle(container).rowGap) || 0 : 0
    const corners = cornersOf(stage, panels, this.cornerControls(), rtl, gap)
    /* The room a bottom corner has, along the bottom edge, before the panels
       in the center or the other corner start, less the gap. The whole width
       where none are there. */
    const ahead = (from: 'left' | 'right'): number => {
      const others = (
        [rtl === (from === 'left') ? 'bottom-start' : 'bottom-end', 'bottom'] as StageRegion[]
      )
        .map((region) => boxes[region])
        .filter((box): box is StageBox => box !== undefined)
      if (others.length === 0) {
        return stage.width
      }
      const reach =
        from === 'left'
          ? Math.min(...others.map((box) => box.x))
          : stage.width - Math.max(...others.map((box) => box.x + box.width))
      return Math.max(0, Math.round(reach - gap))
    }
    const room = rtl
      ? { end: ahead('left'), start: ahead('right') }
      : { end: ahead('right'), start: ahead('left') }
    const roomMoved = room.start !== this.room.start || room.end !== this.room.end
    if (roomMoved) {
      this.room = room
    }
    const cornersMoved = !sameCorners(corners, this.corners)
    const edgesMoved = !sameInsets(next, this.written)
    if (cornersMoved) {
      this.corners = corners
    }
    if (edgesMoved) {
      this.written = next
    }
    this.handOut(next, stage)
    if (roomMoved && !cornersMoved && !edgesMoved) {
      this.requestUpdate()
    }
    if (cornersMoved || edgesMoved) {
      void this.updateComplete.then(() =>
        this.dispatchEvent(new HelixStageInsetsEvent({ ...next, corners })),
      )
    }
  }

  /**
   * Sets `safeArea` on each canvas, the edge figures measured against its own
   * box, and tells it so. A canvas with no box of its own, as a Map or Graph
   * host is, takes the stage's canvas box.
   */
  private handOut(insets: StageInsets, stage: DOMRect): void {
    const fallback = this.partNamed('canvas')?.getBoundingClientRect()
    for (const canvas of this.canvases()) {
      const rect =
        canvas.getClientRects().length > 0 ? canvas.getBoundingClientRect() : (fallback ?? null)
      if (!rect) {
        continue
      }
      const area = safeAreaOf(
        insets,
        { height: stage.height, width: stage.width, x: 0, y: 0 },
        {
          height: rect.height,
          width: rect.width,
          x: rect.left - stage.left,
          y: rect.top - stage.top,
        },
      )
      if (sameSafeArea(this.handed.get(canvas), area)) {
        continue
      }
      this.handed.set(canvas, area)
      ;(canvas as HTMLElement & { safeArea?: StageSafeArea }).safeArea = area
      canvas.dispatchEvent(new HelixStageSafeAreaEvent(area))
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
        /* Nor is one that is a picture for a pointer, as a Canvas's minimap
           is, which holds nothing to press and says nothing. */
        .filter((one) => (one as { pointerOnly?: boolean }).pointerOnly !== true)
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
      `--stage-room-bottom-start: ${this.room.start}px`,
      `--stage-room-bottom-end: ${this.room.end}px`,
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
