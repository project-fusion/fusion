import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** The materials a floating surface takes from its theme, as its own `material` names them. */
const MATERIALS = new Set(['clear', 'frosted', 'glass'])

/** The custom property a theme sets, once, for every floating surface that names no material of its own. */
export const MATERIAL_DEFAULT_PROPERTY = '--helix-material-default'

/** A floating surface: an element with a `material` and, for most, an `open`. */
type Surface = ReactiveControllerHost &
  HTMLElement & { material?: string | undefined; open?: boolean }

/**
 * **A theme's material for every floating surface that names none** (the
 * owner, December 17, 2026: a dialog the workbench forgot to hand its Glass
 * theme's material drew solid). A theme sets `--helix-material-default` to
 * `glass`, `frosted` or `clear` once, at its root, and each Dialog, Drawer,
 * Menu, Popover and Tooltip without a `material` of its own takes it.
 *
 * **Read, and written to `material`, so nothing else changes.** Every rule
 * that draws a material, in the family's own sheet and in the tokens' token
 * sets, matches the reflected attribute, so a surface that took the theme's
 * material is drawn exactly as one given it by hand. A custom property is
 * inherited through the document's tree, so a dialog in the top layer reads
 * the value of the place it was written, as it reads every token.
 *
 * **When it connects and each time it opens**, so a theme changed while the
 * page is open is the material of the next menu or dialog, and a closed
 * surface costs no style read.
 *
 * **The author's word wins.** A `material` set before the first read, or set
 * to anything other than what this last wrote, is the author's, and this
 * leaves the surface alone from then on. A value this wrote goes again when
 * the theme stops naming one.
 *
 * **Client only.** A server has no computed style, so it renders the surface
 * with the material it was given, and the browser takes the theme's on
 * connecting, before a closed surface is ever seen.
 */
export class MaterialDefaultController implements ReactiveController {
  /** What this last wrote to `material`, so a different value is known to be the author's. */
  private written: string | undefined

  /** Whether the author named a material, after which this reads nothing. */
  private authored = false

  /** Whether the host was open at the last update, so an opening is caught once. */
  private wasOpen = false

  constructor(private readonly host: Surface) {
    host.addController(this)
  }

  hostConnected(): void {
    this.read()
  }

  hostUpdate(): void {
    const open = this.host.open === true
    if (open && !this.wasOpen) {
      this.read()
    }
    this.wasOpen = open
  }

  /** The theme's material for this surface, written where the author named none. */
  private read(): void {
    const host = this.host
    if (this.authored) {
      return
    }
    if (host.material !== this.written) {
      /* A value this did not write is the author's. */
      this.authored = true
      return
    }
    if (typeof getComputedStyle !== 'function' || !host.isConnected) {
      return
    }
    const value = getComputedStyle(host).getPropertyValue(MATERIAL_DEFAULT_PROPERTY).trim()
    const next = MATERIALS.has(value) ? value : undefined
    if (next === host.material) {
      return
    }
    this.written = next
    host.material = next
  }
}
