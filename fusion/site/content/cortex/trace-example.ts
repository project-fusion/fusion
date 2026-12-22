/**
 * An example trace, drawn on the Cortex page: four answers a support
 * assistant gave, and everything each was derived from.
 *
 * **Built by Trace and Engram themselves.** `trace-example.json` is written by
 * `cortex/trace/tests/site_example.rs`, which makes each node with Trace's
 * `Graph`, each fact with Engram's `Memory`, and the deletion with
 * `delete_cascade`, and fails when this file falls behind them. Each link runs
 * from a node to what was derived from it, the way `derived_from` reads
 * backward. This module only places what it is given.
 */
import example from './trace-example.json'

/** What the example holds, as the Rust writes it. */
interface Example {
  deleted: string
  links: readonly TraceLink[]
  nodes: readonly {
    id: string
    kind: keyof typeof KINDS
    label: string
    superseded?: boolean
  }[]
  removed: readonly string[]
}

/**
 * The kinds the example's nodes are, Trace's `NodeKind` and Engram's facts,
 * and how each is drawn.
 *
 * **Every kind a sphere, and larger toward the answer.** The columns already
 * say what kind a note is, with the group's name over each, so a shape per
 * kind said it twice, and only a circle takes the glass material the frame
 * draws a shaded sphere with. Sizes rise from what came in to the answer it
 * produced, so the trace reads as gathering toward its output.
 */
const KINDS = {
  context: { group: 'Contexts', shape: 'circle', size: 3.5 },
  fact: { group: 'Facts, in Engram', shape: 'circle', size: 2.8 },
  memory: { group: 'Memories', shape: 'circle', size: 3.2 },
  output: { group: 'Outputs', shape: 'circle', size: 4.5 },
  source: { group: 'Sources', shape: 'circle', size: 2.8 },
  tool_call: { group: 'Tool calls', shape: 'circle', size: 2.8 },
} as const

/**
 * **The order of the columns**, which is the order a trace reads in: what
 * came in, what was kept, what was retrieved, what was looked up, the
 * context assembled, and the answer. A list, since an object's keys are
 * kept sorted.
 */
const ORDER: readonly (keyof typeof KINDS)[] = [
  'source',
  'fact',
  'memory',
  'tool_call',
  'context',
  'output',
]

/** One node of the trace, as the frame takes it, placed. */
export interface TraceNode {
  emphasis?: 'outlined'
  group: string
  id: string
  label: string
  shape: 'circle' | 'diamond' | 'ring' | 'square'
  /** How large the frame draws it, relative to the others. */
  size: number
  tone?: 'neutral' | 'primary'
  x: number
  y: number
}

/** One link: `source` is what `target` was derived from. */
export interface TraceLink {
  source: string
  target: string
}

const EXAMPLE = example as Example

/**
 * Each kind's notes, in the order the example made them, which the Rust sets
 * so each column reads in the order of the answers its notes lead to, and
 * the links run across and seldom cross.
 */
const COLUMNS: readonly (readonly string[])[] = ORDER.map((kind) =>
  EXAMPLE.nodes.filter((node) => node.kind === kind).map((node) => node.id),
)

/** How far apart the columns are, and the notes in a column, in the graph's units. */
const ACROSS = 12
const DOWN = 2.6
/** How much further the columns after the sources start, for the sources' longer names. */
const SOURCE_NAMES = 3
/** How much further the outputs start, for the contexts' long names before them. */
const CONTEXT_NAMES = 3

/**
 * **How many rows a column sits higher than its own middle.** A note's name is
 * drawn to its right and a group's name at the middle of its notes, and a link
 * that skips a column runs through both: level with each other, the columns
 * sent the link from "What will my plan cost?" to its context through
 * "lookup_account", which read struck through at 1440. These are the heights,
 * searched in half rows, at which the lit links of the four answers cross the
 * fewest names. Search again when the example's notes change.
 */
const RAISED: Record<keyof typeof KINDS, number> = {
  context: 2.5,
  fact: -1,
  memory: 0.5,
  output: 2.5,
  source: 1,
  tool_call: 2.5,
}

/**
 * **Each note's place**: the kinds side by side, each kind's notes down its
 * column, with room left open at the middle, where the group's name is drawn.
 */
const placed = (): Map<string, { x: number; y: number }> => {
  const at = new Map<string, { x: number; y: number }>()
  COLUMNS.forEach((column, across) => {
    const kind = ORDER[across]
    const half = Math.ceil(column.length / 2)
    /* **Two open rows where the count is odd, one where it is even.** The
       group's name is drawn at the middle of its notes, and with an odd
       count the upper half is one longer, which pulls that middle up off a
       single open row and onto the note above it. */
    const open = column.length % 2 === 0 ? 1 : 2
    column.forEach((id, down) => {
      /* Up is positive in the drawing, so the first in a column is at the
         top; the lower half steps down past the open middle rows. */
      const row = down < half ? down : down + open
      /* **The tool calls sit half a row off**, between the rows the
         retrievals and contexts share: on a row, the link from a
         retrieval to its context ran straight through a tool call it has
         nothing to do with. */
      const off = (kind === 'tool_call' ? DOWN / 2 : 0) + (kind ? RAISED[kind] : 0) * DOWN
      /* The sources' names are the longest, so the columns after them
         start a little further over; and the contexts' names are the next
         longest, so the outputs start further over again, or a context's
         name ran into the answer it produced. */
      const x =
        across * ACROSS + (across > 0 ? SOURCE_NAMES : 0) + (kind === 'output' ? CONTEXT_NAMES : 0)
      at.set(id, { x, y: (column.length / 2 - row) * DOWN + off })
    })
  })
  return at
}

const PLACES = placed()

/** Every note as the frame takes it, before it is placed. */
const NOTES: readonly Omit<TraceNode, 'x' | 'y'>[] = EXAMPLE.nodes.map((node) => ({
  id: node.id,
  ...KINDS[node.kind],
  /* **Superseded and kept**: Engram retains a fact that was replaced, since
     an answer given while it was current is explained by it. */
  ...(node.superseded
    ? { emphasis: 'outlined', label: `${node.label} (superseded)`, tone: 'neutral' }
    : { label: node.label }),
  ...(node.kind === 'output' ? { tone: 'primary' } : {}),
}))

export const TRACE_NODES: readonly TraceNode[] = NOTES.map((one) => ({
  ...one,
  ...(PLACES.get(one.id) ?? { x: 0, y: 0 }),
}))

export const TRACE_LINKS: readonly TraceLink[] = EXAMPLE.links

/** The memory the page's button deletes. */
export const TRACE_DELETED = EXAMPLE.deleted

/** What deleting it removes, as Trace's `delete_cascade` answered: the memory and everything derived from it. */
export const TRACE_REMOVED: ReadonlySet<string> = new Set(EXAMPLE.removed)

/** How far past the last column the box reaches, in the graph's units, for the answers' names. */
const NAMES = 0.8 * ACROSS

/**
 * **The box the drawing is fitted to, with room for the answers' names.**
 * Sigma fits the notes to the frame, and a name is drawn to the right of its
 * note, so the last column's names ran past the frame's edge.
 */
export const TRACE_BOX = ((): { x: [number, number]; y: [number, number] } => {
  const places = [...PLACES.values()]
  const xs = places.map((place) => place.x)
  const ys = places.map((place) => place.y)
  return {
    x: [Math.min(...xs), Math.max(...xs) + NAMES],
    y: [Math.min(...ys), Math.max(...ys)],
  }
})()

/**
 * Everything a note was derived from, as Trace's `why()` walks it: up the
 * links from the note, each note once. The note itself is not among them.
 */
export const derivedFrom = (id: string, links: readonly TraceLink[]): Set<string> => {
  const reached = new Set<string>()
  const queue = [id]
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const link of links) {
      if (link.target === next && !reached.has(link.source)) {
        reached.add(link.source)
        queue.push(link.source)
      }
    }
  }
  reached.delete(id)
  return reached
}

/** The groups in the order an answer is explained in: nearest first, back to what came in. */
export const WHY_ORDER: readonly string[] = [
  'Contexts',
  'Tool calls',
  'Memories',
  'Facts, in Engram',
  'Sources',
]
