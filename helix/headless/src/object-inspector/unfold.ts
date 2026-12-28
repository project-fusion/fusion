import { reducedMotion } from '@fusion.dev/helix-core'
import type { Row } from './rows.js'

/** How long rows take to open or close, and their curve, as the host's hooks hold them. */
export interface UnfoldTiming {
  duration: string
  easing: string
}

/** The most rows that move at once. A longer branch opens and closes at once, since each row is laid out on every frame. */
const MOST = 400

/** Reads a CSS time as milliseconds. Anything that does not read as one is 0. */
const milliseconds = (value: string): number => {
  const amount = Number.parseFloat(value)
  if (!Number.isFinite(amount)) {
    return 0
  }
  return value.trim().endsWith('ms') ? amount : amount * 1000
}

/** The rows' paths, in order. */
const pathsOf = (rows: readonly Row[]): string[] => rows.map((row) => row.path)

/** Runs of `paths` that `known` does not hold, each with the path just before it. */
export const runsOutside = (
  paths: readonly string[],
  known: ReadonlySet<string>,
): { after: string; from: number; to: number }[] => {
  const runs: { after: string; from: number; to: number }[] = []
  for (const [at, path] of paths.entries()) {
    if (known.has(path)) {
      continue
    }
    const last = runs.at(-1)
    const before = paths[at - 1]
    if (last?.to === at) {
      last.to = at + 1
    } else if (before !== undefined && known.has(before)) {
      runs.push({ after: before, from: at, to: at + 1 })
    }
  }
  return runs
}

/**
 * The keyframes that uncover one row of a run as a box growing from `start` to
 * `total` would: the row stays shut until the box's edge reaches its top, and
 * is whole once the edge passes its foot. The curve is the animation's own, so
 * the offsets are shares of the distance.
 */
export const uncovering = (
  top: number,
  height: number,
  start: number,
  total: number,
): Keyframe[] => {
  const share = (edge: number) => Math.min(1, Math.max(0, (edge - start) / (total - start)))
  const size = (px: number) => ({
    blockSize: `${px}px`,
    minBlockSize: `${px}px`,
    overflow: 'clip',
  })
  const first = size(Math.min(height, Math.max(0, start - top)))
  return [
    { ...first, offset: 0 },
    { ...first, offset: share(top) },
    { ...size(height), offset: share(top + height) },
    { ...size(height), offset: 1 },
  ]
}

/**
 * Opens and closes the rows of a flat tree over time, as a branch that holds
 * its rows in a box does: the rows are uncovered from the top while the rows
 * after them slide down, and covered again on the way back.
 *
 * **The rows have no box of their own**, because the tree draws one list, so
 * each row that arrives grows in its turn, and the rows that leave are shown
 * once more as a copy in a box that shrinks. The copy is hidden from a screen
 * reader and takes no press.
 *
 * **The stylesheet decides whether anything moves**, by the timing it sets, so
 * the headless tier is still until a page sets one. Reduced motion stops it.
 */
export class Unfold {
  /** The shrinking copies, by the path of the row each one follows. */
  private readonly closing = new Map<string, HTMLElement>()

  private before: ReadonlySet<string> = new Set()

  private left: { after: string; box: HTMLElement; height: number }[] = []

  private reopened = new Map<string, number>()

  private ready = false

  /** Ends every close at once, for a tree about to show other rows. */
  clear(): void {
    for (const path of [...this.closing.keys()]) {
      this.end(path)
    }
  }

  private end(path: string): void {
    this.closing.get(path)?.remove()
    this.closing.delete(path)
  }

  /** Reads the rows on screen, before the update that opens or closes branches draws. */
  record(tree: Element | null, old: readonly Row[], next: readonly Row[]): void {
    this.ready = false
    if (!tree || typeof tree.animate !== 'function' || reducedMotion()) {
      return
    }
    const was = pathsOf(old)
    const drawn = [...tree.querySelectorAll<HTMLElement>(':scope > [data-index]')]
    if (drawn.length !== was.length) {
      return
    }
    this.before = new Set(was)
    this.reopened = new Map(
      [...this.closing].map(([path, box]) => [path, box.getBoundingClientRect().height]),
    )
    this.left = runsOutside(was, new Set(pathsOf(next))).flatMap(({ after, from, to }) => {
      if (to - from > MOST) {
        return []
      }
      const rows = drawn.slice(from, to)
      const height = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
      const box = tree.ownerDocument.createElement('div')
      box.setAttribute('aria-hidden', 'true')
      box.inert = true
      box.style.overflow = 'clip'
      for (const row of rows) {
        const copy = row.cloneNode(true) as HTMLElement
        for (const name of ['id', 'tabindex', 'data-index', 'role']) {
          copy.removeAttribute(name)
        }
        box.append(copy)
      }
      return [{ after, box, height }]
    })
    this.ready = true
  }

  /**
   * Starts the moves, once the update has drawn the rows as they now are. The
   * timing is read only where a branch moved, never for an arrow key.
   */
  play(tree: Element | null, rows: readonly Row[], read: () => UnfoldTiming): void {
    if (!this.ready || !tree) {
      return
    }
    this.ready = false
    const now = pathsOf(rows)
    const drawn = [...tree.querySelectorAll<HTMLElement>(':scope > [data-index]')]
    const opening = runsOutside(now, this.before)
    /* A branch still closing goes on closing while another moves. Its copy ends
       here only where the branch opened again or its row is gone. */
    for (const [path, box] of this.closing) {
      const row = drawn[now.indexOf(path)]
      if (!row || [...opening, ...this.left].some((one) => one.after === path)) {
        this.end(path)
      } else if (row.nextElementSibling !== box) {
        row.after(box)
      }
    }
    if (opening.length === 0 && this.left.length === 0) {
      return
    }
    const timing = read()
    const duration = milliseconds(timing.duration)
    if (!(duration >= 1)) {
      return
    }
    const options = { duration, easing: timing.easing.trim() || 'ease' }
    for (const { after, from, to } of opening) {
      if (to - from > MOST) {
        continue
      }
      const run = drawn.slice(from, to)
      const heights = run.map((row) => row.getBoundingClientRect().height)
      const total = heights.reduce((sum, height) => sum + height, 0)
      const start = Math.min(this.reopened.get(after) ?? 0, total)
      if (total - start < 1) {
        continue
      }
      let top = 0
      for (const [at, row] of run.entries()) {
        const height = heights[at] ?? 0
        row.animate(uncovering(top, height, start, total), options)
        top += height
      }
    }
    for (const { after, box, height } of this.left) {
      const row = drawn[now.indexOf(after)]
      if (!row || height < 1) {
        continue
      }
      row.after(box)
      this.closing.set(after, box)
      const move = box.animate([{ blockSize: `${height}px` }, { blockSize: '0px' }], options)
      const done = () => {
        box.remove()
        if (this.closing.get(after) === box) {
          this.closing.delete(after)
        }
      }
      move.onfinish = done
      move.oncancel = done
    }
    this.left = []
  }
}
