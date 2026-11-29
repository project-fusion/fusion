/*
 * Opening a select's list as a sheet: `@fusion.dev/helix/select/sheet`.
 *
 * Its own entry, so a select whose list always opens as a popover carries none
 * of it. Importing it gives every select what `presentation` turns on, and the
 * stylesheets that draw the backdrop, the grip, and the panel pinned to the
 * bottom edge, which a select adopts while its `presentation` is not
 * `popover`.
 */
import { sheetSelect } from '@fusion.dev/helix-headless/select/sheet'
import { styles as sheetStyles } from '../../shared/sheet/sheet.css.js'
import { HelixSelect } from '../root/select-root.js'
import { styles } from './select-sheet.css.js'

sheetSelect(HelixSelect, [sheetStyles, styles])

export { sheetSelect } from '@fusion.dev/helix-headless/select/sheet'
