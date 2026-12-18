import { customElement } from '@fusion.dev/helix-core'
import { HelixHeadlessCommand } from '@fusion.dev/helix-headless/command'
import type { CSSResultGroup, PropertyValues } from 'lit'
import { property } from 'lit/decorators.js'
import '../../dialog/index.js'
import '../../listbox/index.js'
import '../../option/index.js'
import { styles as liveStyles } from '../../shared/live/live.css.js'
import { styles } from './command-root.css.js'

/**
 * @summary A command palette: a list of commands that opens from anywhere on the page and filters as you type.
 *
 * @description
 * The palette is a dialog holding a filterable listbox. This tier sets where
 * the dialog sits and how the list looks inside it. The dialog opens near the
 * top of the window, so the text field stays in place while the list grows and
 * shrinks as you type.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @use Commands you find by typing, opened from anywhere on the page with a shortcut.
 * @instead menu - Commands that open from one trigger, such as a row's More button.
 * @instead combobox - One value for a form, found by typing.
 * @instead find - Words to find in the content on the page.
 * @anatomy dialog-surface
 * @anatomy listbox-search-field
 * @anatomy listbox-items
 * @anatomy footer?
 * @practice Import Command alone for commands written as options. - The palette registers Option itself, since it draws the controls on screen as options.
 * @practice {controls} Set `controls` to find any control on screen. - Every labeled Helix control puts itself on the page's list, and the palette lists the ones you can reach once you type.
 * @documentation https://fusion.dev/design/components/command
 *
 * @cssproperty --command-list-size - How tall the list grows before it scrolls.
 * @cssproperty --command-radius - The corners of the palette's panel. Defaults to the dialog's.
 * @cssproperty --command-scrim - The shade behind the palette. Defaults to the dialog's overlay, lighter in light mode.
 * @cssproperty --command-size - How wide the palette is. Defaults to `40rem`.
 *
 * @layer floating
 */
@customElement('helix-command')
export class HelixCommand extends HelixHeadlessCommand {
  static override tier = 'helix-'

  /**
   * The panel's surface: `frosted` or `glass`, as on `Dialog`, which the
   * palette opens in and hands the value to.
   *
   * Absent is the opaque overlay surface. `glass` is the page's translucent
   * ground over the theme's blur, and `frosted` the same pair turned up, so a
   * page whose panels are frosted has a palette that matches. Its strength is
   * the theme's, as on `Popover`, `Menu` and `Drawer`.
   *
   * **No `transparent`, deliberately.** A palette over arbitrary page content
   * is only readable because it has a ground.
   *
   * `clear` is for controls over a photo or a video: the most see-through
   * ground, over a dim that keeps a light icon at 3:1 over a white picture,
   * with light ink. It holds text, so given `clear` it draws `glass`,
   * and a development build says so.
   */
  @property({ reflect: true })
  material?: 'clear' | 'frosted' | 'glass'

  static override styles: CSSResultGroup = [liveStyles, styles]

  /** The dialog the material was last handed to, so a dialog drawn anew gets it too. */
  private materialDialog: HTMLElement | undefined

  protected override updated(changed: PropertyValues): void {
    super.updated?.(changed)
    // The dialog is rendered by the headless tier, which knows no material, so
    // the value is handed to it here.
    const dialog = this.renderRoot.querySelector<HTMLElement & { material?: string }>(
      'helix-dialog',
    )
    if (!dialog) {
      return
    }
    const fresh = dialog !== this.materialDialog
    this.materialDialog = dialog
    /* **Only a material the author named or changed is handed over.** An unset
       palette leaves the dialog alone, so the dialog keeps the theme's
       `--helix-material-default` its own controller wrote: removing it on every
       update dropped a Glass theme's palette to solid, and the controller then
       read the removal as the author's and stopped reading the theme. */
    const authored = changed.has('material') || (fresh && this.material !== undefined)
    if (!authored || dialog.material === this.material) {
      return
    }
    if (this.material === undefined) {
      dialog.removeAttribute('material')
    } else {
      dialog.material = this.material
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-command': HelixCommand
  }
}
