/**
 * A `color-mix()` whose share is worked out, which `mix()` cannot write, as
 * it takes a number alone.
 */

import { mix } from './color.js'
import type { Value } from './form.js'
import { relativeLightness } from './relative-lightness.js'
import type { Resolution } from './resolved.js'

/** Each space a mix is made in, by the words that name it. */
const SPACES: Readonly<Record<string, 'oklab' | 'srgb'>> = {
  'in oklab': 'oklab',
  'in srgb': 'srgb',
}

/** The words of a value, `in oklab` as one text or as two. */
const wordsOf = (value: Value | undefined): string => {
  if (value === undefined) {
    return ''
  }
  if ('space' in value) {
    return value.space.map(wordsOf).join(' ')
  }
  return 'text' in value ? value.text : ''
}

/**
 * **A mix at a share the element works out**,
 * `fn('color-mix', ['in', 'oklab'], [tone, token('material-inner-press-ink')], 'transparent')`,
 * as the color it comes to, which React Native draws and `color-mix()` it does
 * not. Undefined for a mix in another space, for one whose first color has no
 * share beside it, and where a color or the share has no value.
 */
export const mixedShare = (
  written: readonly Value[],
  resolve: (value: Value) => Resolution,
): string | undefined => {
  const [space, one, two] = written
  const named = SPACES[wordsOf(space)]
  if (named === undefined || one === undefined || two === undefined || !('space' in one)) {
    return undefined
  }
  const [color, share] = one.space
  if (one.space.length !== 2 || color === undefined || share === undefined) {
    return undefined
  }
  const [first, percent, second] = [color, share, two].map(resolve)
  const found = typeof percent === 'string' ? /^(-?\d*\.?\d+)%$/.exec(percent.trim()) : null
  return typeof first === 'string' && typeof second === 'string' && found !== null
    ? mix(
        first,
        Math.min(100, Math.max(0, Number(found[1]))),
        second,
        named === 'srgb' ? 'srgb' : undefined,
      )
    : undefined
}

/** A color written as a function, worked out here since React Native draws neither. */
export const WORKED: Readonly<Record<string, typeof mixedShare>> = {
  'color-mix': mixedShare,
  oklch: relativeLightness,
}
