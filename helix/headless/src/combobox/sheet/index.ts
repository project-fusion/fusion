/*
 * Opening a combobox's list as a sheet:
 * `@fusion.dev/helix-headless/combobox/sheet`.
 *
 * Its own entry, so a combobox whose list always opens as a popover carries
 * none of it. Importing it gives every combobox of this tier what
 * `presentation` turns on.
 */
import { HelixHeadlessCombobox } from '../root/combobox-root.js'
import { sheetCombobox } from './combobox-sheet.js'

sheetCombobox(HelixHeadlessCombobox)

export { sheetCombobox } from './combobox-sheet.js'
