/**
 * The theme a reader derived for themselves, kept across pages and reloads.
 */

import { INITIAL, SITE_ACCENT, SITE_BRAND } from '@/utils/theme-defaults/theme-defaults'

/** Where the reader's derived theme is kept. */
export const SITE_THEME_KEY = 'fusion-site-theme'

/**
 * The `<style>` element the theme is written into, one per document.
 *
 * **A stylesheet, so the theme follows the mode by itself.** It held one mode's
 * colors as inline properties on the root, and nothing but the landing page
 * re-derived them when the mode changed: measured on Cortex with a theme kept,
 * the site's mode went to dark and every token stayed on its light value, the
 * graph and the page with it. The engine's two-mode block writes each color as
 * a `light-dark()` pair, the way the shipped stylesheet writes its own, so the
 * mode the root is in picks the half on every page.
 */
export const THEME_STYLE_ID = 'site-theme'

/**
 * Where the theme's block is declared: on the root, while it is marked.
 *
 * **Two classes of specificity, which is what lets it win.** The shipped tokens
 * are declared under `:root` and under `[data-helix-theme]`, one class each, so
 * a block under `:root` alone would win or lose by where its `<style>` lands in the
 * document.
 */
export const THEME_SELECTOR = ':root[data-helix-theme]'

/** The flag that turns the token layer's own declarations back on. */
export const THEME_FLAG = 'helixTheme'

/** What a reader set, which is what the controls need back. */
export interface ThemeSettings {
  accentHue: number
  /** The brand a reader picked, as a color, and empty until they pick one. */
  brand: string
  chromaScale: number
  density: number
  radius: number
}

/** What the engine made of it, which is what the page needs back. */
export interface StoredTheme {
  /**
   * What the page is painted with: the engine's block for both modes, under
   * `THEME_SELECTOR`, where there is a brand, and `plainCss` where there is none.
   */
  css: string
  settings: ThemeSettings
  /**
   * What shape the record is in, and which engine wrote it.
   */
  version: 4
}

/**
 * The only version this build will read back.
 *
 * **2 since Helix 0.141.0, the release that made ink the default.** That
 * release gave each fill its own label token, `foreground-on-primary` among
 * them, and a theme saved before it has none. Restored, its old colors stood
 * beside the stylesheet's new labels: in dark mode the home page's "Coming
 * soon" tag came out white on white. A theme saved before is now left unread,
 * and the page draws in its own palette until the reader picks again.
 *
 * **3 since the theme holds both modes.** A theme saved as 2 holds one mode's
 * colors, which is the record that left the page in that mode whatever the site
 * was set to, so it is left unread the same way.
 *
 * **4 since a control changes only what it names.** The panel opened with the
 * site's blue set as the brand, so a theme saved as 3 after moving Corner radius
 * alone holds a whole blue palette nobody picked. `upgraded` takes those colors
 * out. Every other 3 is kept as it is.
 */
export const THEME_VERSION = 4

/** The site as it ships, which is what a reset goes back to. */
export const SHIPPED: ThemeSettings = {
  accentHue: INITIAL.accentHue,
  brand: '',
  chromaScale: INITIAL.chromaScale,
  density: INITIAL.density,
  radius: INITIAL.radius,
}

/** Whether these settings differ from the site as it ships. */
export const isChanged = (settings: ThemeSettings): boolean =>
  settings.brand !== SHIPPED.brand ||
  settings.chromaScale !== SHIPPED.chromaScale ||
  settings.radius !== SHIPPED.radius

/**
 * What the page is painted with while no brand is picked: the seeds the moved
 * controls name, and nothing else.
 *
 * **Seeds, and no engine.** The stylesheet derives the radii from one seed and
 * the chart colors from another, so a control that names one of them writes
 * that one and every other token stays the page's own. Corner radius writes no
 * color. Saturation writes the chart colors' strength and the accent, which is
 * the only color the site has besides its status colors; actions and text are
 * ink, and have none to lose.
 *
 * **Under `:root:root`**, which outweighs the site's own `:root` wherever this
 * lands in the document, and leaves `data-helix-theme` off: that mark declares
 * the shipped tokens again, under a brand's.
 */
export const plainCss = (settings: ThemeSettings): string => {
  const scale = settings.chromaScale / 100
  const { chroma, hue, lightness } = SITE_ACCENT
  const seeds = [
    ...(settings.radius === SHIPPED.radius
      ? []
      : [`--helix-seed-radii: ${settings.radius / 100}rem;`]),
    ...(settings.chromaScale === SHIPPED.chromaScale
      ? []
      : [
          `--helix-seed-accent: oklch(${lightness} ${Number((chroma * scale).toFixed(4))} ${hue});`,
          `--helix-seed-chroma-scale: ${scale};`,
        ]),
  ]
  return seeds.length > 0 ? `:root:root { ${seeds.join(' ')} }` : ''
}

/**
 * A theme saved as 3, read as a 4.
 *
 * **The starting blue with a moved radius and full saturation is a radius and
 * nothing else.** That is what the panel wrote when Corner radius was the only
 * control moved. A reader who picked that same blue and moved the radius saved
 * the same record, which nothing in it tells apart, and gets the radius alone.
 */
export const upgraded = ({ css, settings }: Pick<StoredTheme, 'css' | 'settings'>): StoredTheme => {
  const unpicked =
    settings.brand === SITE_BRAND &&
    settings.chromaScale === SHIPPED.chromaScale &&
    settings.radius !== SHIPPED.radius
  /* An empty brand saved as 3 was the engine's ink, which is no longer how the
     page is drawn without one. */
  if (!unpicked && settings.brand) {
    return { css, settings, version: THEME_VERSION }
  }
  const plain = { ...settings, brand: '' }
  return { css: plainCss(plain), settings: plain, version: THEME_VERSION }
}

/**
 * Reads the stored theme, or nothing.
 *
 * Wrapped, because storage throws rather than returning null in a private
 * window and a theme is not worth a blank page, and because what is in there is
 * a string a reader could have edited.
 */
export const readSiteTheme = (): StoredTheme | null => {
  try {
    const raw = window.localStorage.getItem(SITE_THEME_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Omit<StoredTheme, 'version'> & { version: number }
    if (typeof parsed?.css !== 'string' || !parsed.settings) {
      return null
    }
    if (parsed.version === 3) {
      return upgraded(parsed)
    }
    return parsed.version === THEME_VERSION ? (parsed as StoredTheme) : null
  } catch {
    return null
  }
}

/** Writes it, and says nothing if it cannot. */
export const writeSiteTheme = (theme: Omit<StoredTheme, 'version'>): void => {
  try {
    window.localStorage.setItem(
      SITE_THEME_KEY,
      JSON.stringify({ ...theme, version: THEME_VERSION }),
    )
  } catch {
    // A private window, or a quota. The page is themed either way for this
    // visit; only the next one loses it.
  }
}

/**
 * Tells what watches the root's mode that the palette under it changed.
 *
 * **The aura resolves `--helix-color-primary` through a controller that
 * observes the root with `attributeFilter: ['data-color-mode']` and nothing
 * else**, so a palette written or removed without touching that attribute
 * tells it nothing: a reset put every other surface back and left the aura
 * painted in the reader's brand. Writing the same value is enough, since the
 * mutation record is what the controller wants.
 *
 * **Set and removed where there is none**, because absent means "follow the
 * operating system", and leaving one behind would pin the mode for a reader
 * who never chose one. Both records are taken in one task, and the controller
 * reads the root after it, with the attribute gone.
 */
const nudgeMode = (root: HTMLElement): void => {
  const mode = root.getAttribute('data-color-mode')
  if (mode !== null) {
    root.setAttribute('data-color-mode', mode)
    return
  }
  root.setAttribute('data-color-mode', 'light')
  root.removeAttribute('data-color-mode')
}

/**
 * Writes the theme onto the page: the block into its `<style>`, and the mark
 * onto the root where there is a brand.
 *
 * **The root is the only element the palette is painted onto**, and the page's
 * scope inherits it, as do the aura and the wordmark, which sit outside any
 * scope a page can set. So clearing the root clears the page. Keep it the only
 * one: a second copy on the scope once outlived a reset, and the hero stayed in
 * the reader's color while every control said it had gone.
 */
export const paintSiteTheme = (css: string, brand: string): void => {
  const root = document.documentElement
  let sheet = document.getElementById(THEME_STYLE_ID)
  if (!sheet) {
    sheet = document.createElement('style')
    sheet.id = THEME_STYLE_ID
    document.head.append(sheet)
  }
  sheet.textContent = css
  /* Marked for a brand alone. Without one the shipped tokens stand, and the
     mark would declare them again over the site's own. */
  if (brand) {
    root.dataset[THEME_FLAG] = ''
  } else {
    delete root.dataset[THEME_FLAG]
  }
  nudgeMode(root)
}

/** Takes the theme off the page. */
const clearSiteThemeFromRoot = (): void => {
  const root = document.documentElement
  document.getElementById(THEME_STYLE_ID)?.remove()
  delete root.dataset[THEME_FLAG]
  nudgeMode(root)
}

/** Forgets it entirely: off the page, and out of storage. */
export const forgetSiteTheme = (): void => {
  clearSiteThemeFromRoot()
  try {
    window.localStorage.removeItem(SITE_THEME_KEY)
  } catch {
    // Nothing was stored if storage is unavailable.
  }
}
