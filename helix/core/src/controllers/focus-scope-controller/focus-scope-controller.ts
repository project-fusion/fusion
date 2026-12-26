import type { ReactiveController, ReactiveControllerHost } from 'lit'
import { containTab } from '../../utils/contain-tab/contain-tab.js'
import {
  deepActiveElement,
  deepContains,
  focusAs,
} from '../../utils/focusable-elements/focusable-elements.js'
import { firstControl, tabStopsAround } from '../../utils/tab-stops/tab-stops.js'

export interface FocusScopeOptions {
  /**
   * The elements whose controls are inside the scope, in order. For a surface
   * that holds a slot, these are the elements assigned to it: a query on the
   * surface stops at the slot and never reaches them.
   */
  contents: () => readonly Element[]

  /** Whether `Tab` is kept inside the scope, wrapping at either end. */
  contain?: () => boolean

  /**
   * Where focus goes on the way in: the first control inside, or the surface
   * itself. The first control unless said, falling back to the surface where
   * there is none.
   */
  start?: 'first' | 'surface'

  /** The box focus is kept in, which takes focus itself where nothing inside can. */
  surface: () => HTMLElement | null | undefined
}

/**
 * Moves focus into a surface and back out of it, and can keep `Tab` inside
 * while it is open.
 *
 * The part of an overlay that is about focus and nothing else: a popover that
 * moves focus in as it opens, a modal popover that keeps it there, a toast
 * region a hotkey takes focus to. Each of them decides *when*; this does the
 * moving, and remembers where focus came from so `leave` can give it back.
 *
 * **Back only from inside.** A surface closed by a press somewhere else has not
 * taken focus with it, and pulling focus back would move a reader who had
 * already gone where they meant to.
 */
export class FocusScopeController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement

  private readonly options: FocusScopeOptions

  /** Where focus was when it was moved in. */
  private origin: HTMLElement | undefined

  constructor(host: ReactiveControllerHost & HTMLElement, options: FocusScopeOptions) {
    this.host = host
    this.options = options
    host.addController(this)
  }

  hostConnected(): void {
    this.host.addEventListener('keydown', this.handleKeydown)
  }

  hostDisconnected(): void {
    this.host.removeEventListener('keydown', this.handleKeydown)
  }

  /** Whether focus is in the surface or anything assigned into it. */
  get holdsFocus(): boolean {
    const active = deepActiveElement()
    const surface = this.options.surface()
    return (
      active !== null &&
      ((surface !== null && surface !== undefined && deepContains(surface, active)) ||
        this.options.contents().some((one) => deepContains(one, active)))
    )
  }

  /** The control focus starts at in the scope, where there is one. */
  get first(): HTMLElement | undefined {
    return firstControl(this.options.contents())
  }

  /** Moves focus into the scope, and remembers where it was. */
  enter(): void {
    const active = deepActiveElement()
    if (active instanceof HTMLElement && !this.holdsFocus) {
      this.origin = active
    }
    const first = this.options.start === 'surface' ? undefined : this.first
    ;(first ?? this.options.surface())?.focus({ preventScroll: true })
  }

  /**
   * Puts focus on the first control of a native modal that has just opened,
   * where the browser did not: it left focus on the surface, or it passed over
   * a control inside a component and chose one after it. `picked` is what had
   * focus as `showModal()` returned, so a control the page has focused since
   * keeps it, and so does a heading before the first control. Returns whether
   * it moved focus.
   */
  begin(picked: Element | null, options: FocusOptions): boolean {
    const active = deepActiveElement()
    const surface = this.options.surface()
    const chosen = this.holdsFocus && active !== surface ? active : null
    const passed =
      chosen !== null &&
      chosen === picked &&
      surface != null &&
      tabStopsAround(surface, chosen)?.before.some((one) => one !== surface)
    if (chosen !== null && !passed) {
      return false
    }
    const first = this.first
    if (first) {
      focusAs(first, options)
    }
    return first !== undefined
  }

  /**
   * Gives focus back to where it was before `enter`, if focus is still inside
   * the scope. Returns whether it did.
   */
  leave(): boolean {
    const origin = this.origin
    this.origin = undefined
    if (!origin?.isConnected || !this.holdsFocus) {
      return false
    }
    origin.focus({ preventScroll: true })
    return true
  }

  /** `Tab` stays in the surface while the scope is containing. See `containTab`. */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    const surface = this.options.surface()
    if (surface && event.key === 'Tab' && this.options.contain?.()) {
      containTab(event, surface)
    }
  }
}
