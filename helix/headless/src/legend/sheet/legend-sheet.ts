import { presentAsSheet } from '@fusion.dev/helix-core'
import type { CSSResult } from 'lit'
import { startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessLegend } from '../root/legend-root.js'

/** The panel "+N more" opens, which the legend keeps to itself. */
const surfaceOf = (legend: HelixHeadlessLegend): HTMLElement | null =>
  (legend as unknown as { partNamed(name: string): HTMLElement | null }).partNamed('more-panel')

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
        legend.hideList()
        return !legend.listShown
      },
      moved: (backdrop, progress) => backdrop.style.setProperty('--legend-drag-progress', progress),
      open: () => legend.listShown,
      presentation: () => legend.presentation,
      start: (target, event) => startsSwipe(target, event.pointerType, 'y', surfaceOf(legend)),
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
