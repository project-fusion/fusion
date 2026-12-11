import { presentAsSheet } from '@fusion.dev/helix-core'
import type { CSSResult } from 'lit'
import { listAt, startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessSelect } from '../root/select-root.js'

/** What the sheet reads and calls on its select that the select keeps to itself. */
interface Inside {
  close(): void
  partNamed(name: string): HTMLElement | null
}

/** The list's own scroller, inside the listbox the select draws. */
const scrollerOf = (select: HelixHeadlessSelect): Element | null | undefined =>
  (select as unknown as Inside).partNamed('listbox')?.shadowRoot?.querySelector('[part~="items"]')

/**
 * Gives every select of a class what `presentation` turns on: the list opens
 * as a sheet from the bottom of the window, over a backdrop, which a touch or
 * a pen drags down to close. `SheetController` in core holds the sheet; this
 * says what of the select it reads.
 *
 * **Its own entry**, `@fusion.dev/helix-headless/select/sheet`, so a select
 * whose list always opens as a popover carries none of this. The entries call
 * it for their own tier's class: the headless entry for `HelixHeadlessSelect`,
 * and the styled one for `HelixSelect`, with the stylesheets that draw the
 * sheet.
 *
 * The list, its keys, and the choosing stay the select's. A drag closes the
 * list as Escape does, returning focus to the trigger. It starts on the grip,
 * or anywhere on the sheet but a list that scrolls.
 */
export const sheetSelect = (
  element: typeof HelixHeadlessSelect,
  styles: readonly CSSResult[] = [],
): void =>
  presentAsSheet(
    element,
    (select) => ({
      close: () => {
        ;(select as unknown as Inside).close()
        return !select.open
      },
      moved: (backdrop, progress) => backdrop.style.setProperty('--select-drag-progress', progress),
      open: () => select.open,
      presentation: () => select.presentation,
      start: (target, event) =>
        startsSwipe(target, event.pointerType) &&
        listAt(event.composedPath(), 'y', scrollerOf(select)) === undefined,
      surface: () => (select as unknown as Inside).partNamed('surface'),
      timing: () => {
        const style = getComputedStyle(select)
        return {
          duration: style.getPropertyValue('--select-release-duration'),
          easing: style.getPropertyValue('--select-release-easing'),
        }
      },
    }),
    styles,
  )
