/*
 * Opening a graph frame's legend panel as a sheet:
 * `@fusion.dev/helix/graph/legend-sheet`.
 *
 * Its own entry, so a frame whose legend panel always opens as a popover
 * carries none of it. Importing it gives every frame what
 * `legend-presentation` turns on, and the stylesheets that draw the backdrop,
 * the grip, and the panel pinned to the bottom edge.
 */
import { sheetGraphLegend } from '@fusion.dev/helix-headless/graph/legend-sheet'
import { styles as sheetStyles } from '../../shared/sheet/sheet.css.js'
import { HelixGraph } from '../root/graph-root.js'
import { styles } from './graph-legend-sheet.css.js'

sheetGraphLegend(HelixGraph, [sheetStyles, styles])

export { sheetGraphLegend } from '@fusion.dev/helix-headless/graph/legend-sheet'
