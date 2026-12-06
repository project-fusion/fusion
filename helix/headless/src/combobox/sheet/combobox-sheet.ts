import { presentAsSheet } from '@fusion.dev/helix-core'
import type { CSSResult } from 'lit'
import { listAt, startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessCombobox } from '../root/combobox-root.js'

/** What the sheet reads and calls on its combobox that the combobox keeps to itself. */
interface Inside {
  close(): void
  partNamed(name: string): HTMLElement | null
}

/** The list's own scroller, inside the listbox the combobox draws. */
const scrollerOf = (combobox: HelixHeadlessCombobox): Element | null | undefined =>
  (combobox as unknown as Inside).partNamed('listbox')?.shadowRoot?.querySelector('[part~="items"]')

/**
 * Gives every combobox of a class what `presentation` turns on: the list
 * opens as a sheet from the bottom of the window, above the on-screen
 * keyboard and under the field, which a touch or a pen drags down to close.
 * `SheetController` in core holds the sheet; this says what of the combobox
 * it reads.
 *
 * **Its own entry**, `@fusion.dev/helix-headless/combobox/sheet`, so a
 * combobox whose list always opens as a popover carries none of this. The
 * entries call it for their own tier's class: the headless entry for
 * `HelixHeadlessCombobox`, and the styled one for `HelixCombobox`, with the
 * stylesheets that draw the sheet.
 *
 * Focus, the typing, the list, its keys, and the choosing stay the
 * combobox's. A drag closes the list as Escape does. It starts on the grip,
 * or anywhere on the sheet but a list that scrolls.
 */
export const sheetCombobox = (
  element: typeof HelixHeadlessCombobox,
  styles: readonly CSSResult[] = [],
): void =>
  presentAsSheet(
    element,
    (combobox) => ({
      anchor: () => (combobox as unknown as Inside).partNamed('field'),
      close: () => {
        ;(combobox as unknown as Inside).close()
        return !combobox.open
      },
      moved: (backdrop, progress) =>
        backdrop.style.setProperty('--combobox-drag-progress', progress),
      open: () => combobox.open,
      presentation: () => combobox.presentation,
      start: (target, event) =>
        startsSwipe(target, event.pointerType) &&
        listAt(event.composedPath(), 'y', scrollerOf(combobox)) === undefined,
      surface: () => (combobox as unknown as Inside).partNamed('surface'),
      timing: () => {
        const style = getComputedStyle(combobox)
        return {
          duration: style.getPropertyValue('--combobox-release-duration'),
          easing: style.getPropertyValue('--combobox-release-easing'),
        }
      },
    }),
    styles,
  )
