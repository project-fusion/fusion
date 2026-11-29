/*
 * Opening a menu as a sheet: `@fusion.dev/helix-headless/menu/sheet`.
 *
 * Its own entry, so a menu that always opens as a popover carries none of it.
 * Importing it gives every menu of this tier what `presentation` turns on.
 */
import { HelixHeadlessMenu } from '../root/menu-root.js'
import { sheetMenu } from './menu-sheet.js'

sheetMenu(HelixHeadlessMenu)

export { MenuSheetController, sheetMenu } from './menu-sheet.js'
