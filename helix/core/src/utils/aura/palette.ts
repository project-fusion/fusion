import type { TokenColor } from '../../controllers/token-color-controller/token-color-controller.js'
import type { ColorBytes } from '../read-color/read-color.js'

/** The four ramp stops a shape is drawn through, as channels in `0..1`. */
export interface AuraPalette {
  glow: TokenColor
  ground: TokenColor
  haze: TokenColor
  peak: TokenColor
}

/** The computed colors the canvas carries, one per stop and two for the peak. */
export type PaletteStyle = Pick<
  CSSStyleDeclaration,
  'caretColor' | 'color' | 'columnRuleColor' | 'outlineColor' | 'textDecorationColor'
>

/** The default theme's dark page, ink on black, which is drawn until a read. */
export const RESTING_PALETTE: AuraPalette = {
  glow: [0.88, 0.88, 0.88],
  ground: [0, 0, 0],
  haze: [0.16, 0.16, 0.16],
  peak: [1, 1, 1],
}

/**
 * **The ink theme's sheen on a light page, a step deeper.** Its stops are the
 * palest steps of the ink, and the peak, a third of the ink in its wash,
 * measured #bababa on white, 1.94:1, where the same theme reached 19.77 in
 * dark, in round 19. The owner asked on December 9, 2026 for the no-brand
 * light field to be drawn deeper. A gray glow is what no brand draws, so its
 * stops take these levels, and still read as a sheen rather than an ink.
 */
export const LIGHT_INK_SHEEN = { glow: 0.78, haze: 0.88, peak: 0.38 }

/** A gray, which no brand draws: the ink theme's glow. */
const gray = (color: TokenColor): boolean => Math.max(...color) - Math.min(...color) < 0.03

/**
 * The ramp, from the colors the canvas's stylesheet resolved for it.
 *
 * **Carried on color properties of the canvas, which a canvas never paints**,
 * because a custom property is handed back as the text that was written and a
 * color property is resolved by the engine first. Read there, each stop takes
 * the `--aura-*` hook a page wrote anywhere above the aura, and the token
 * otherwise, the same way the fallback gradient on the host does:
 *
 * - `color`: `--aura-glow`, or `primary`.
 * - `text-decoration-color`: `--aura-haze`, or `primary-subtle`.
 * - `outline-color`: `--aura-ground`, or the background.
 * - `column-rule-color` and `caret-color`: `--aura-peak`, or the light and the
 *   dark page's own peak.
 *
 * **Light pages peak on the pressed `primary-active` and dark ones on the
 * foreground**, and the ground is what says which: mixing a saturated hue
 * toward near-black takes the chroma out of exactly the pixels carrying the
 * most of it. Read from the ground's own luminance rather than asked of the
 * color mode, which is a private token this tier may not reach for. A page
 * that sets `--aura-peak` sets both, so its peak is used either way.
 *
 * @param style The canvas's computed style.
 * @param read Turns a resolved color into bytes, `undefined` where it cannot.
 */
export const paletteOf = (
  style: PaletteStyle,
  read: (value: string) => ColorBytes | undefined,
): AuraPalette => {
  const channels = (value: string, fallback: TokenColor): TokenColor => {
    const bytes = read(value)
    return bytes ? [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255] : [...fallback]
  }
  const ground = channels(style.outlineColor, RESTING_PALETTE.ground)
  const light = ground[0] * 0.2126 + ground[1] * 0.7152 + ground[2] * 0.0722 > 0.5
  const glow = channels(style.color, RESTING_PALETTE.glow)
  const haze = channels(style.textDecorationColor, RESTING_PALETTE.haze)
  const peak = light
    ? channels(style.columnRuleColor, [0.02, 0.02, 0.02])
    : channels(style.caretColor, RESTING_PALETTE.peak)
  if (light && gray(glow) && gray(peak)) {
    const deeper = (color: TokenColor, level: number): TokenColor =>
      color.map((channel) => Math.min(channel, level)) as TokenColor
    return {
      glow: deeper(glow, LIGHT_INK_SHEEN.glow),
      ground,
      haze: deeper(haze, LIGHT_INK_SHEEN.haze),
      peak: deeper(peak, LIGHT_INK_SHEEN.peak),
    }
  }
  return { glow, ground, haze, peak }
}
