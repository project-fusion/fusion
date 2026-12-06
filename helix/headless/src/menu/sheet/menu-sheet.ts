import { presentAsSheet } from '@fusion.dev/helix-core'
import type { CSSResult } from 'lit'
import { listAt, startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessMenu } from '../root/menu-root.js'

/** The menu's surface, which the menu keeps to itself. */
const surfaceOf = (menu: HelixHeadlessMenu): HTMLElement | null =>
  (menu as unknown as { partNamed(name: string): HTMLElement | null }).partNamed('surface')

/**
 * Gives every menu of a class what `presentation` turns on: the menu opens as
 * a sheet from the bottom of the window, over a backdrop, which a touch or a
 * pen drags down to close. `SheetController` in core holds the sheet; this
 * says what of the menu it reads.
 *
 * **Its own entry**, `@fusion.dev/helix-headless/menu/sheet`, so a menu that
 * always opens as a popover carries none of this. The entries call it for
 * their own tier's class: the headless entry for `HelixHeadlessMenu`, and the
 * styled one for `HelixMenu`, with the stylesheets that draw the sheet.
 *
 * The rows, their roles, the keys, and the closing on a choice stay the
 * menu's. A drag closes the menu through `hide()`, as Escape does, and starts
 * on the grip, or anywhere on a sheet whose rows do not scroll.
 */
export const sheetMenu = (
  element: typeof HelixHeadlessMenu,
  styles: readonly CSSResult[] = [],
): void =>
  presentAsSheet(
    element,
    (menu) => ({
      close: () => {
        menu.hide()
        return !menu.open
      },
      moved: (backdrop, progress) => backdrop.style.setProperty('--menu-drag-progress', progress),
      open: () => menu.open,
      presentation: () => menu.presentation,
      start: (target, event) =>
        startsSwipe(target, event.pointerType) &&
        listAt(event.composedPath(), 'y', surfaceOf(menu)) === undefined,
      surface: () => surfaceOf(menu),
      timing: () => {
        const style = getComputedStyle(menu)
        return {
          duration: style.getPropertyValue('--menu-release-duration'),
          easing: style.getPropertyValue('--menu-release-easing'),
        }
      },
    }),
    styles,
  )
