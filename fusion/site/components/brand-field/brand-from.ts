import { formatColor, parseColor } from '@fusion.dev/helix-core'

/** A hex with the same red, green, and blue, which is a gray. */
const isGray = (hex: string): boolean => /^#([\da-f]{2})\1\1$/i.test(hex)

/**
 * The color a value names, as a six-digit hex, or `undefined` for what is not
 * a color yet.
 *
 * **A whole hex as typed**, with or without its `#`: the picker's model is
 * hue, saturation, and brightness in whole numbers, and a trip through it moved
 * `#123abc` to `#133abd`.
 */
const hexOf = (value: string): string | undefined => {
  const typed = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value)?.[1]?.toLowerCase()
  if (typed) {
    return `#${typed.length === 3 ? [...typed].map((one) => one + one).join('') : typed}`
  }
  const read = parseColor(value)
  return read ? formatColor(read, 'hex', false) : undefined
}

/**
 * The brand a value names: empty for no brand, and `undefined` for what is not
 * a color yet, which changes nothing.
 *
 * **A gray is no brand**, so black, white, and the grays leave the page in ink.
 * Set as a brand, a gray turned the page a mid gray.
 */
export const brandFrom = (value: string): string | undefined => {
  if (value.trim() === '') {
    return ''
  }
  const hex = hexOf(value.trim())
  return hex && isGray(hex) ? '' : hex
}
