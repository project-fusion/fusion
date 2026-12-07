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
 * in pixels, from where it rests: `block` away from the top or bottom edge,
 * `inline` away from the start or end edge. One of the two is 0.
 */
export type StageCornerInsets = Record<StageCorner, { block: number; inline: number }>

/** A stage whose corner controls clear every panel where they rest. */
export const NO_CORNERS: StageCornerInsets = {
  'bottom-end': { block: 0, inline: 0 },
  'bottom-start': { block: 0, inline: 0 },
  'top-end': { block: 0, inline: 0 },
  'top-start': { block: 0, inline: 0 },
}

/**
 * The controls a canvas keeps in one corner, as the canvas reports them: their
 * size, and how far in from the corner's two edges they rest.
 */
export interface StageCornerControls {
  /** How far from the top or bottom edge they rest, in pixels. */
  block: number
  /** Their height, in pixels. */
  height: number
  /** How far from the start or end edge they rest, in pixels. */
  inline: number
  /** Their width, in pixels. */
  width: number
}

/**
 * What a corner is taken to hold where the canvas does not say: one control
 * at the touch target, a small space in from each edge.
 */
export const DEFAULT_CORNER_CONTROLS: StageCornerControls = {
  block: 8,
  height: 44,
  inline: 8,
  width: 44,
}

const overlaps = (one: StageBox, other: StageBox): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height

/**
 * How far each corner's controls move to clear the panels, from where the
 * panels are drawn and how big the controls are.
 *
 * **Just far enough to overlap no panel, by the shorter of the two ways**:
 * along the edge, below a top corner's panels or above a bottom corner's, or
 * in from the side. Each way is walked panel by panel, since clearing one
 * panel can land the controls on the next, and a way that runs them off the
 * stage is the longer one whatever it measures. A panel anywhere counts, so a
 * wide panel across the row, a status line centered at the bottom, and the
 * sheet resting on a phone all move a control they would cover, and a panel
 * that covers nothing moves none. `gap` is the space kept between a control
 * and the panel it clears.
 */
export const cornersOf = (
  size: { height: number; width: number },
  panels: readonly StageBox[],
  controls: Partial<Record<StageCorner, StageCornerControls>> = {},
  rtl = false,
  gap = 0,
): StageCornerInsets => {
  const solid = panels.filter((one) => one.width > 0 && one.height > 0)
  const corners = { ...NO_CORNERS }
  for (const corner of CORNERS) {
    const [edge, side] = corner.split('-') as ['bottom' | 'top', 'end' | 'start']
    const held = controls[corner] ?? DEFAULT_CORNER_CONTROLS
    const left = (side === 'start') !== rtl
    const rest: StageBox = {
      height: held.height,
      width: held.width,
      x: left ? held.inline : size.width - held.inline - held.width,
      y: edge === 'top' ? held.block : size.height - held.block - held.height,
    }
    /* Each way, panel by panel: past the far side of every panel the box
       still covers, until it covers none or leaves the stage. */
    const walk = (axis: 'block' | 'inline'): number => {
      let moved = 0
      for (let step = 0; step <= solid.length; step += 1) {
        const box =
          axis === 'block'
            ? { ...rest, y: rest.y + (edge === 'top' ? moved : -moved) }
            : { ...rest, x: rest.x + (left ? moved : -moved) }
        const hit = solid.filter((one) => overlaps(box, one))
        if (hit.length === 0) {
          return moved
        }
        moved = Math.max(
          ...hit.map((one) => {
            if (axis === 'block') {
              return edge === 'top'
                ? one.y + one.height + gap - rest.y
                : rest.y + rest.height - (one.y - gap)
            }
            return left ? one.x + one.width + gap - rest.x : rest.x + rest.width - (one.x - gap)
          }),
        )
        const room = axis === 'block' ? size.height - rest.height : size.width - rest.width
        if (moved > room) {
          return Number.POSITIVE_INFINITY
        }
      }
      return Number.POSITIVE_INFINITY
    }
    const block = walk('block')
    const inline = walk('inline')
    if (block === 0 || inline === 0) {
      continue
    }
    corners[corner] =
      block <= inline
        ? { block: Number.isFinite(block) ? Math.ceil(block) : 0, inline: 0 }
        : { block: 0, inline: Math.ceil(inline) }
  }
  return corners
}

/** Whether two sets of corner insets are the same, to the pixel. */
export const sameCorners = (one: StageCornerInsets, other: StageCornerInsets): boolean =>
  CORNERS.every(
    (corner) =>
      one[corner].block === other[corner].block && one[corner].inline === other[corner].inline,
  )

/** The space a canvas keeps clear for the panels over it, at each physical edge, in pixels. */
export interface StageSafeArea {
  bottom: number
  left: number
  right: number
  top: number
}

/**
 * The safe area of one canvas: the stage's edge figures measured against the
 * canvas's own box, which may sit in from the stage's, and **held to half of
 * each axis**, so a stage whose panels cover most of a small canvas still
 * leaves a camera something to frame. Two figures on one axis that add to
 * more than half are scaled down together.
 */
export const safeAreaOf = (
  insets: StageInsets,
  stage: StageBox,
  canvas: StageBox,
): StageSafeArea => {
  const clear = (edge: number, offset: number): number => Math.max(0, Math.ceil(edge - offset))
  let top = clear(insets.top, canvas.y - stage.y)
  let bottom = clear(insets.bottom, stage.y + stage.height - (canvas.y + canvas.height))
  let left = clear(insets.left, canvas.x - stage.x)
  let right = clear(insets.right, stage.x + stage.width - (canvas.x + canvas.width))
  const hold = (one: number, other: number, length: number): [number, number] => {
    const most = length / 2
    if (one + other <= most) {
      return [one, other]
    }
    const scale = most / (one + other)
    return [Math.floor(one * scale), Math.floor(other * scale)]
  }
  ;[top, bottom] = hold(top, bottom, canvas.height)
  ;[left, right] = hold(left, right, canvas.width)
  return { bottom, left, right, top }
}

/** Whether two safe areas are the same, to the pixel. */
export const sameSafeArea = (one: StageSafeArea | undefined, other: StageSafeArea): boolean =>
  one !== undefined &&
  one.bottom === other.bottom &&
  one.left === other.left &&
  one.right === other.right &&
  one.top === other.top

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
