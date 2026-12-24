/** The canvas that turns a color into bytes, made on the first one asked for. */
let context: CanvasRenderingContext2D | null | undefined

/**
 * Any CSS color as red, green, blue, and alpha, each from 0 to 255, or
 * `undefined` where there is no canvas. Read off a canvas, which takes every
 * color syntax a browser does.
 */
export const bytesOf = (value: string): number[] | undefined => {
  context ??= document.createElement('canvas').getContext?.('2d', { willReadFrequently: true })
  if (!context) {
    return undefined
  }
  context.clearRect(0, 0, 1, 1)
  context.fillStyle = '#000'
  context.fillStyle = value
  context.fillRect(0, 0, 1, 1)
  return [...context.getImageData(0, 0, 1, 1).data]
}

/** The WCAG relative luminance of three bytes. */
const luminance = (bytes: readonly number[]): number => {
  const [red = 0, green = 0, blue = 0] = bytes.map((byte) => {
    const channel = byte / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** The contrast of two colors, as three bytes each, from 1 to 21. */
export const contrastOf = (one: readonly number[], other: readonly number[]): number => {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number]
  return (high + 0.05) / (low + 0.05)
}
