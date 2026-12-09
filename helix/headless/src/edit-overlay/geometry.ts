/**
 * The arithmetic of the Edit Overlay: rectangles in the overlay's own
 * coordinates, from the top left of its box, in CSS pixels.
 */

/** A rectangle in the overlay's coordinates. */
export interface EditBox {
  height: number
  width: number
  x: number
  y: number
}

/** Which edge of its outline a name tag sits on. */
export type TagSide = 'bottom' | 'top'

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/** Whether a value is a rectangle with four finite numbers. */
export const isBox = (value: unknown): value is EditBox => {
  const box = value as Partial<EditBox> | null
  return (
    typeof box === 'object' &&
    box !== null &&
    finite(box.x) &&
    finite(box.y) &&
    finite(box.width) &&
    finite(box.height)
  )
}

/**
 * Reads rectangles from an attribute: JSON, an array of `{ x, y, width,
 * height }`, or the short form of four numbers to a rectangle, `x y width
 * height`, rectangles separated by commas. Anything else reads as none.
 */
export const readBoxes = (value: string | null): EditBox[] => {
  const text = value?.trim() ?? ''
  if (text === '') {
    return []
  }
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(text)
      return (Array.isArray(parsed) ? parsed : [parsed]).filter(isBox)
    } catch {
      return []
    }
  }
  return text.split(',').flatMap((one) => {
    const numbers = one.trim().split(/\s+/).map(Number)
    const [x, y, width, height] = numbers
    const box = { height, width, x, y }
    return numbers.length === 4 && isBox(box) ? [box] : []
  })
}

/** Writes rectangles in the short form `readBoxes` reads. */
export const writeBoxes = (boxes: readonly EditBox[]): string =>
  boxes.map(({ height, width, x, y }) => `${x} ${y} ${width} ${height}`).join(', ')

/** The attribute converter for a list of rectangles. */
export const boxesConverter = {
  fromAttribute: readBoxes,
  toAttribute: writeBoxes,
}

/**
 * The one rectangle around every box, or nothing for none. A heading that
 * wraps onto three lines has three line boxes and one union, which is the
 * shape its outline takes. Empty boxes, which a line break measures as, are
 * left out.
 */
export const unionOf = (boxes: readonly EditBox[]): EditBox | undefined => {
  const drawn = boxes.filter((box) => box.width > 0 || box.height > 0)
  if (drawn.length === 0) {
    return undefined
  }
  const left = Math.min(...drawn.map((box) => box.x))
  const top = Math.min(...drawn.map((box) => box.y))
  const right = Math.max(...drawn.map((box) => box.x + box.width))
  const bottom = Math.max(...drawn.map((box) => box.y + box.height))
  return { height: bottom - top, width: right - left, x: left, y: top }
}

/** The area two rectangles share, in square pixels. */
export const overlapArea = (one: EditBox, other: EditBox): number =>
  Math.max(0, Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x)) *
  Math.max(0, Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y))

/** Whether two rectangles share any area. Touching edges share none. */
export const overlaps = (one: EditBox, other: EditBox): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height

/**
 * Which edge of its outline a name tag goes on. It sits on the top edge,
 * reaching `reach` pixels above it, and moves to the bottom edge where that
 * band is crowded: where it would rise above `top`, the first line the overlay
 * shows, such as the foot of a fixed header, or where it would cover one of
 * `others`, such as the field right above.
 */
export const tagSide = (
  box: EditBox,
  others: readonly EditBox[],
  reach: number,
  top = 0,
): TagSide => {
  const band = { height: reach, width: box.width, x: box.x, y: box.y - reach }
  const crowded = band.y < top || others.some((other) => overlaps(band, other))
  return crowded ? 'bottom' : 'top'
}

/** Where a floating bar goes against a rectangle, and which side of it. */
export interface Placed {
  side: 'above' | 'below'
  x: number
  y: number
}

/**
 * Places a bar of `size` centered over `anchor`, `gap` pixels above it, or
 * below it where above would rise past `bounds`' top. Kept inside `bounds`
 * across, so a selection at the edge of the page keeps its bar on the page.
 */
export const placeBar = (
  anchor: EditBox,
  size: { height: number; width: number },
  bounds: EditBox,
  gap: number,
): Placed => {
  const above = anchor.y - gap - size.height
  const side = above >= bounds.y ? 'above' : 'below'
  const centered = anchor.x + anchor.width / 2 - size.width / 2
  const furthest = bounds.x + bounds.width - size.width
  const x = Math.max(bounds.x, Math.min(centered, furthest))
  return { side, x, y: side === 'above' ? above : anchor.y + anchor.height + gap }
}

/**
 * The line boxes of an element's text, in the coordinates of `origin`, the
 * top left corner of the overlay's box as the window measures it. A heading
 * measures as the lines its words take, so a centered title ends where its
 * longest line does. An element with no text measures as its own box.
 * Browser only.
 */
export const lineBoxesOf = (element: Element, origin = { x: 0, y: 0 }): EditBox[] => {
  const range = element.ownerDocument.createRange()
  range.selectNodeContents(element)
  const lines = [...range.getClientRects()]
  const measured = lines.some((line) => line.width > 0) ? lines : [element.getBoundingClientRect()]
  return measured.map((line) => ({
    height: line.height,
    width: line.width,
    x: line.left - origin.x,
    y: line.top - origin.y,
  }))
}

/** The boxes moved by an origin, for boxes measured in a frame placed inside the overlay. */
export const shiftBoxes = (boxes: readonly EditBox[], x: number, y: number): EditBox[] =>
  x === 0 && y === 0 ? [...boxes] : boxes.map((box) => ({ ...box, x: box.x + x, y: box.y + y }))

/** The origin the overlay an element is in gives its boxes. */
export const originOf = (element: Element): { x: number; y: number } => {
  const overlay = element.parentElement as { originX?: unknown; originY?: unknown } | null
  const x = typeof overlay?.originX === 'number' ? overlay.originX : 0
  const y = typeof overlay?.originY === 'number' ? overlay.originY : 0
  return { x, y }
}

/** The corner of its outline a name tag sits at, outside the outline's edge. */
export interface TagCorner {
  edge: TagSide
  side: 'left' | 'right'
}

/**
 * Which corner a tag goes at: the first corner where a tag of `size`,
 * `inset` pixels in from the corner, covers none of `others` and stays inside
 * `bounds`. Where every one is crowded, the one inside `bounds` that covers
 * least of `others`, or else the first that stays below the top of `bounds`,
 * the foot of a fixed header. `others` are the
 * content a tag must not cover: the fields, a block's tools, and the format
 * bar.
 *
 * A field's tag stands just `outside` its outline, and tries top right, top
 * left, bottom right, then bottom left. A block's tag sits `inside` its
 * outline, and tries top left, top right, bottom left, then bottom right. A
 * block taller than what `bounds` shows has its bottom corners at the foot of
 * `bounds`, so its tag stays in view.
 */
export const tagCorner = (
  drawn: EditBox,
  size: { height: number; width: number },
  inset: number,
  others: readonly EditBox[],
  bounds: EditBox,
  place: 'inside' | 'outside' = 'outside',
): TagCorner => {
  const corners: TagCorner[] =
    place === 'outside'
      ? [
          { edge: 'top', side: 'right' },
          { edge: 'top', side: 'left' },
          { edge: 'bottom', side: 'right' },
          { edge: 'bottom', side: 'left' },
        ]
      : [
          { edge: 'top', side: 'left' },
          { edge: 'top', side: 'right' },
          { edge: 'bottom', side: 'left' },
          { edge: 'bottom', side: 'right' },
        ]
  const outside = place === 'outside'
  const bandOf = ({ edge, side }: TagCorner): EditBox => ({
    height: size.height,
    width: size.width,
    x: side === 'right' ? drawn.x + drawn.width - inset - size.width : drawn.x + inset,
    y:
      edge === 'top'
        ? outside
          ? drawn.y - size.height
          : drawn.y
        : outside
          ? drawn.y + drawn.height
          : Math.min(drawn.y + drawn.height, bounds.y + bounds.height) - size.height,
  })
  const inside = (band: EditBox): boolean =>
    band.y >= bounds.y &&
    band.y + band.height <= bounds.y + bounds.height &&
    band.x >= bounds.x &&
    band.x + band.width <= bounds.x + bounds.width
  const free = corners.find((corner) => {
    const band = bandOf(corner)
    return inside(band) && !others.some((other) => overlaps(band, other))
  })
  /* Where every corner is crowded, the one in view that covers least, then
     the first one below the fixed header, and the bottom edge where the
     header covers the top, however tall the tag. */
  const covered = (corner: TagCorner): number => {
    const band = bandOf(corner)
    return others.reduce((sum, other) => sum + overlapArea(band, other), 0)
  }
  const least = corners
    .filter((corner) => inside(bandOf(corner)))
    .reduce<TagCorner | undefined>(
      (best, corner) => (best === undefined || covered(corner) < covered(best) ? corner : best),
      undefined,
    )
  const clear = least ?? corners.find((corner) => bandOf(corner).y >= bounds.y)
  const first = corners[0] as TagCorner
  const under = bandOf(first).y < bounds.y
  return (
    free ?? clear ?? (under ? (corners.find((corner) => corner.edge === 'bottom') ?? first) : first)
  )
}

/**
 * Places a bar of `size` against the selection `anchor` in the field `field`,
 * where it covers none of `others`: centered above the selection, below it,
 * below the whole field, or above the whole field, in that order, `gap` pixels
 * off. `others` are the text a bar must not cover: the other fields, and the
 * field's own lines but the selected one. Above the selection where every
 * place is covered, as `placeBar` places it.
 */
export const placeBarClear = (
  anchor: EditBox,
  field: EditBox,
  size: { height: number; width: number },
  bounds: EditBox,
  gap: number,
  others: readonly EditBox[],
): Placed => {
  const centered = anchor.x + anchor.width / 2 - size.width / 2
  const furthest = bounds.x + bounds.width - size.width
  const x = Math.max(bounds.x, Math.min(centered, furthest))
  const tries: Placed[] = [
    { side: 'above', x, y: anchor.y - gap - size.height },
    { side: 'below', x, y: anchor.y + anchor.height + gap },
    { side: 'below', x, y: field.y + field.height + gap },
    { side: 'above', x, y: field.y - gap - size.height },
  ]
  const fits = (at: Placed): boolean => {
    const box = { height: size.height, width: size.width, x: at.x, y: at.y }
    return (
      box.y >= bounds.y &&
      box.y + box.height <= bounds.y + bounds.height &&
      !others.some((other) => overlaps(box, other))
    )
  }
  return tries.find(fits) ?? placeBar(anchor, size, bounds, gap)
}
