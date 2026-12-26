import {
  controlsIn,
  deepActiveElement,
  deepContains,
  firstControl,
  type GridPlace,
  gridMove,
  inlineStep,
  isHeldPress,
  pageRows,
  scrollingAncestor,
  scrollRoom,
  selectsAll,
  Typeahead,
  typesCharacter,
  whenHydrated,
} from '@fusion.dev/helix-core'
import type { ReactiveController, ReactiveControllerHost } from 'lit'
import type { HelixHeadlessTableCell } from './cell/table-cell.js'
import type { HelixHeadlessTableColumn } from './column/table-column.js'
import type { HelixHeadlessTableRow } from './row/table-row.js'

/**
 * A column the table draws before the consumer's cells: the grips of a
 * `reorderable` table, and the checkboxes of a `selectable` one.
 */
export type LeadColumn = 'expand' | 'grip' | 'select'

/** The part each leading column's heading has in the table, and its cells in a row. */
const HEADS: Record<LeadColumn, string> = {
  expand: 'expand-head',
  grip: 'grip-head',
  select: 'select-all',
}

/** A place in the grid with the element that holds focus there. */
export interface GridCell extends GridPlace {
  cell: HTMLElement
}

export interface TableGridOptions {
  /** The headings that are drawn, in order. */
  columns: () => HelixHeadlessTableColumn[]
  /** The columns the table draws before the consumer's cells, in order. */
  lead: () => readonly LeadColumn[]
  /** The element in the table's own shadow root holding a part of that name. */
  part: (name: string) => HTMLElement | null
  /**
   * What Enter or Space on a cell does, or `undefined` where it does nothing. An
   * Enter that does nothing moves into the cell's controls, as F2 does.
   */
  press: (place: GridCell, event: KeyboardEvent) => (() => void) | undefined
  /** The rows in the order they are drawn. */
  rows: () => Element[]
  /**
   * The words each row is found by when a reader types, in the order the rows
   * are drawn.
   */
  rowWords: () => string[]
  /**
   * Selects every row from the row last chosen, or from row `from` where none
   * was, to row `to`, and says whether the table selects at all.
   */
  selectRange: (to: number, from: number) => boolean
  /** Selects every row for Control or Command with A, and says whether it did. */
  selectAll: () => boolean
  /**
   * Focus moved to another row by a key with no Shift, row `to`, and
   * `control` says whether Control or Command was held. A table whose moves
   * carry the selection selects the row there.
   */
  arrive?: (to: number, control: boolean) => void
  /**
   * Right or Left on the disclosure cell of drawn row `row`, `forward` for
   * the key that moves on along the line. Says that it opened or shut the
   * row, names the drawn row to move to, or says it did neither, which moves
   * along the row as the key does on any cell.
   */
  disclose?: (row: number, forward: boolean) => boolean | number
  /** Whether the table is a grid now. */
  on: () => boolean
  /**
   * The rows drawn now, in a table that draws only some of them, which are
   * the only rows whose cells are marked. Every row where it is left out.
   */
  drawn?: () => ReadonlySet<Element> | undefined
  /**
   * Brings drawn row `row` into view before a key focuses it, in a table that
   * draws only the rows in view, so the row is drawn by then.
   */
  reveal?: (row: number) => void
}

type Row = Element & Partial<HelixHeadlessTableRow>

/** Whether a row's child is drawn: `hidden="until-found"` is, as a column's is. */
const shown = (element: Element): boolean => {
  const hidden = element.getAttribute('hidden')
  return hidden === null || hidden === 'until-found'
}

/**
 * The keyboard of a `grid` table: one tab stop among its cells, the arrow
 * keys, Home, End and the Page keys between them, Enter or F2 into a cell's
 * controls, typeahead over the rows, and Shift ranges of rows.
 *
 * **Tab leaves the grid.** The controls in a cell are the consumer's, so their
 * tab order is left as written: Tab on a cell, or past the last control of a
 * cell, focuses an empty box at the grid's end (Shift: its start) and lets the
 * key go on from there, as React Aria's collections do. A control in a cell
 * that focus reaches from outside by the keyboard hands it to the stop, so the
 * grid is one stop from either side. A press, or a script focusing a cell, is
 * left where it lands, and the stop follows it.
 */
export class TableGridController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement

  private readonly options: TableGridOptions

  /** The row holding the stop, `head` for the headings, or nothing for the first row. */
  private stopRow: Element | 'head' | undefined = undefined

  /** The column holding the stop. */
  private stopColumn = 0

  /** Where the stop's row was drawn when last marked, for the row that takes over when it goes. */
  private stopIndex = 0

  /** The row focus is in, while it is in the grid's rows. */
  private focusRow: Element | undefined = undefined

  /** Whether the next update focuses the stop, after a key moved it. */
  private focusWanted = false

  /** Whether focus is arriving from a press, which keeps its place. */
  private pointing = false

  /** The cells given a `tabindex`, so a table that stops being a grid takes it back. */
  private readonly given = new Set<HTMLElement>()

  /** The letters a reader has typed at the rows. */
  private readonly typeahead = new Typeahead()

  constructor(host: ReactiveControllerHost & HTMLElement, options: TableGridOptions) {
    this.host = host
    this.options = options
    host.addController(this)
  }

  hostConnected(): void {
    this.host.addEventListener('keydown', this.handleKeydown)
    this.host.addEventListener('focusin', this.handleFocusIn)
    this.host.addEventListener('focusout', this.handleFocusOut)
    this.host.addEventListener('pointerdown', this.handlePointerDown)
  }

  hostDisconnected(): void {
    this.host.removeEventListener('keydown', this.handleKeydown)
    this.host.removeEventListener('focusin', this.handleFocusIn)
    this.host.removeEventListener('focusout', this.handleFocusOut)
    this.host.removeEventListener('pointerdown', this.handlePointerDown)
  }

  /**
   * A row taken away while it held the stop hands it to the row drawn in its
   * place, or to the row before where it was the last, at the same column.
   * Where focus was in that row and went with it, focus follows the stop, as
   * React Aria's collections move it to a neighbor; focus that had already
   * left the grid is left where it is. Before the render, so the cells the
   * table draws itself are drawn with the stop where it now is.
   */
  hostUpdate(): void {
    const gone = this.stopRow
    const rows = this.options.rows()
    if (!(gone instanceof Element) || rows.includes(gone)) {
      return
    }
    this.stopRow = rows[Math.min(this.stopIndex, rows.length - 1)]
    const active = deepActiveElement()
    if (this.focusRow === gone && (!active || active === document.body)) {
      this.focusWanted = true
    }
    this.focusRow = undefined
  }

  /** How many columns lead the consumer's cells: the grips and the checkboxes, where there are any. */
  private get offset(): number {
    return this.options.lead().length
  }

  /** The first row: the headings where there are any, and the first row of cells otherwise. */
  private get top(): number {
    return this.options.columns().length > 0 || this.offset > 0 ? -1 : 0
  }

  /** A row's cells that are drawn, in order. */
  private cellsOf(row: Element | undefined): HTMLElement[] {
    return [...(row?.children ?? [])].filter(shown) as HTMLElement[]
  }

  /** How many columns a row has. */
  private widthOf(row: number): number {
    const own =
      row === -1 ? this.options.columns().length : this.cellsOf(this.options.rows()[row]).length
    return this.offset + own
  }

  /** The element that takes focus at a place, or nothing where there is none. */
  cellAt({ column, row }: GridPlace): HTMLElement | null {
    const lead = this.options.lead()[column]
    if (row === -1) {
      return lead
        ? this.options.part(HEADS[lead])
        : (this.options.columns()[column - this.offset]?.cellBox ?? null)
    }
    const line = this.options.rows()[row]
    if (lead) {
      return line?.shadowRoot?.querySelector<HTMLElement>(`[part~="${lead}"]`) ?? null
    }
    return this.cellsOf(line)[column - this.offset] ?? null
  }

  /** The place holding the stop now, held to the grid as it is. */
  current(): GridPlace {
    const found =
      this.stopRow === undefined || this.stopRow === 'head'
        ? -1
        : this.options.rows().indexOf(this.stopRow)
    /* A row taken away hands the stop to the first row, as a heading row
       taken away does. */
    const row = this.stopRow === 'head' || found < 0 ? this.top : found
    const width = this.widthOf(row)
    return { column: Math.max(0, Math.min(this.stopColumn, width - 1)), row }
  }

  /** Whether the stop is at a place, for a cell the table draws itself. */
  isStop(place: GridPlace): boolean {
    const at = this.current()
    return this.options.on() && at.row === place.row && at.column === place.column
  }

  /** The place an event came from or through, with the element that holds focus there. */
  private placeOf(event: Event): GridCell | undefined {
    const columns = this.options.columns()
    const rows = this.options.rows()
    for (const node of event.composedPath()) {
      if (node === this.host) {
        return undefined
      }
      if (!(node instanceof HTMLElement)) {
        continue
      }
      const heading = columns.indexOf(node as HelixHeadlessTableColumn)
      if (heading >= 0) {
        const cell = (node as HelixHeadlessTableColumn).cellBox
        return cell ? { cell, column: heading + this.offset, row: -1 } : undefined
      }
      const part = node.getAttribute('part') ?? ''
      const root = node.getRootNode() as ShadowRoot
      for (const [column, lead] of this.options.lead().entries()) {
        if (part === HEADS[lead] && root === this.host.shadowRoot) {
          return { cell: node, column, row: -1 }
        }
        if (part.split(' ').includes(lead) && rows.includes(root.host)) {
          return { cell: node, column, row: rows.indexOf(root.host) }
        }
      }
      const parent = node.parentElement
      if (parent && rows.includes(parent) && shown(node)) {
        const column = this.cellsOf(parent).indexOf(node)
        return { cell: node, column: column + this.offset, row: rows.indexOf(parent) }
      }
    }
    return undefined
  }

  /** Moves the stop to a place, and focus with it on the next update. */
  private moveTo(place: GridPlace, focus = true): void {
    this.stopRow = place.row === -1 ? 'head' : this.options.rows()[place.row]
    this.stopColumn = place.column
    this.focusWanted = focus
    if (focus && place.row >= 0) {
      this.options.reveal?.(place.row)
    }
    this.host.requestUpdate()
  }

  /**
   * Writes the stops: a `tabindex` on every cell, `0` on the one holding the
   * stop, and the grid's state on the rows and headings. Takes it all back
   * once the table stops being a grid. Called by the table after each update.
   */
  mark(): void {
    const on = this.options.on()
    const at = this.current()
    const lead = this.options.lead()
    this.stopIndex = Math.max(0, at.row)
    const columns = this.options.columns()
    for (const [index, column] of columns.entries()) {
      column.gridCell = on
      column.tabStop = on && at.row === -1 && at.column === index + this.offset
    }
    const drawn = this.options.drawn?.()
    for (const [index, line] of this.options.rows().entries()) {
      /* A row out of view is marked once it is drawn again. */
      if (drawn && !drawn.has(line)) {
        continue
      }
      const row = line as Row
      if (row.isTableRow) {
        const here = on && at.row === index
        whenHydrated(row, () => {
          row.gridCell = on
          row.gripStop = here && lead[at.column] === 'grip'
          row.selectStop = here && lead[at.column] === 'select'
          row.expandStop = here && lead[at.column] === 'expand'
        })
      }
      for (const [place, cell] of this.cellsOf(line).entries()) {
        if ('isTableCell' in cell) {
          ;(cell as HelixHeadlessTableCell).gridCell = on
        }
        if (!on) {
          continue
        }
        const stop = at.row === index && at.column === place + this.offset ? 0 : -1
        if (cell.tabIndex !== stop || !cell.hasAttribute('tabindex')) {
          cell.tabIndex = stop
        }
        this.given.add(cell)
      }
    }
    for (const cell of this.given) {
      if (!on || !cell.isConnected) {
        if (!on) {
          cell.removeAttribute('tabindex')
        }
        this.given.delete(cell)
      }
    }
  }

  /** Focuses the stop where a key asked for it. Called by the table after `mark`. */
  place(): void {
    if (!this.focusWanted || !this.options.on()) {
      return
    }
    this.focusWanted = false
    this.cellAt(this.current())?.focus()
  }

  /** The controls in a cell, in order: what Enter and F2 move into, and Tab moves between. */
  private controlsIn(place: GridCell): HTMLElement[] {
    if (place.row === -1) {
      return place.column < this.offset
        ? []
        : (this.options.columns()[place.column - this.offset]?.controls ?? [])
    }
    return place.column < this.offset ? [] : controlsIn(place.cell.children, { held: true })
  }

  /** The control Enter and F2 move into, asked as a component asks to be focused. */
  private firstIn(place: GridCell): HTMLElement | undefined {
    return place.row === -1 || place.column < this.offset
      ? this.controlsIn(place)[0]
      : firstControl(place.cell.children, { held: true })
  }

  /**
   * Hands focus to the empty box at the grid's end, or its start, so the Tab
   * under way goes on from there and out of the grid.
   */
  private leave(back: boolean): void {
    const edge = this.options.part(back ? 'grid-start' : 'grid-end')
    if (!edge) {
      return
    }
    /* **A stop for the moment, and only then.** Chromium moves on from an
       element with a `tabindex` of `-1` to the next stop in its scope from the
       start, which was the grid's own stop again; at `0` it moves on from
       where the box is. Back at `-1` once focus goes, so Tab into the table
       never lands on it. */
    edge.tabIndex = 0
    edge.addEventListener(
      'focusout',
      () => {
        edge.tabIndex = -1
      },
      { once: true },
    )
    edge.focus({ preventScroll: true })
  }

  /** How many rows a Page key moves from a cell. */
  private pageFrom(cell: HTMLElement): number {
    const room = scrollRoom(scrollingAncestor(cell, { axis: 'y', overflowing: true }))
    return pageRows(room, cell.getBoundingClientRect().height)
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (!this.options.on() || event.defaultPrevented || event.altKey) {
      return
    }
    const place = this.placeOf(event)
    if (!place) {
      return
    }
    if (event.composedPath()[0] !== place.cell) {
      this.handleControlKey(event, place)
      return
    }
    if (event.key === 'Tab') {
      this.leave(event.shiftKey)
      return
    }
    if (selectsAll(event) && !event.shiftKey) {
      if (this.options.selectAll()) {
        event.preventDefault()
      }
      return
    }
    /* A letter finds the next row whose words start with it. A Space is part
       of a search under way, and otherwise selects. */
    if (typesCharacter(event) && (event.key !== ' ' || this.typeahead.typing())) {
      const found = this.typeahead.match(event.key, this.options.rowWords(), place.row)
      if (found >= 0) {
        event.preventDefault()
        if (found !== place.row) {
          this.moveTo({
            column: Math.max(0, Math.min(place.column, this.widthOf(found) - 1)),
            row: found,
          })
        }
      }
      return
    }
    if (event.key === ' ' && event.shiftKey && place.row >= 0) {
      if (this.options.selectRange(place.row, place.row)) {
        event.preventDefault()
      }
      return
    }
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'F2') {
      const act = event.key === 'F2' ? undefined : this.options.press(place, event)
      const first = act || event.key === ' ' ? undefined : this.firstIn(place)
      if (act || first) {
        event.preventDefault()
      }
      if (!isHeldPress(event)) {
        act?.()
        first?.focus()
      }
      return
    }
    const step = inlineStep(this.host, event.key)
    if (
      step !== 0 &&
      place.row >= 0 &&
      !(event.shiftKey || event.ctrlKey || event.metaKey) &&
      this.options.lead()[place.column] === 'expand'
    ) {
      const done = this.options.disclose?.(place.row, step > 0) ?? false
      if (done !== false) {
        event.preventDefault()
        if (typeof done === 'number') {
          this.moveTo({ column: place.column, row: done })
        }
        return
      }
    }
    const to = gridMove(
      event.key,
      place,
      { last: this.options.rows().length - 1, top: this.top, width: this.widthOf(place.row) },
      {
        control: event.ctrlKey || event.metaKey,
        page: event.key.startsWith('Page') ? this.pageFrom(place.cell) : 1,
        step,
      },
    )
    if (!to) {
      return
    }
    event.preventDefault()
    to.column = Math.max(0, Math.min(to.column, this.widthOf(to.row) - 1))
    /* Shift with Up or Down takes the rows it crosses into the selection. */
    if (
      event.shiftKey &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
      place.row >= 0 &&
      to.row >= 0
    ) {
      this.options.selectRange(to.row, place.row)
    } else if (!event.shiftKey && to.row >= 0 && to.row !== place.row) {
      this.options.arrive?.(to.row, event.ctrlKey || event.metaKey)
    }
    if (to.row !== place.row || to.column !== place.column) {
      this.moveTo(to)
    }
  }

  /** The keys the grid takes while focus is on a control inside a cell. */
  private handleControlKey(event: KeyboardEvent, place: GridCell): void {
    if (event.key === 'Escape' || event.key === 'F2') {
      event.preventDefault()
      place.cell.focus()
      return
    }
    if (event.key !== 'Tab') {
      return
    }
    const origin = event.composedPath()[0] as Node
    const controls = this.controlsIn(place)
    const at = controls.findIndex((one) => deepContains(one, origin))
    const next = at >= 0 ? controls[at + (event.shiftKey ? -1 : 1)] : undefined
    if (next) {
      event.preventDefault()
      next.focus()
      return
    }
    this.leave(event.shiftKey)
  }

  /**
   * Focus arriving on a cell, or inside one. From outside the grid by the
   * keyboard, anywhere but the stop is handed to the stop; otherwise the stop
   * moves to where focus went.
   */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    if (!this.options.on()) {
      return
    }
    const place = this.placeOf(event)
    if (!place) {
      return
    }
    /* Tab from outside lands on the first control in the grid's order, which
       may be a link in a row above the stop: a cell is reached by Tab only
       where it is the stop, so a control is what arrives anywhere else. A
       cell focused from outside, by a script, keeps its focus. */
    const from = event.relatedTarget
    const entering = !(from instanceof Node && deepContains(this.host, from))
    if (entering && !this.pointing && event.composedPath()[0] !== place.cell) {
      const stop = this.cellAt(this.current())
      if (stop) {
        stop.focus()
        return
      }
    }
    this.focusRow = place.row === -1 ? undefined : this.options.rows()[place.row]
    const at = this.current()
    if (at.row !== place.row || at.column !== place.column) {
      this.moveTo(place, false)
    }
  }

  /** Focus leaving for somewhere outside the grid's host is no longer in a row. */
  private readonly handleFocusOut = (event: FocusEvent): void => {
    const to = event.relatedTarget
    if (to instanceof Node && !deepContains(this.host, to)) {
      this.focusRow = undefined
    }
  }

  /** A press is under way, so the focus it brings stays where it lands. */
  private readonly handlePointerDown = (): void => {
    this.pointing = true
    setTimeout(() => {
      this.pointing = false
    })
  }
}
