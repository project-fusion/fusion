/*
 * Opening a graph frame's legend panel as a sheet:
 * `@fusion.dev/helix-headless/graph/legend-sheet`.
 *
 * Its own entry, so a frame whose legend panel always opens as a popover
 * carries none of it. Importing it gives every frame of this tier what
 * `legend-presentation` turns on.
 */
import { HelixHeadlessGraph } from '../root/graph-root.js'
import { sheetGraphLegend } from './graph-legend-sheet.js'

sheetGraphLegend(HelixHeadlessGraph)

export { sheetGraphLegend } from './graph-legend-sheet.js'
