import type { CSSResult, ReactiveController, ReactiveControllerHost, ReactiveElement } from 'lit'
import { unsafeCSS } from 'lit'
import { DRAGS_RULE } from '../../helix-element/mark-rules.js'
import { lockScroll, unlockScroll } from '../../utils/scroll-lock/scroll-lock.js'
import { DragDismissController } from '../drag-dismiss-controller/drag-dismiss-controller.js'
import { drawSheet } from './draw-sheet.js'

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
   * The field the sheet stays below, for a host whose focus stays in a field
   * of its own while the sheet is open, such as Combobox's: the sheet is no
   * taller than the room between the field and the on-screen keyboard, and
   * the backdrop starts under the field, so the words being typed are not
   * dimmed.
   */
  anchor?: () => Element | null | undefined

  /**
   * The host's own close, called when a drag dismisses the sheet or the
   * backdrop is pressed, which returns whether it closed. A host whose page
   * refused it, by canceling its before-close event, answers false and the
   * sheet goes back to rest.
   */
  close: () => boolean

  /**
   * Writes how far a drag, and the glide after it, has taken the sheet toward
   * the bottom edge, from `0` to `1` at its own height, on the backdrop as the
   * family's hook, such as `--menu-drag-progress`. Given an empty string once
   * the release has landed, which takes the hook off.
   */
  moved: (backdrop: HTMLElement, progress: string) => void

  /** Whether the host is open. */
  open: () => boolean

  /** The host's presentation, read each time it opens. */
  presentation: () => SheetPresentation

  /**
   * Whether a press, on the element it landed on, may start a drag. A press on
   * the grip always may.
   */
  start?: (target: Element, event: PointerEvent) => boolean

  /** The surface that opens as a sheet, which a drag moves. */
  surface: () => HTMLElement | null | undefined

  /**
   * How long a released sheet takes and the curve it settles back on, read
   * off the host from the family's hooks, such as `--menu-release-duration`
   * and `--menu-release-easing`. See `DragDismissController`.
   */
  timing: () => { duration: string; easing: string }
}

/** The rule that turns `data-drags` into a `touch-action`, adopted beside a host's own. */
const DRAGS = unsafeCSS(DRAGS_RULE)

/**
 * Opens a floating surface as a sheet from the bottom of the window: decides
 * each time the host opens whether it is one, shows a backdrop under it, holds
 * the page still behind it, and lets a touch or a pen drag it down to close.
 *
 * **What it leaves to the host is everything a popover already does.** The
 * surface stays the host's, with its role and its keys, and stays in the top
 * layer through the host's `PopoverController`. The host does four things:
 *
 * - tells that controller not to place the surface while `active` is true
 *   (`place: () => !sheet.active`)
 * - draws `drawSheet('backdrop')` before its surface and `drawSheet('grip')`
 *   first inside it
 * - records `:state(sheet)` from `active` and `:state(dragging)` from
 *   `dragging` as it updates, and documents both
 * - documents the `backdrop` and `grip` parts and its family's hooks
 *
 * The stylesheets in `styles` pin the surface to the bottom edge. They are
 * adopted, with `DRAGS_RULE`, while the host's `presentation` is not `popover`,
 * so a host that always opens as a popover carries none of them.
 *
 * **The backdrop is shown before the render that opens the host**, from
 * `hostUpdate`, and the host's `PopoverController` shows the surface after it,
 * from `hostUpdated`. The top layer stacks in the order things enter it, so
 * the surface opens above the backdrop whichever controller was added first. A
 * backdrop the host had not drawn yet is shown after the render instead.
 *
 * **Decided as it opens, and kept until it next opens**, so a sheet that is
 * closing slides down as a sheet. The drag is `DragDismissController`'s, as on
 * Drawer and Toast, toward the bottom edge.
 *
 * **Lifted above the on-screen keyboard.** While the sheet is open, the
 * controller follows the window's visual viewport, which shrinks under a
 * keyboard where the page does not, and writes on the surface and the
 * backdrop:
 *
 * - `--sheet-keyboard-inset`, how far the keyboard covers the bottom of the
 *   window, which the stylesheet lifts the sheet by
 * - `--sheet-available-block-size`, the room left for the sheet: the visible
 *   window, or the part of it under `anchor`
 * - `--sheet-anchor-block-end`, on the backdrop, the bottom of `anchor`, where
 *   the backdrop starts
 *
 * All three are taken off as the sheet closes.
 *
 * **A sheet whose rows scroll keeps the browser's vertical pan**, so its rows
 * scroll under a finger. `data-drags` comes off the surface while it scrolls,
 * watched as its size changes, and the drag starts on the grip instead, as
 * Drawer gives a scrolling body's drag to its header.
 *
 * @cssproperty --sheet-anchor-block-end - The bottom of the field, written on the backdrop while the element is open as a sheet with a field it stays below, where the backdrop starts. Read it; a value set here is written over.
 * @cssproperty --sheet-available-block-size - The room left for the sheet, written on the panel while it is open as a sheet: the visible window, or the part of it under the field. Read it; a value set here is written over.
 * @cssproperty --sheet-keyboard-inset - How far the on-screen keyboard covers the bottom of the window, written on the panel and the backdrop while it is open as a sheet, which lifts the sheet above the keyboard. Read it; a value set here is written over.
 */
export class SheetController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement

  private readonly options: SheetOptions

  private readonly drags: DragDismissController

  /** The stylesheets the host adopts while it can open as a sheet. */
  styles: readonly CSSResult[]

  /** Whether the host was open at its last update, so an opening is seen once. */
  private opened = false

  /** Whether the host opened as a sheet. */
  private sheet = false

  /** The backdrop this controller showed, while it is showing. */
  private shownBackdrop: HTMLElement | undefined

  /** Watches the open sheet's size, which decides whether its rows scroll. */
  private sizes: ResizeObserver | undefined

  /** The visual viewport the open sheet follows, while it does. */
  private viewport: VisualViewport | undefined

  constructor(
    host: ReactiveControllerHost & HTMLElement,
    options: SheetOptions,
    styles: readonly CSSResult[] = [],
  ) {
    this.host = host
    this.options = options
    this.styles = styles
    const { moved, start } = options
    this.drags = new DragDismissController(host, {
      dismiss: options.close,
      edge: () => (this.sheet && options.open() ? 'bottom' : undefined),
      landed: () => {
        const backdrop = this.backdrop
        if (backdrop) {
          moved(backdrop, '')
        }
      },
      /* The host records `dragging` from `dragging` as it updates. */
      mark: () => host.requestUpdate(),
      moved: (travel, size) => {
        const backdrop = this.backdrop
        const progress = size > 0 ? Math.min(1, Math.max(0, travel / size)) : 0
        if (backdrop) {
          moved(backdrop, String(Math.round(progress * 1000) / 1000))
        }
      },
      start: (target, event) =>
        target.closest('#grip') !== null || (start ? start(target, event) : true),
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

  /** The backdrop or the grip, for the host's render. See `drawSheet`. */
  drawSheet(part: 'backdrop' | 'grip'): ReturnType<typeof drawSheet> {
    return drawSheet(part, this.options.presentation(), this.sheet)
  }

  /**
   * The backdrop the host drew, for a host whose dismissal counts what is
   * inside it by a list, as Select's does: a press on the backdrop is the
   * backdrop's to answer.
   */
  get backdrop(): HTMLElement | null | undefined {
    return this.host.shadowRoot?.querySelector<HTMLElement>('#backdrop')
  }

  /**
   * Decides, before the render that opens the host, whether it opens as a
   * sheet, and shows the backdrop it already drew.
   */
  hostUpdate(): void {
    const open = this.options.open()
    if (open && !this.opened) {
      this.sheet = opensAsSheet(this.options.presentation())
    }
    this.opened = open
    this.showBackdrop()
  }

  /**
   * Shows the backdrop and holds the page while the sheet is open, lets go
   * after, and adopts the stylesheets while the host can open as a sheet.
   */
  hostUpdated(): void {
    const can = this.options.presentation() !== 'popover'
    for (const sheet of [DRAGS, ...this.styles]) {
      adopt(this.host, sheet, can)
    }
    const up = this.sheet && this.options.open()
    if (this.shownBackdrop && (!up || this.shownBackdrop !== this.backdrop)) {
      this.dropBackdrop(this.shownBackdrop)
    }
    this.showBackdrop()
    this.watchSize(up)
    this.followViewport(up)
    if (up) {
      lockScroll(this.host)
    } else {
      unlockScroll(this.host)
    }
  }

  hostDisconnected(): void {
    this.opened = false
    this.sizes?.disconnect()
    this.followViewport(false)
    if (this.shownBackdrop) {
      this.dropBackdrop(this.shownBackdrop)
    }
    unlockScroll(this.host)
  }

  /** Follows the visual viewport while the sheet is open, and takes the lift off after. */
  private followViewport(up: boolean): void {
    const view = typeof window === 'undefined' ? undefined : (window.visualViewport ?? undefined)
    if (!(up && view)) {
      this.viewport?.removeEventListener('resize', this.lift)
      this.viewport?.removeEventListener('scroll', this.lift)
      this.viewport = undefined
      for (const [element, name] of [
        [this.options.surface(), '--sheet-keyboard-inset'],
        [this.options.surface(), '--sheet-available-block-size'],
        [this.backdrop, '--sheet-keyboard-inset'],
        [this.backdrop, '--sheet-anchor-block-end'],
      ] as const) {
        element?.style.removeProperty(name)
      }
      return
    }
    if (this.viewport !== view) {
      view.addEventListener('resize', this.lift)
      view.addEventListener('scroll', this.lift)
      this.viewport = view
    }
    this.lift()
  }

  /**
   * Writes how far the on-screen keyboard covers the window, the room left
   * for the sheet, and where the backdrop starts. The visual viewport's
   * bottom, in the page's own coordinates, is the keyboard's top.
   */
  private readonly lift = (): void => {
    const view = this.viewport
    const surface = this.options.surface()
    if (!(view && surface)) {
      return
    }
    const bottom = view.offsetTop + view.height
    const inset = Math.max(0, Math.round(window.innerHeight - bottom))
    const anchor = this.options.anchor?.()?.getBoundingClientRect().bottom
    const top = anchor ?? view.offsetTop
    const room = Math.max(0, Math.round(bottom - top))
    surface.style.setProperty('--sheet-keyboard-inset', `${inset}px`)
    surface.style.setProperty('--sheet-available-block-size', `${room}px`)
    const backdrop = this.backdrop
    backdrop?.style.setProperty('--sheet-keyboard-inset', `${inset}px`)
    if (anchor === undefined) {
      backdrop?.style.removeProperty('--sheet-anchor-block-end')
    } else {
      backdrop?.style.setProperty(
        '--sheet-anchor-block-end',
        `${Math.max(0, Math.round(anchor))}px`,
      )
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

  /** Shows the backdrop while the sheet is open, where the host has drawn it. */
  private showBackdrop(): void {
    const backdrop = this.backdrop
    if (!(this.sheet && this.options.open()) || !backdrop?.isConnected || this.shownBackdrop) {
      return
    }
    backdrop.addEventListener('click', this.handleBackdropClick)
    backdrop.addEventListener('mousedown', this.handleBackdropMouseDown)
    backdrop.showPopover?.()
    this.shownBackdrop = backdrop
  }

  /** Hides the backdrop and stops listening on it. */
  private dropBackdrop(backdrop: HTMLElement): void {
    backdrop.removeEventListener('click', this.handleBackdropClick)
    backdrop.removeEventListener('mousedown', this.handleBackdropMouseDown)
    if (backdrop.isConnected) {
      backdrop.hidePopover?.()
    }
    this.shownBackdrop = undefined
  }

  /**
   * A press on the backdrop closes the sheet, and goes no further: the
   * backdrop is over the page, so the control under it is not pressed.
   */
  private readonly handleBackdropClick = (): void => {
    this.options.close()
  }

  /**
   * Keeps focus where it is as the backdrop is pressed. The backdrop takes no
   * focus, and a press on it would otherwise move focus to the page, so the
   * host could not tell that focus was still its own to return to its trigger.
   */
  private readonly handleBackdropMouseDown = (event: MouseEvent): void => {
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

/** Gives the host a stylesheet while `on`, and takes it back after. */
const adopt = (element: Element, given: CSSResult, on: boolean): void => {
  const root = element.shadowRoot
  const sheet = given.styleSheet
  if (!root || !sheet || root.adoptedStyleSheets.includes(sheet) === on) {
    return
  }
  root.adoptedStyleSheets = on
    ? [...root.adoptedStyleSheets, sheet]
    : root.adoptedStyleSheets.filter((one) => one !== sheet)
}

/** The elements of a class already on the page, in the document and in every open shadow root in it. */
const onPage = <T extends Element>(
  of: abstract new (...args: never[]) => T,
  root: ParentNode = document,
): T[] =>
  [...root.querySelectorAll('*')].flatMap((node) => [
    ...(node instanceof of ? [node] : []),
    ...(node.shadowRoot ? onPage(of, node.shadowRoot) : []),
  ])

/** An element a family's sheet entry gives a `SheetController`, which it keeps as `sheeter`. */
interface Sheeted {
  sheeter: SheetController | undefined
}

/**
 * Gives every element of a class a `SheetController`, which its
 * `presentation` turns on: what a family's own sheet entry, such as
 * `menu/sheet`, runs, so a family that always opens as a popover carries none
 * of it.
 *
 * The headless entry calls it with no stylesheets and the styled entry with
 * its own, and the first to reach an element builds its controller, which the
 * other hands its stylesheets to. **Elements already on the page are given one
 * too**, and drawn again, as `filterMenu` does. The element declares
 * `sheeter` and never initializes it, for the reason `filterMenu` gives.
 */
export const presentAsSheet = <T extends ReactiveElement>(
  element: {
    addInitializer(initializer: (instance: ReactiveElement) => void): void
  } & (abstract new (
    ...args: never[]
  ) => T),
  options: (host: T) => SheetOptions,
  styles: readonly CSSResult[] = [],
): void => {
  const attach = (host: T): void => {
    const held = host as unknown as Sheeted
    if (held.sheeter) {
      if (held.sheeter.styles.length === 0) {
        held.sheeter.styles = styles
      }
      return
    }
    held.sheeter = new SheetController(host, options(host), styles)
  }
  element.addInitializer((instance) => attach(instance as T))
  /* Asked of the method: under Lit's global DOM shim a server has a
     `document` with no `querySelectorAll`, and the walk threw at import. */
  if (typeof globalThis.document?.querySelectorAll === 'function') {
    for (const host of onPage(element)) {
      attach(host)
      host.requestUpdate()
    }
  }
}
