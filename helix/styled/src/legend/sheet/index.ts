/*
 * Opening a legend's "+N more" panel as a sheet: `@fusion.dev/helix/legend/sheet`.
 *
 * Its own entry, so a legend whose panel always opens as a popover carries
 * none of it. Importing it gives every legend what `presentation` turns on,
 * and the stylesheets that draw the backdrop, the grip, and the panel pinned
 * to the bottom edge, which a legend adopts while its `presentation` is not
 * `popover`.
 */
import { sheetLegend } from '@fusion.dev/helix-headless/legend/sheet'
import { styles as sheetStyles } from '../../shared/sheet/sheet.css.js'
import { HelixLegend } from '../root/legend-root.js'
import { styles } from './legend-sheet.css.js'

sheetLegend(HelixLegend, [sheetStyles, styles])

export { sheetLegend } from '@fusion.dev/helix-headless/legend/sheet'
