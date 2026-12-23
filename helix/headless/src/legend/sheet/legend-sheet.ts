import { presentAsSheet } from '@fusion.dev/helix-core'
import type { CSSResult } from 'lit'
import { listAt, startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessLegend } from '../root/legend-root.js'

/** What of the legend the sheet reads, which the legend keeps to itself rather than publish for one entry. */
interface Held {
  closeList(): void
  listOpen: boolean
  partNamed(name: string): HTMLElement | null
}

const held = (legend: HelixHeadlessLegend): Held => legend as unknown as Held

/** The panel "+N more" opens. */
const surfaceOf = (legend: HelixHeadlessLegend): HTMLElement | null =>
  held(legend).partNamed('more-panel')

/**
 * Gives every legend of a class what `presentation` turns on: the panel "+N
 * more" opens is a sheet from the bottom of the window, over a backdrop, which
 * a touch or a pen drags down to close. `SheetController` in core holds the
 * sheet; this says what of the legend it reads.
 *
 * **Its own entry**, `@fusion.dev/helix-headless/legend/sheet`, so a legend
 * that never opens its panel as a sheet carries none of this. The entries
 * call it for their own tier's class: the headless entry for
 * `HelixHeadlessLegend`, and the styled one for `HelixLegend`, with the
 * stylesheets that draw the sheet.
 *
 * The entries, the field, the boxes and Escape stay the panel's. A drag
 * closes it as Escape does, and starts on the grip, or anywhere on a sheet
 * whose entries do not scroll.
 */
export const sheetLegend = (
  element: typeof HelixHeadlessLegend,
  styles: readonly CSSResult[] = [],
): void =>
  presentAsSheet(
    element,
    (legend) => ({
      close: () => {
        held(legend).closeList()
        return !held(legend).listOpen
      },
      moved: (backdrop, progress) => backdrop.style.setProperty('--legend-drag-progress', progress),
      open: () => held(legend).listOpen,
      presentation: () => legend.presentation,
      /* The entries scroll where the panel holds more of them than fit, and a
         drag on them there scrolls. */
      start: (target, event) =>
        startsSwipe(target, event.pointerType) &&
        listAt(event.composedPath(), 'y', surfaceOf(legend)) === undefined,
      surface: () => surfaceOf(legend),
      timing: () => {
        const style = getComputedStyle(legend)
        return {
          duration: style.getPropertyValue('--legend-release-duration'),
          easing: style.getPropertyValue('--legend-release-easing'),
        }
      },
    }),
    styles,
  )
