import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** How the headings stay at the top of what scrolls. */
export type HeadingHold = 'shifted' | 'sticky' | undefined

/** What the headings are kept by, read off the table each time. */
export interface HeadingsOptions {
  /** Whether the page asked for it, and the table does not scroll its own rows. */
  enabled: () => boolean
  /** How tall the headings are. */
  head: () => number
  /** Hears the hold change. */
  onHold: (hold: HeadingHold) => void
  /** How tall the summary row is, which the headings stop above. */
  summary: () => number
  /** The box the rows are in. */
  table: () => HTMLElement | null
}

/** Up one, into the slot a node is assigned to, and out of a shadow root. */
const above = (node: Element): Element | null => {
  const up = node.assignedSlot ?? node.parentElement
  const root = node.getRootNode()
  return up ?? (root instanceof ShadowRoot ? root.host : null)
}

/**
 * Keeps a table's headings at the top of the page while its rows pass.
 *
 * **Two ways, because a table that scrolls sideways is a scroll container on
 * both axes**, and a sticky child sticks to the nearest one, which here never
 * scrolls down. Where the columns fit, the box does not have to scroll, so the
 * browser holds the headings itself: `sticky`. Where they do not fit, or a box
 * between the table and what scrolls would hold them instead, the headings are
 * moved by as much as the table has passed the top: `shifted`, by
 * `--data-table-heading-shift` on the `table` part.
 */
export class HeadingsController implements ReactiveController {
  private hold: HeadingHold = undefined

  /** The box that scrolls the table, or null for the page. */
  private scroller: Element | null = null

  /** The room the page asked for above the headings, in pixels. */
  private inset = 0

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly options: HeadingsOptions,
  ) {
    this.host.addController(this)
  }

  hostConnected(): void {
    /* On the way down, since a scroll does not bubble. */
    window.addEventListener('scroll', this.place, { capture: true, passive: true })
    window.addEventListener('resize', this.measure)
  }

  hostDisconnected(): void {
    window.removeEventListener('scroll', this.place, { capture: true })
    window.removeEventListener('resize', this.measure)
  }

  hostUpdated(): void {
    this.measure()
  }

  /** Works out which way holds them, and places them. */
  readonly measure = (): void => {
    const table = this.options.enabled() ? this.options.table() : null
    /* A page that gives the box a height has it scroll its own rows. */
    if (!table || table.scrollHeight > table.clientHeight + 1) {
      this.take(undefined)
      table?.style.removeProperty('--data-table-heading-shift')
      return
    }
    let clear = table.scrollWidth <= table.clientWidth + 1
    let box = above(table)
    while (box && box !== document.body && box !== document.documentElement) {
      const { overflowY } = getComputedStyle(box)
      if (/auto|scroll|overlay/.test(overflowY) && box.scrollHeight > box.clientHeight + 1) {
        break
      }
      clear &&= /visible|clip/.test(overflowY)
      box = above(box)
    }
    this.scroller = box === document.body || box === document.documentElement ? null : box
    this.inset = Number.parseFloat(getComputedStyle(table).scrollMarginBlockStart) || 0
    this.take(clear ? 'sticky' : 'shifted')
    this.place()
  }

  /** Where the headings stop, from the top of the window, and how much below it they cover. */
  private get top(): number {
    const { scroller } = this
    return this.inset + (scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0)
  }

  private readonly place = (): void => {
    const table = this.hold && this.options.table()
    if (!table) {
      return
    }
    /* Measured where the headings are moved here, and not where CSS holds them. */
    const box = this.hold === 'shifted' ? table.getBoundingClientRect() : undefined
    const most = box ? box.height - this.options.head() - this.options.summary() : 0
    const by = box ? Math.max(0, Math.min(this.top - box.top, most)) : 0
    const shift = by > 0 ? `0 ${by}px` : ''
    if (table.style.getPropertyValue('--data-table-heading-shift') !== shift) {
      table.style.setProperty('--data-table-heading-shift', shift)
    }
  }

  private take(hold: HeadingHold): void {
    if (hold !== this.hold) {
      this.hold = hold
      this.options.onHold(hold)
    }
  }

  /** Scrolls a cell out from under the headings, once it has focus. */
  reveal(cell: HTMLElement): void {
    if (!this.hold) {
      return
    }
    const under = this.top + this.options.head() - cell.getBoundingClientRect().top
    if (under > 0) {
      ;(this.scroller ?? window).scrollBy({ behavior: 'instant', top: -under })
    }
  }

  /** How tall the room for rows is, or undefined while the headings are not held. */
  get room(): number | undefined {
    return this.hold
      ? (this.scroller?.clientHeight ?? window.innerHeight) - this.inset - this.options.head()
      : undefined
  }
}
