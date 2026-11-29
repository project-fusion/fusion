/*
 * Opening a menu as a sheet: `@fusion.dev/helix/menu/sheet`.
 *
 * Its own entry, so a menu that always opens as a popover carries none of it.
 * Importing it gives every menu what `presentation` turns on, and the sheet
 * that draws the scrim, the grip, and the surface pinned to the bottom edge,
 * which a menu adopts while its `presentation` is not `popover`.
 */
import { sheetMenu } from '@fusion.dev/helix-headless/menu/sheet'
import { HelixMenu } from '../root/menu-root.js'
import { styles } from './menu-sheet.css.js'

sheetMenu(HelixMenu, styles)

export { MenuSheetController, sheetMenu } from '@fusion.dev/helix-headless/menu/sheet'
