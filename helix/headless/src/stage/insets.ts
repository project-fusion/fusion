/**
 * The space the panels of a stage take at each edge, worked out from where
 * they are drawn. It runs on the client, in pixels, and is pure so a spec can
 * hold it.
 */

/** The eight places a stage docks its panels, in reading order. */
export const REGIONS = [
  'top-start',
  'top',
  'top-end',
  'start',
  'end',
  'bottom-start',
  'bottom',
  'bottom-end',
] as const

/** One of the eight places a stage docks its panels. */
export type StageRegion = (typeof REGIONS)[number]

/** A box measured against the stage's own top left corner, in pixels. */
export interface StageBox {
  height: number
  width: number
  x: number
  y: number
}

/** The space panels take at each edge of a stage, in pixels. */
export interface StageInsets {
  /** The space at the bottom edge. */
  bottom: number
  /** The space at the inline end: the right in a left-to-right page. */
  end: number
  /** The space at the left edge, whatever the direction. */
  left: number
  /** The space at the right edge, whatever the direction. */
  right: number
  /** The space at the inline start: the left in a left-to-right page. */
  start: number
  /** The space at the top edge. */
  top: number
}

/** A stage with no panels, or with its panels in a sheet. */
export const NO_INSETS: StageInsets = { bottom: 0, end: 0, left: 0, right: 0, start: 0, top: 0 }

/**
 * The space each region's panels take, from the box around them.
 *
 * A region on an edge counts toward that edge. **A corner counts toward the
 * edge it reaches into less**, so a search field across the top start corner,
 * wide and short, takes space at the top, and a tall list of layers in the
 * same corner takes space at the start. Counting a corner toward both edges
 * would pad a map twice over for one small panel.
 *
 * Each figure runs from the stage's edge to the far side of the panels, the
 * stage's own padding and the safe area included, and is rounded up to a
 * whole pixel.
 */
export const insetsOf = (
  size: { height: number; width: number },
  boxes: Partial<Record<StageRegion, StageBox>>,
  rtl = false,
): StageInsets => {
  const physical = { bottom: 0, left: 0, right: 0, top: 0 }
  const reach = (edge: keyof typeof physical, length: number): void => {
    physical[edge] = Math.max(physical[edge], Math.ceil(Math.max(0, length)))
  }
  const startEdge = rtl ? 'right' : 'left'
  const endEdge = rtl ? 'left' : 'right'
  for (const region of REGIONS) {
    const box = boxes[region]
    if (!box || box.width <= 0 || box.height <= 0) {
      continue
    }
    const from = {
      bottom: size.height - box.y,
      left: box.x + box.width,
      right: size.width - box.x,
      top: box.y + box.height,
    }
    const [block, inline] = region.split('-') as [string, string | undefined]
    if (region === 'start' || region === 'end') {
      const edge = region === 'start' ? startEdge : endEdge
      reach(edge, from[edge])
      continue
    }
    const vertical = block === 'top' ? 'top' : 'bottom'
    if (inline === undefined) {
      reach(vertical, from[vertical])
      continue
    }
    const side = inline === 'start' ? startEdge : endEdge
    if (from[vertical] <= from[side]) {
      reach(vertical, from[vertical])
    } else {
      reach(side, from[side])
    }
  }
  return {
    ...physical,
    end: physical[endEdge],
    start: physical[startEdge],
  }
}

/** The four corners of a stage, where a canvas keeps small controls. */
export const CORNERS = ['top-start', 'top-end', 'bottom-start', 'bottom-end'] as const

/** One of the four corners of a stage. */
export type StageCorner = (typeof CORNERS)[number]

/**
 * How far a control in each corner of the canvas moves to clear the panels,
 * in pixels: `block` away from the top or bottom edge, `inline` away from the
 * start or end edge.
 */
export type StageCornerInsets = Record<StageCorner, { block: number; inline: number }>

/** A stage with no panels in any corner or along either side. */
export const NO_CORNERS: StageCornerInsets = {
  'bottom-end': { block: 0, inline: 0 },
  'bottom-start': { block: 0, inline: 0 },
  'top-end': { block: 0, inline: 0 },
  'top-start': { block: 0, inline: 0 },
}

/**
 * The space a canvas's own control in each corner moves by, from where the
 * panels are drawn.
 *
 * **A corner answers to its own corner region and its own side, and to
 * nothing else**, because a control there sits in that corner: the panels in
 * the same corner push it away from the top or bottom edge, below or above
 * them, and the panels along the same side push it in from that side. A
 * status line centered at the bottom, or a title in the opposite corner,
 * leaves it where it is. The edge figures `insetsOf` gives are for framing a
 * camera, which has to clear every panel at once.
 */
export const cornersOf = (
  size: { height: number; width: number },
  boxes: Partial<Record<StageRegion, StageBox>>,
  rtl = false,
): StageCornerInsets => {
  const reach = (length: number): number => Math.ceil(Math.max(0, length))
  const fromInline = (box: StageBox | undefined, side: 'end' | 'start'): number => {
    if (!box) {
      return 0
    }
    const left = (side === 'start') !== rtl
    return reach(left ? box.x + box.width : size.width - box.x)
  }
  const fromBlock = (box: StageBox | undefined, edge: 'bottom' | 'top'): number => {
    if (!box || box.width <= 0 || box.height <= 0) {
      return 0
    }
    return reach(edge === 'top' ? box.y + box.height : size.height - box.y)
  }
  const corners = { ...NO_CORNERS }
  for (const corner of CORNERS) {
    const [edge, side] = corner.split('-') as ['bottom' | 'top', 'end' | 'start']
    const along = boxes[side]
    corners[corner] = {
      block: fromBlock(boxes[corner], edge),
      inline: along && along.width > 0 && along.height > 0 ? fromInline(along, side) : 0,
    }
  }
  return corners
}

/** Whether two sets of corner insets are the same, to the pixel. */
export const sameCorners = (one: StageCornerInsets, other: StageCornerInsets): boolean =>
  CORNERS.every(
    (corner) =>
      one[corner].block === other[corner].block && one[corner].inline === other[corner].inline,
  )

/** Whether two sets of insets are the same, to the pixel. */
export const sameInsets = (one: StageInsets, other: StageInsets): boolean =>
  one.bottom === other.bottom &&
  one.left === other.left &&
  one.right === other.right &&
  one.top === other.top

/** The box around a set of boxes, or `undefined` for none. */
export const boxAround = (boxes: StageBox[]): StageBox | undefined => {
  if (boxes.length === 0) {
    return undefined
  }
  const left = Math.min(...boxes.map((one) => one.x))
  const top = Math.min(...boxes.map((one) => one.y))
  const right = Math.max(...boxes.map((one) => one.x + one.width))
  const bottom = Math.max(...boxes.map((one) => one.y + one.height))
  return { height: bottom - top, width: right - left, x: left, y: top }
}
