import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** What the on-screen keyboard leaves of the window, in whole pixels of the layout viewport. */
export interface KeyboardRoom {
  /** The bottom of what is visible, which is the keyboard's top. */
  bottom: number

  /** How much of the window's height is out of sight, at its bottom and its top together. */
  hidden: number

  /** How far the keyboard covers the bottom of the window. */
  inset: number

  /**
   * How far a rectangle falls short of the window's own top. Safari on iOS
   * measures `getBoundingClientRect` from the top of what is visible once it
   * has panned the window up to a field, where other browsers measure it from
   * the window. Add this to a rectangle to compare it with the rest here.
   */
  shift: number

  /** The top of what is visible. */
  top: number
}

/**
 * Calls `moved` now and each time the on-screen keyboard covers more or less
 * of the window, and returns the call that stops it. Nothing is called where
 * there is no visual viewport.
 *
 * A keyboard shrinks the visual viewport where the page keeps its size, so a
 * box fixed to the bottom of the window ends up behind it.
 *
 * **Zoomed in by a pinch, the visual viewport is smaller too, and that is not
 * a keyboard.** Its height times its scale is the height of the screen it
 * draws on, zoomed or not, so the keyboard is what that falls short of the
 * window by. Where the reader has panned to is left out then: a box that
 * followed it would move under their fingers.
 */
export const followKeyboard = (moved: (room: KeyboardRoom) => void): (() => void) => {
  const view = typeof window === 'undefined' ? undefined : window.visualViewport
  if (!view) {
    return () => {}
  }
  const measure = (): void => {
    const zoomed = view.scale > 1.01
    const top = zoomed ? 0 : view.offsetTop
    const bottom = top + view.height * (zoomed ? view.scale : 1)
    /* The larger of the two, since a browser may give `innerHeight` for the
       part a pinch has left on screen. */
    const whole = Math.max(window.innerHeight, document.documentElement.clientHeight)
    moved({
      bottom,
      hidden: Math.max(0, Math.round(whole - bottom + top)),
      inset: Math.max(0, Math.round(whole - bottom)),
      /* `pageTop` is the page's scroll and the pan together. Safari on iOS
         counts the pan in `scrollY` too, as it does in a rectangle. */
      shift: view.offsetTop - (view.pageTop - window.scrollY),
      top,
    })
  }
  view.addEventListener('resize', measure)
  view.addEventListener('scroll', measure)
  measure()
  return () => {
    view.removeEventListener('resize', measure)
    view.removeEventListener('scroll', measure)
  }
}

/**
 * Less than this out of sight is not a keyboard. A desktop's horizontal
 * scrollbar takes up to 17 pixels of the visual viewport.
 */
const LEAST_KEYBOARD = 24

/** What a `KeyboardLiftController` reads of its host, and what it tells it. */
export interface KeyboardLiftOptions {
  /** Called after the surface has a new room, with whether a keyboard covers the window. */
  moved?: (covered: boolean) => void

  /** Whether the surface is open where a keyboard could cover it. */
  open: () => boolean

  /** The surface to keep above the keyboard. */
  surface: () => HTMLElement | null | undefined
}

/**
 * Keeps an open modal surface above the on-screen keyboard.
 *
 * Writes the two properties `SheetController` writes, for the stylesheet to
 * place the surface by: `--sheet-keyboard-inset`, how far the keyboard covers
 * the bottom of the window, and `--sheet-available-block-size`, the room above
 * it. **Only while a keyboard covers the window**, so a surface on a desktop
 * carries neither and is laid out by its stylesheet alone.
 *
 * The two stay on the surface as it closes, so one with an exit leaves from
 * where it was, and are measured again as it next opens.
 *
 * As the room gets smaller, the field in use is scrolled back into view: it
 * may sit at the end of a surface that now scrolls.
 *
 * A host with a sheet of its own to drag takes `SheetController`, which reads
 * the keyboard through the same `followKeyboard`.
 */
export class KeyboardLiftController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement

  private readonly options: KeyboardLiftOptions

  /** Stops following the keyboard, while this does. */
  private stop: (() => void) | undefined

  /** The room last written, or nothing where no keyboard covers the window. */
  private room: number | undefined

  constructor(host: ReactiveControllerHost & HTMLElement, options: KeyboardLiftOptions) {
    this.host = host
    this.options = options
    host.addController(this)
  }

  hostUpdated(): void {
    if (!this.options.open()) {
      this.hostDisconnected()
    } else {
      this.stop ??= followKeyboard(this.lift)
    }
  }

  hostDisconnected(): void {
    this.stop?.()
    this.stop = undefined
  }

  /* By what is out of sight, not by the inset: iOS pans the window up to a
     field that is tapped, so the keyboard covers nothing at its bottom and the
     part out of sight is at its top. */
  private readonly lift = ({ bottom, hidden, inset, top }: KeyboardRoom): void => {
    const was = this.room
    this.write(hidden > LEAST_KEYBOARD ? Math.max(0, Math.round(bottom - top)) : undefined, inset)
    if (this.room === was) {
      return
    }
    this.options.moved?.(this.room !== undefined)
    if (this.room !== undefined && this.room < (was ?? Number.POSITIVE_INFINITY)) {
      this.showField()
    }
  }

  /** Writes the room and the inset, or takes both off where there is no keyboard. */
  private write(room: number | undefined, inset: number): void {
    const style = this.options.surface()?.style
    this.room = room
    if (room === undefined) {
      style?.removeProperty('--sheet-keyboard-inset')
      style?.removeProperty('--sheet-available-block-size')
    } else {
      style?.setProperty('--sheet-keyboard-inset', `${inset}px`)
      style?.setProperty('--sheet-available-block-size', `${room}px`)
    }
  }

  /**
   * Scrolls the field in use into the room left for it, where it is this
   * surface's. The control the page wrote first, with its label and its frame,
   * and the input inside it last, so that one is in view where the whole
   * control is taller than the room.
   */
  private showField(): void {
    let inside = false
    for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null) {
      if (inside || (at !== this.host && this.host.contains(at))) {
        at.scrollIntoView?.({ block: 'nearest' })
      }
      inside ||= this.host.contains(at)
    }
  }
}
