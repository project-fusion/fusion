import { presentAsSheet } from '@fusion.dev/helix-core'
import type { CSSResult } from 'lit'
import { listAt, startsSwipe } from '../../drawer/swipe-start.js'
import type { HelixHeadlessGraph } from '../root/graph-root.js'

/** What of the frame the sheet reads, which the frame keeps to itself rather than publish for one entry. */
interface Held {
  closeLegend(): void
  legendOpen: boolean
  partNamed(name: string): HTMLElement | null
}

const held = (graph: HelixHeadlessGraph): Held => graph as unknown as Held

/** The panel the legend's "+N more" opens. */
const surfaceOf = (graph: HelixHeadlessGraph): HTMLElement | null =>
  held(graph).partNamed('more-panel')

/**
 * Gives every graph frame of a class what `legend-presentation` turns on: the
 * panel its legend's "+N more" opens is a sheet from the bottom of the window,
 * over a backdrop, which a touch or a pen drags down to close.
 * `SheetController` in core holds the sheet; this says what of the frame it
 * reads.
 *
 * **Its own entry**, `@fusion.dev/helix-headless/graph/legend-sheet`, so a
 * frame whose legend panel always opens as a popover carries none of this.
 * The headless entry calls it for `HelixHeadlessGraph`, and the styled one for
 * `HelixGraph`, with the stylesheets that draw the sheet.
 */
export const sheetGraphLegend = (
  element: typeof HelixHeadlessGraph,
  styles: readonly CSSResult[] = [],
): void =>
  presentAsSheet(
    element,
    (graph) => ({
      close: () => {
        held(graph).closeLegend()
        return !held(graph).legendOpen
      },
      moved: (backdrop, progress) =>
        backdrop.style.setProperty('--graph-legend-drag-progress', progress),
      open: () => held(graph).legendOpen,
      presentation: () => graph.legendPresentation,
      /* The entries scroll where the panel holds more of them than fit, and a
         drag on them there scrolls. */
      start: (target, event) =>
        startsSwipe(target, event.pointerType) &&
        listAt(event.composedPath(), 'y', surfaceOf(graph)) === undefined,
      surface: () => surfaceOf(graph),
      timing: () => {
        const style = getComputedStyle(graph)
        return {
          duration: style.getPropertyValue('--graph-legend-release-duration'),
          easing: style.getPropertyValue('--graph-legend-release-easing'),
        }
      },
    }),
    styles,
  )
