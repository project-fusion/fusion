import { DRAGS_RULE, SheetController } from '@fusion.dev/helix-core'
import {
  type CSSResult,
  html,
  nothing,
  type ReactiveController,
  type TemplateResult,
  unsafeCSS,
} from 'lit'
import { startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessMenu } from '../root/menu-root.js'

/**
 * What the sheet reads and calls on its menu that the menu keeps to itself.
 */
interface Inside {
  sheeter: MenuSheetController | undefined
  partNamed<T extends Element = HTMLElement>(name: string): T | null
}

/**
 * The backdrop, drawn before the surface while the menu can open as a sheet.
 * A `popover="manual"` box, which the browser keeps hidden until it is shown,
 * so the server's markup needs no `hidden` on it. The menu calls it through
 * its sheet, so the parts this module writes are the menu's.
 *
 * **An id as well as a part**, which is what the styled sheet selects on: a
 * sheet the menu adopts has no component of its own, so a part named there is
 * one nothing can check the menu renders, as the filter's sheet says.
 */
export const drawBackdrop = (presentation: string): TemplateResult | typeof nothing =>
  presentation === 'popover'
    ? nothing
    : html`<div part="backdrop" id="backdrop" popover="manual" aria-hidden="true"></div>`

/**
 * The grip at the top of an open sheet, which a finger drags down. Hidden
 * from a screen reader, which closes the menu with its own gestures.
 */
export const drawGrip = (presentation: string, shown: boolean): TemplateResult | typeof nothing =>
  presentation === 'popover'
    ? nothing
    : html`<div part="grip" id="grip" aria-hidden="true" ?hidden=${!shown}></div>`

/**
 * Opens a menu whose `presentation` asks for it as a sheet from the bottom of
 * the window, over a scrim, which a touch or a pen drags down to close.
 *
 * **Its own entry**, `@fusion.dev/helix-headless/menu/sheet`, so a menu that
 * always opens as a popover carries none of this. Importing the entry gives
 * every menu of the tier one, and `presentation` turns it on. Menu's
 * description says what a reader gets; this is the part of it the menu does
 * not hold:
 *
 * - whether the menu opens as a sheet, decided each time it opens, which
 *   `SheetController` in core holds
 * - the scrim, and the grip at the top of the sheet, which the menu draws
 *   where this says
 * - the drag down, from the grip, or from anywhere on a sheet whose rows do
 *   not scroll, which closes the menu through `hide()` as Escape does
 *
 * The rows, their roles, the keys, and the closing on a choice stay the
 * menu's. The styled tier's entry hands in the sheet that draws the sheet,
 * which the menu adopts while its `presentation` is not `popover`.
 */
export class MenuSheetController implements ReactiveController {
  private readonly host: HelixHeadlessMenu

  /** The same menu, read through what it keeps to itself. */
  private readonly inside: Inside

  /** The sheet the menu adopts while it can open as one, from the styled tier. */
  sheet: CSSResult | undefined

  private readonly controller: SheetController

  constructor(host: HelixHeadlessMenu, sheet?: CSSResult) {
    this.host = host
    this.inside = host as unknown as Inside
    this.sheet = sheet
    this.inside.sheeter = this
    this.controller = new SheetController(host, {
      dismiss: () => {
        host.hide()
        return !host.open
      },
      /* The menu records `dragging` from `dragging` below, as it updates. */
      markDragging: () => host.requestUpdate(),
      moved: (progress) => {
        this.inside
          .partNamed('backdrop')
          ?.style.setProperty(
            '--menu-drag-progress',
            progress === undefined ? '' : String(progress),
          )
      },
      open: () => host.open,
      presentation: () => host.presentation,
      scrim: () => this.inside.partNamed('backdrop'),
      /* From the grip always, and from the rows while they do not scroll,
         so a long sheet's rows still scroll under a finger. */
      start: (target, event) =>
        target.closest('#grip') !== null ||
        startsSwipe(target, event.pointerType, 'y', this.inside.partNamed('surface')),
      surface: () => this.inside.partNamed('surface'),
      timing: () => {
        const style = getComputedStyle(host)
        return {
          duration: style.getPropertyValue('--menu-release-duration'),
          easing: style.getPropertyValue('--menu-release-easing'),
        }
      },
    })
    host.addController(this)
  }

  /** Whether the menu opened as a sheet, kept until it next opens. */
  get active(): boolean {
    return this.controller.active
  }

  /** Whether a drag or its release is under way. */
  get dragging(): boolean {
    return this.controller.dragging
  }

  hostUpdated(): void {
    const on = this.host.presentation !== 'popover'
    adopt(this.host, DRAGS, on)
    adopt(this.host, this.sheet, on)
  }

  /** The backdrop, for the menu's render. See `drawBackdrop`. */
  drawBackdrop(): TemplateResult | typeof nothing {
    return drawBackdrop(this.host.presentation)
  }

  /** The grip, for the menu's render. See `drawGrip`. */
  drawGrip(): TemplateResult | typeof nothing {
    return drawGrip(this.host.presentation, this.active)
  }
}

/**
 * The rule that turns the surface's `data-drags` into a `touch-action`, which
 * an element otherwise takes by naming `DRAGS_RULE` in its `markRules`. The
 * menu does not start the drag, this entry does, so the entry adopts the rule
 * beside the menu's own while the menu can open as a sheet.
 */
const DRAGS = unsafeCSS(DRAGS_RULE)

/** Gives the menu a sheet while it can open as a sheet, and takes it back after. */
const adopt = (element: Element, given: CSSResult | undefined, on: boolean): void => {
  const root = element.shadowRoot
  const sheet = given?.styleSheet
  if (!root || !sheet || root.adoptedStyleSheets.includes(sheet) === on) {
    return
  }
  root.adoptedStyleSheets = on
    ? [...root.adoptedStyleSheets, sheet]
    : root.adoptedStyleSheets.filter((one) => one !== sheet)
}

/**
 * The menus of a class already on the page, in the document and in every open
 * shadow root in it.
 */
const onPage = <T extends Element>(
  of: abstract new (...args: never[]) => T,
  root: ParentNode = document,
): T[] =>
  [...root.querySelectorAll('*')].flatMap((node) => [
    ...(node instanceof of ? [node] : []),
    ...(node.shadowRoot ? onPage(of, node.shadowRoot) : []),
  ])

/**
 * Gives every menu of a class a `MenuSheetController`, which `presentation`
 * turns on.
 *
 * The entries call it for their own tier's class: the headless entry for
 * `HelixHeadlessMenu`, and the styled one for `HelixMenu`, with the sheet that
 * draws the sheet. **Menus already on the page are given one too**, and drawn
 * again, as `filterMenu` does.
 */
export const sheetMenu = (element: typeof HelixHeadlessMenu, sheet?: CSSResult): void => {
  const attach = (menu: HelixHeadlessMenu): void => {
    const inside = menu as unknown as Inside
    if (inside.sheeter) {
      inside.sheeter.sheet ??= sheet
      return
    }
    new MenuSheetController(menu, sheet)
  }
  element.addInitializer((host) => attach(host as HelixHeadlessMenu))
  /* Asked of the method: under Lit's global DOM shim a server has a
     `document` with no `querySelectorAll`, and the walk threw at import. */
  if (typeof globalThis.document?.querySelectorAll === 'function') {
    for (const menu of onPage(element)) {
      attach(menu)
      menu.requestUpdate()
    }
  }
}
