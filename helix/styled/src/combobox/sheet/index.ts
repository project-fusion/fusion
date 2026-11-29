/*
 * Opening a combobox's list as a sheet: `@fusion.dev/helix/combobox/sheet`.
 *
 * Its own entry, so a combobox whose list always opens as a popover carries
 * none of it. Importing it gives every combobox what `presentation` turns on,
 * and the stylesheets that draw the backdrop, the grip, and the panel above
 * the on-screen keyboard, which a combobox adopts while its `presentation` is
 * not `popover`.
 */
import { sheetCombobox } from '@fusion.dev/helix-headless/combobox/sheet'
import { styles as sheetStyles } from '../../shared/sheet/sheet.css.js'
import { HelixCombobox } from '../root/combobox-root.js'
import { styles } from './combobox-sheet.css.js'

sheetCombobox(HelixCombobox, [sheetStyles, styles])

export { sheetCombobox } from '@fusion.dev/helix-headless/combobox/sheet'
