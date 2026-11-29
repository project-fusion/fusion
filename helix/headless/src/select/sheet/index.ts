/*
 * Opening a select's list as a sheet: `@fusion.dev/helix-headless/select/sheet`.
 *
 * Its own entry, so a select whose list always opens as a popover carries none
 * of it. Importing it gives every select of this tier what `presentation`
 * turns on.
 */
import { HelixHeadlessSelect } from '../root/select-root.js'
import { sheetSelect } from './select-sheet.js'

sheetSelect(HelixHeadlessSelect)

export { sheetSelect } from './select-sheet.js'
