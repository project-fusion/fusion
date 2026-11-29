/*
 * Opening a menu as a sheet: `@fusion.dev/helix/menu/sheet`.
 *
 * Its own entry, so a menu that always opens as a popover carries none of it.
 * Importing it gives every menu what `presentation` turns on, and the
 * stylesheets that draw the backdrop, the grip, and the surface pinned to the
 * bottom edge, which a menu adopts while its `presentation` is not `popover`.
 */
import { sheetMenu } from '@fusion.dev/helix-headless/menu/sheet'
import { styles as sheetStyles } from '../../shared/sheet/sheet.css.js'
import { HelixMenu } from '../root/menu-root.js'
import { styles } from './menu-sheet.css.js'

sheetMenu(HelixMenu, [sheetStyles, styles])

export { sheetMenu } from '@fusion.dev/helix-headless/menu/sheet'
