import type { ReactiveController, ReactiveControllerHost } from 'lit'
import { lockScroll, unlockScroll } from '../../utils/scroll-lock/scroll-lock.js'
import { DragDismissController } from '../drag-dismiss-controller/drag-dismiss-controller.js'

/**
 * How a floating surface opens: `popover` against its anchor, `sheet` from the
 * bottom of the window, and `auto` as a sheet where `SHEET_QUERY` matches as
 * it opens and as a popover elsewhere.
 */
export type SheetPresentation = 'auto' | 'popover' | 'sheet'

/**
 * The window `auto` opens a sheet in: narrower than 640 pixels, with a coarse
 * pointer. 640 is Megamenu's `band-below`, the width below which a panel hung
 * off one control has no room to hang.
 *
 * **A viewport width, which a component reads only where its box is the
 * viewport.** A sheet spans the window, as a modal Dialog does, so the window
 * is the box it is measured against.
 */
export const SHEET_QUERY = '(max-width: 639.98px) and (pointer: coarse)'

/** What a `SheetController` reads of its host, and what it tells it. */
export interface SheetOptions {
  /**
   * The host's own close, called when a drag dismisses the sheet or the scrim
   * is pressed, which returns whether it closed. A host whose page refused it,
   * by canceling its before-close event, answers false and the sheet goes back
   * to rest.
   */
  dismiss: () => boolean

  /** Records on the host whether it opened as a sheet, decided each time it opens. */
  mark?: (sheet: boolean) => void

  /** Records the dragging state on the host, from the drag's start until its release lands. */
  markDragging?: (dragging: boolean) => void

  /**
   * Called each time a drag or its release moves the sheet, with how far it is
   * toward the bottom edge, from `0` at rest to `1` its own height down, for a
   * scrim that fades as the sheet goes. Called with `undefined` once the
   * release has landed, so the host can take the value off.
   */
  moved?: (progress: number | undefined) => void

  /** Whether the host is open. */
  open: () => boolean

  /** The host's presentation, read each time it opens. */
  presentation: () => SheetPresentation

  /**
   * The box that covers the page behind the sheet: a `popover="manual"`
   * element the host draws. The controller shows it in the top layer under the
   * surface while the sheet is open, and a press on it calls `dismiss`.
   */
  scrim: () => HTMLElement | null | undefined

  /** Whether a press, on the element it landed on, may start a drag. */
  start?: (target: Element, event: PointerEvent) => boolean

  /** The surface that opens as a sheet, which a drag moves. */
  surface: () => HTMLElement | null | undefined

  /**
   * How long a released sheet takes and the curve it settles back on, as the
   * host's family hooks hold them. See `DragDismissController`.
   */
  timing: () => { duration: string; easing: string }
}

/**
 * Opens a floating surface as a sheet from the bottom of the window: decides
 * each time the host opens whether it is one, shows a scrim under it, holds
 * the page still behind it, and lets a touch or a pen drag it down to close.
 *
 * **What it leaves to the host is everything a popover already does.** The
 * surface stays the host's, with its role and its keys, and stays in the top
 * layer through the host's `PopoverController`. The host tells that controller
 * not to place the surface while `active` is true (`place: () => !sheet.active`),
 * and its stylesheet pins the surface to the bottom edge.
 *
 * **The scrim is shown before the render that opens the host**, from
 * `hostUpdate`, and the host's `PopoverController` shows the surface after
 * it, from `hostUpdated`. The top layer stacks in the order things enter it,
 * so the surface opens above the scrim whichever controller was added first.
 * A scrim the host had not drawn yet is shown after the render instead.
 *
 * **Decided as it opens, and kept until it next opens**, so a sheet that is
 * closing slides down as a sheet. The drag is `DragDismissController`'s, as on
 * Drawer and Toast, toward the bottom edge, and it carries `data-drags` on the
 * surface, so the host names `DRAGS_RULE` in its `markRules`, or adopts it
 * where the controller is added from outside the element, as Menu's
 * `menu/sheet` entry does.
 *
 * **A sheet whose rows scroll keeps the browser's vertical pan**, so its rows
 * scroll under a finger. `data-drags` comes off the surface while it scrolls,
 * watched as its size changes, and the host's `start` and its stylesheet give
 * the drag to a handle instead, as Drawer gives a scrolling body's drag to its
 * header.
 */
export class SheetController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement

  private readonly options: SheetOptions

  private readonly drags: DragDismissController

  /** Whether the host was open at its last update, so an opening is seen once. */
  private opened = false

  /** Whether the host opened as a sheet. */
  private sheet = false

  /** The scrim this controller showed, while it is showing. */
  private shownScrim: HTMLElement | undefined

  /** Watches the open sheet's size, which decides whether its rows scroll. */
  private sizes: ResizeObserver | undefined

  constructor(host: ReactiveControllerHost & HTMLElement, options: SheetOptions) {
    this.host = host
    this.options = options
    this.drags = new DragDismissController(host, {
      dismiss: options.dismiss,
      edge: () => (this.sheet && options.open() ? 'bottom' : undefined),
      landed: () => options.moved?.(undefined),
      ...(options.markDragging ? { mark: options.markDragging } : {}),
      moved: (travel, size) =>
        options.moved?.(
          size > 0 ? Math.round(Math.min(1, Math.max(0, travel / size)) * 1000) / 1000 : 0,
        ),
      ...(options.start ? { start: options.start } : {}),
      surface: options.surface,
      timing: options.timing,
    })
    host.addController(this)
  }

  /** Whether the host opened as a sheet, kept until it next opens. */
  get active(): boolean {
    return this.sheet
  }

  /** Whether a drag or its release is under way. */
  get dragging(): boolean {
    return this.drags.dragging
  }

  /**
   * Decides, before the render that opens the host, whether it opens as a
   * sheet, and shows the scrim it already drew.
   */
  hostUpdate(): void {
    const open = this.options.open()
    if (open && !this.opened) {
      this.sheet = opensAsSheet(this.options.presentation())
      this.options.mark?.(this.sheet)
    }
    this.opened = open
    this.showScrim()
  }

  /** Shows the scrim and holds the page while the sheet is open, and lets go after. */
  hostUpdated(): void {
    const up = this.sheet && this.options.open()
    if (this.shownScrim && (!up || this.shownScrim !== this.options.scrim())) {
      this.dropScrim(this.shownScrim)
    }
    this.showScrim()
    this.watchSize(up)
    if (up) {
      lockScroll(this.host)
    } else {
      unlockScroll(this.host)
    }
  }

  /** Watches the open sheet's size, and stops when it closes. */
  private watchSize(up: boolean): void {
    const surface = this.options.surface()
    if (!(up && surface)) {
      this.sizes?.disconnect()
      return
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.sizes ??= new ResizeObserver(() => this.markScroll())
      this.sizes.observe(surface)
    }
    this.markScroll()
  }

  /**
   * Takes `data-drags` off a sheet whose rows scroll, so the browser keeps its
   * vertical pan for them, and puts it back on one whose rows fit.
   */
  private readonly markScroll = (): void => {
    const surface = this.options.surface()
    if (!(surface && this.sheet && this.options.open())) {
      return
    }
    if (surface.scrollHeight > surface.clientHeight) {
      surface.removeAttribute('data-drags')
    } else if (surface.getAttribute('data-drags') !== 'y') {
      surface.setAttribute('data-drags', 'y')
    }
  }

  hostDisconnected(): void {
    this.opened = false
    this.sizes?.disconnect()
    if (this.shownScrim) {
      this.dropScrim(this.shownScrim)
    }
    unlockScroll(this.host)
  }

  /** Shows the scrim while the sheet is open, where the host has drawn it. */
  private showScrim(): void {
    const scrim = this.options.scrim()
    if (!(this.sheet && this.options.open()) || !scrim?.isConnected || this.shownScrim) {
      return
    }
    scrim.addEventListener('click', this.handleScrimClick)
    scrim.addEventListener('mousedown', this.handleScrimMouseDown)
    scrim.showPopover?.()
    this.shownScrim = scrim
  }

  /** Hides the scrim and stops listening on it. */
  private dropScrim(scrim: HTMLElement): void {
    scrim.removeEventListener('click', this.handleScrimClick)
    scrim.removeEventListener('mousedown', this.handleScrimMouseDown)
    if (scrim.isConnected) {
      scrim.hidePopover?.()
    }
    this.shownScrim = undefined
  }

  /**
   * A press on the scrim closes the sheet, and goes no further: the scrim is
   * over the page, so the control under it is not pressed.
   */
  private readonly handleScrimClick = (): void => {
    this.options.dismiss()
  }

  /**
   * Keeps focus where it is as the scrim is pressed. The scrim takes no focus,
   * and a press on it would otherwise move focus to the page, so the host
   * could not tell that focus was still its own to return to its trigger.
   */
  private readonly handleScrimMouseDown = (event: MouseEvent): void => {
    event.preventDefault()
  }
}

/** Whether a presentation opens as a sheet in this window now. */
const opensAsSheet = (presentation: SheetPresentation): boolean => {
  if (presentation === 'sheet') {
    return true
  }
  return (
    presentation === 'auto' && typeof matchMedia === 'function' && matchMedia(SHEET_QUERY).matches
  )
}
