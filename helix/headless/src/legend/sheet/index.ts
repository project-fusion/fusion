/*
 * Opening a legend's "+N more" panel as a sheet:
 * `@fusion.dev/helix-headless/legend/sheet`.
 *
 * Its own entry, so a legend whose panel always opens as a popover carries
 * none of it. Importing it gives every legend of this tier what
 * `presentation` turns on.
 */
import { HelixHeadlessLegend } from '../root/legend-root.js'
import { sheetLegend } from './legend-sheet.js'

sheetLegend(HelixHeadlessLegend)

export { sheetLegend } from './legend-sheet.js'
