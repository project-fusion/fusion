import type { TokenColor } from '../../controllers/token-color-controller/token-color-controller.js'
import type { ColorBytes } from '../read-color/read-color.js'

/** The colors the ribbon is drawn and composited in, as channels in `0..1`. */
export interface StrandsPalette {
  /** Most strands. */
  glow: TokenColor
  /** The page the light is added to. */
  ground: TokenColor
  /** Whether the ground is light, which turns added light into ink. */
  light: boolean
  /** The hottest strands, and on a light page the ink everything darkens toward. */
  peak: TokenColor
  /** A minority of strands, for depth. */
  tint: TokenColor
  /**
   * The level a light page's ink is drawn at, where it is not the glow's own
   * brightness: the ink theme's, whose glow is the ink itself.
   */
  shade?: number
}

/** The computed colors the canvas carries, one per stop and two for the peak. */
export type StrandsPaletteStyle = Pick<
  CSSStyleDeclaration,
  'caretColor' | 'color' | 'columnRuleColor' | 'outlineColor' | 'textDecorationColor'
>

/** The default theme's dark page, ink on black, which is drawn until a read. */
export const RESTING_PALETTE: StrandsPalette = {
  glow: [0.88, 0.88, 0.88],
  ground: [0, 0, 0],
  light: false,
  peak: [1, 1, 1],
  tint: [0.6, 0.6, 0.6],
}

/**
 * **The light the ink theme's ribbon carries on a light page.** Its glow is
 * the ink itself, near black, and a light page draws a strand by how much light
 * it carries, so the ribbon carried almost none: the darkest strand measured
 * #d1d1d1 on white, 1.53:1, where the same theme reached 8.33 in dark, in round
 * 19. The owner asked on December 9, 2026 for the no-brand light ribbon to be
 * drawn deeper. A gray glow is what no brand draws, so it carries this light,
 * and its ink stays its own, near black.
 */
export const LIGHT_INK_ENERGY = { glow: 0.6, tint: 0.4 }

/** A gray, which no brand draws: the ink theme's glow. */
const gray = (color: TokenColor): boolean => Math.max(...color) - Math.min(...color) < 0.03

/**
 * The palette, from the colors the canvas's stylesheet resolved for it.
 *
 * **Carried on color properties of the canvas, which a canvas never paints**,
 * the way `Aura` carries its ramp: a custom property is handed back as the
 * text that was written, and a color property is resolved by the engine first.
 * Read there, each color takes the `--strands-*` hook a page wrote anywhere
 * above the element, and the token otherwise:
 *
 * - `color`: `--strands-glow`, or `primary`.
 * - `text-decoration-color`: `--strands-tint`, or `accent`.
 * - `outline-color`: `--strands-ground`, or the background.
 * - `caret-color` and `column-rule-color`: `--strands-peak`, or the dark and
 *   the light page's own peak.
 *
 * **The ground says which way the page runs**, read from its luminance rather
 * than asked of the color mode, which is a private token this tier may not
 * reach for. A dark page adds light toward a bright peak; a light page darkens
 * toward a deep one, because light added to near-white is invisible.
 *
 * @param style The canvas's computed style.
 * @param read Turns a resolved color into bytes, `undefined` where it cannot.
 */
export const paletteOf = (
  style: StrandsPaletteStyle,
  read: (value: string) => ColorBytes | undefined,
): StrandsPalette => {
  const channels = (value: string, fallback: TokenColor): TokenColor => {
    const bytes = read(value)
    return bytes ? [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255] : [...fallback]
  }
  const ground = channels(style.outlineColor, RESTING_PALETTE.ground)
  const light = ground[0] * 0.2126 + ground[1] * 0.7152 + ground[2] * 0.0722 > 0.5
  const glow = channels(style.color, RESTING_PALETTE.glow)
  const tint = channels(style.textDecorationColor, RESTING_PALETTE.tint)
  const peak = light
    ? channels(style.columnRuleColor, [0.02, 0.02, 0.02])
    : channels(style.caretColor, RESTING_PALETTE.peak)
  if (light && gray(glow) && Math.max(...glow) < 0.5) {
    const { glow: lit, tint: dim } = LIGHT_INK_ENERGY
    return {
      glow: [lit, lit, lit],
      ground,
      light,
      peak,
      shade: Math.max(...glow),
      tint: gray(tint) ? [dim, dim, dim] : tint,
    }
  }
  return { glow, ground, light, peak, tint }
}
