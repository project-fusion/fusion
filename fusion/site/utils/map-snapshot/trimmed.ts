/** What of a picture is kept, in the picture's own pixels. */
export interface Trim {
  /** The left edge of what is seen of it. */
  from: number
  /** The shortest hairline and the smallest patch of ground kept, corner to corner. */
  least: number
  /** The right edge of what is seen of it. */
  to: number
}

/** The box around one shape: an `M` to a point, and an `l` for each step from it. */
const boxOf = (shape: string): { left: number; right: number; size: number } => {
  let [x, y] = [0, 0]
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const [, across, down] of shape.matchAll(/[Ml](-?\d+) (-?\d+)/g)) {
    x += Number(across)
    y += Number(down)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { left, right, size: Math.hypot(right - left, bottom - top) }
}

/**
 * A snapshot's picture without what a page does not need of it, since the
 * hero sends one for each layout with every request.
 *
 * **What is out of sight at one side.** `mapSnapshot` draws its camera's
 * center in the middle of the picture, so one that must reach 1,280 pixels
 * to the left draws as many to the right, and a page that shows 720 of them
 * sends the rest for nothing. The picture keeps its size, so its camera stays
 * where it was.
 *
 * **And what is too small to miss**: the driveways and the hedges, which are
 * most of its weight. A road wider than a pixel is kept however short, since
 * tiles cut a highway into pieces and a missing one is a gap in it.
 */
export const trimmed = (picture: string, { from, least, to }: Trim): string =>
  picture.replace(
    /(<path style="([^"]*)" d=")([^"]*)/g,
    (_, open: string, style: string, drawn: string) => {
      const road = Number(style.match(/stroke-width:([\d.]+)/)?.[1] ?? 0) >= 1
      return (
        open +
        (drawn.match(/M[^M]*/g) ?? [])
          .filter((shape) => {
            const { left, right, size } = boxOf(shape)
            return right >= from && left <= to && (road || size >= least)
          })
          .join('')
      )
    },
  )
