import type { ViewportGestureMode } from '@fusion.dev/helix-core'
import type { GraphDriver, GraphGroup } from '../connect-graph/connect-graph.js'
import { type DrawnLink, type DrawnNode, linkKey } from '../connect-graph/diff.js'
import type { GraphLooks, NodeLook } from '../connect-graph/looks.js'
import type { GraphPoint } from '../connect-graph/seed.js'
import { type Box, chromeOver, clearOf, ease, gesturesHeld } from '../overlay/overlay.js'
import { bowFrom, HUB, OUTER, PER_NOTE, type Point, polar, RING, radialLayout } from './geometry.js'

/** How the radial drawing is laid out where a note does not say. */
export interface RadialDriverOptions {
  /**
   * The group drawn at the middle of the ring rather than on it, such as a
   * whole organization's notes, with every note that has no group. Without
   * one, every group sits on the ring and ungrouped notes take the middle.
   */
  center?: string | undefined
  /** Whether each group's hub carries its name and how many notes it holds. On by default. */
  hubLabels?: boolean | undefined
  /**
   * On a wide drawing at rest, the most notes it names: past this many, a
   * note is named only under the pointer, when focused from the keyboard,
   * when selected, or as one the selection links to, and the groups' pills
   * and counts carry the overview.
   * Unset names every note there is room for.
   */
  namesUpTo?: number | undefined
  /**
   * Past `namesUpTo`, whether zooming in names more notes: the further in,
   * the more, up to `namesUpTo` times how far the view is in from the whole
   * ring, the largest notes first, among the notes in view.
   * A name that would cover one already drawn is left out, as at rest.
   * Off by default.
   */
  namesByZoom?: boolean | undefined
  /**
   * On a phone, the most groups its ring draws at rest: past this many the
   * drawing at rest draws nothing, and the frame's legend and list are the
   * way in, until a group is opened. The frame is marked
   * `data-radial-rest="groups"`, for the page to give the list the room.
   */
  phoneRingUpTo?: number | undefined
  /**
   * On a phone, the most notes an opened group draws as a column, and never
   * more than the drawing's height holds: past it the drawing keeps the way
   * back alone, and the frame's list,
   * narrowed to the group, names its notes. The frame is marked
   * `data-radial-rest="group"`.
   */
  phoneColumnUpTo?: number | undefined
}

/** The radial driver, which a page can also point at one group. */
export interface RadialDriver extends GraphDriver {
  /**
   * Moves in on a group, by name, opening its notes as a column beside its
   * hub, each named after its dot; no name, or `undefined`, goes back to
   * the whole ring. Animated unless `animate` is false or the reader asked
   * for less motion.
   */
  focus(group: string | undefined, animate?: boolean): void
  /** The group the view is in now, if any. */
  focused(): string | undefined
  /**
   * Picks a group out where the view already is, by name: the other groups'
   * notes, spokes and hubs step back, and nothing moves. No name, or
   * `undefined`, brings every group back. A list beside the drawing opens a
   * group with it, so reading the list never moves the drawing
   * (December 17, 2026). A focused group shows alone, so the pick waits
   * until the view is on the whole ring again.
   */
  highlight(group: string | undefined): void
  /** The group picked out now, if any. */
  highlighted(): string | undefined
  /**
   * Draws `list` as sources: small, faint dots beside the notes each backs,
   * such as the pull requests and decisions a fact was learned from. They
   * are the driver's alone: the frame's list, search, legend and counts
   * never hold them, so a graph keeps its pace with a few thousand. Each is
   * placed past the notes it backs and drawn by its `tone` and `shape`.
   */
  sources(list: readonly RadialSource[]): void
  /** Rings the source `id`, names it and joins it to the notes it backs; `undefined` lets it go. */
  pickSource(id: string | undefined): void
  /** Hears a press on a source, with its id. Returns a function that stops hearing. */
  onSource(listener: (id: string) => void): () => void
}

/** A source the radial driver draws beside the notes it backs. */
export interface RadialSource {
  /** Unique among the sources. */
  id: string
  /** What it is called, drawn beside it when it is picked. */
  label: string
  /** The notes it backs, by `id`. */
  backs: readonly string[]
  /** `accent` draws it in the accent, as a pull request; `neutral` in the quiet ink. Unset is the ink. */
  tone?: 'accent' | 'neutral' | undefined
  /** `ring` draws it hollow, as a queue row. Unset is a filled dot. */
  shape?: 'ring' | undefined
}

const SVG = 'http://www.w3.org/2000/svg'

/** How long a step of the view takes, in milliseconds, as the other drivers'. A focus takes two. */
const STEP = 250

/** How far one zoom step goes, as the other drivers'. */
const ZOOM = 1.5

/** The room kept at each edge when the drawing is framed, in pixels. */
const PADDING = 32

/** The largest and smallest a unit of the drawing is drawn, in pixels. */
const LARGEST = 160
const SMALLEST = 2

/** How large a name is drawn, in pixels, a hub's name, and a hub's count. */
const NAME = 12
/** A name's size in a group opened on a wide drawing. */
const OPENED_NAME = 15
const HUB_NAME = 13
const COUNT = 11

/** How far past the notes it backs a source sits, at least, in the drawing's units. */
const SOURCE_STEP = 0.55

/** A source's dot, in pixels: a pull request's and a queue row's, and a decision's, a little larger; the fact's own dot is never under 3. */
const SOURCE_DOT = 1.5
const DECISION_DOT = 1.7

/** A number from 0 to 1 that an id always gives, to turn a source's spot. */
const hashOf = (text: string): number => {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
  }
  return (hash >>> 0) / 4294967296
}

/**
 * The looks, each note's asked once: a look stays what it is until the next
 * `look`, and a render asks after every note several times over, which at a
 * few thousand notes, sources included, cost a frame each time.
 */
const remembered = (looks: GraphLooks): GraphLooks => {
  const known = new Map<string, NodeLook>()
  return {
    ...looks,
    node: (id) => {
      let look = known.get(id)
      if (look === undefined) {
        look = looks.node(id)
        known.set(id, look)
      }
      return look
    },
  }
}

/** How far a drag goes before it is a pan rather than a press, in pixels. */
const DRAG = 4

/** How wide a drawing is, in pixels, before it draws the selection's links. */
const LINKS_FROM = 480

/** How wide a focused group's names run at most, in pixels. */
const COLUMN = 300

/** The way back from a focused group: its text, its height, and its inset from the drawing's corner, in pixels. */
const BACK_TEXT = 13
const BACK_HEIGHT = 32
const BACK_INSET = 12

/** How long after a press on the drawing its own click can still come, in milliseconds. */
const PRESS_CLICK = 500

/** The band a phone keeps under the ring for the selected note's name, in pixels. */
const CAPTION = 24

/** How much of its color the middle group's pill is filled with, in percent, so it stands apart from the ring's. Mixed in sRGB, since the same share in OKLab cannot be seen on a black ground. */
const MIDDLE_TINT = 16

/** How much of a phone's column fades where it runs past its room, in pixels. */
const FADE = 24

/** The least height of a row in a phone's opened column, in pixels: two lines of a name and a gap. */
const PHONE_ROW = 42

/** How tall a name of two lines is in a phone's column, in pixels. */
const PHONE_NAME = 30

/** The least a phone's rows close to, in pixels: where that lets the whole column fit, or guests join below. */
const PHONE_TIGHT = 32

/** How much smaller a phone's pills are than a wide drawing's: their type stays at 12 pixels. */
const PHONE_PILL = 0.92

/** How much a curve's extra length weighs against what it crosses, in the cost a link's route is chosen by. */
const DETOUR = 16

/** How far clear of a pill a link keeps, in pixels. */
const CLEAR = 8

/** A box grown by `by` on every side. */
const grown = (box: Box, by: number): Box => ({
  bottom: box.bottom + by,
  left: box.left - by,
  right: box.right + by,
  top: box.top - by,
})

/** How far apart two group pills keep, in pixels: closer, the one with fewer notes is drawn as a dot. */
const PILL_GAP = 4

/** A group's dot where its pill does not fit, in pixels across its radius. */
const HUB_DOT = 4.5

/** Whether two boxes overlap. */
const overlapping = (one: Box, other: Box): boolean =>
  one.left < other.right &&
  other.left < one.right &&
  one.top < other.bottom &&
  other.top < one.bottom

/** How much a curve's turning past a quarter turn weighs, a radian at a time. */
const TURN = 30

/** The gap, in rows, between a phone's opened column and the notes from other groups below it, which holds their group's name. */
const GUEST_GAP = 0.65

/** A guest group's tag, in pixels. */
const TAG = 12

/** How much a link's crossing a spoke weighs: a line across a spoke reads as a knot in the fan (radial review, December 13, 2026). */
const CROSS = 3

/** Whether the segments `a`–`b` and `c`–`d` cross. */
const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const side = (p: Point, q: Point, r: Point): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

/** How many control points a side the search for a link's route tries across the drawing. */
const GRID = 8

/** A link's curve between its ends: the two control points of a cubic. */
interface Bend {
  first: Point
  second: Point
}

/** The point `at` of the way along a link's curve. */
const along = (from: Point, bend: Bend, to: Point, at: number): Point => {
  const rest = 1 - at
  const a = rest ** 3
  const b = 3 * rest ** 2 * at
  const c = 3 * rest * at ** 2
  const d = at ** 3
  return {
    x: a * from.x + b * bend.first.x + c * bend.second.x + d * to.x,
    y: a * from.y + b * bend.first.y + c * bend.second.y + d * to.y,
  }
}

/** How long a ping spreads and fades, in milliseconds. */
const PING_MS = 1500

/**
 * The most pings drawn at once. A burst past it, such as a page catching up
 * on a backlog, drops the oldest, so the drawing never strobes.
 */
const PINGS_MOST = 12

/** A note's dot, in pixels across its radius, from its size: a leaf about three, a hub about seven. */
const radiusOf = (size: number): number => 2.6 + Math.min(Math.max(size, 0), 10) * 0.45

/** A hub's circle, in pixels across its radius. */
const HUB_RADIUS = 13

/** A hub's pill, in pixels: its name and count with room each side, and its height; the middle group's a size larger. */
const pillOf = (
  name: string,
  count: number,
  middle: boolean,
  shrink = 1,
): { height: number; width: number } => {
  const font = (middle ? HUB_NAME + 1 : HUB_NAME) * shrink
  return {
    height: (middle ? 30 : 26) * shrink,
    // Bold names run wider than the plain measure; the count sits 6px after the name.
    width:
      pixelsOf(name, font) * 1.1 +
      6 +
      pixelsOf(String(count), COUNT * shrink) +
      (middle ? 30 : 26) * shrink,
  }
}

/** Text made safe to write into markup. */
const escaped = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (character) =>
      ({ "'": '&#39;', '"': '&quot;', '&': '&amp;', '<': '&lt;', '>': '&gt;' })[
        character
      ] as string,
  )

/**
 * How wide a name is drawn at `size` in the drawing's units, as the drawing
 * that last drew measures it, or `undefined` where nothing can measure.
 * **A name is measured as the drawing draws it**: at a fraction of a pixel
 * inside a scaled drawing, a browser rounds a face's size up, and the names
 * drew up to a quarter wider than any estimate by their characters or a
 * canvas at a whole size (memory map at 1,000 notes, December 14, 2026),
 * so names placed clear of each other overlapped.
 */
let measure: (text: string, size: number) => number | undefined = () => undefined

/**
 * How many pixels a unit of the drawing that last measured is, so a width
 * asked in pixels is measured at the size the drawing draws it: measured at
 * a whole pixel size, an opened group's names ran a tenth wider than their
 * room, off the frame's edge and under its controls (memory map,
 * December 17, 2026).
 */
let drawnScale = 1

/** The most widths a drawing keeps before the oldest are let go. */
const MEASURED_MOST = 4000

/** How wide a name is drawn: measured by the drawing where it can, and estimated by its characters where it cannot, as the other drivers estimate it. */
const widthOf = (text: string, size: number): number =>
  measure(text, size) ?? text.length * size * 0.56

/** How wide a name of `size` pixels is drawn, in pixels, measured at the size the drawing draws it. */
const pixelsOf = (text: string, size: number): number =>
  widthOf(text, size / drawnScale) * drawnScale

/** A name cut at a word to fit `width`, with an ellipsis where it was cut. */
const fitted = (text: string, width: number, size: number): string => {
  if (pixelsOf(text, size) <= width) {
    return text
  }
  let room = Math.max(1, Math.floor(width / (size * 0.56)) - 1)
  for (;;) {
    const cut = text.slice(0, room)
    const space = cut.lastIndexOf(' ')
    const shown = `${(space > 0 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, '').trimEnd()}…`
    /* The estimate's cut can still run wide in a wide face: shorter, a word at a time, until it fits. */
    if (room <= 1 || pixelsOf(shown, size) <= width) {
      return shown
    }
    room = space > 0 ? space : room - 1
  }
}

/** A name in at most `most` rows of `width` pixels, two unless asked, broken between words, the last cut to fit. */
export const rowsOf = (text: string, width: number, size = NAME, most = 2): string[] => {
  const words = text.split(' ')
  let first = ''
  while (
    words.length > 0 &&
    pixelsOf(first ? `${first} ${words[0]}` : (words[0] as string), size) <= width
  ) {
    first = first ? `${first} ${words.shift()}` : (words.shift() as string)
  }
  if (!first) {
    return [fitted(text, width, size)]
  }
  if (words.length === 0) {
    return [first]
  }
  return most > 2
    ? [first, ...rowsOf(words.join(' '), width, size, most - 1)]
    : [first, fitted(words.join(' '), width, size)]
}

/** Whether the reader asked for less motion. */
const still = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** The view: the point at the middle of the box, in the drawing's units, and how many pixels a unit is. */
interface View {
  scale: number
  x: number
  y: number
}

/**
 * Draws the graph of a `helix-graph` frame as a ring of groups, for a body
 * of knowledge such as a team's decisions or a company's memory. Pass it to
 * `connectGraph` with the element to draw in:
 *
 * ```js
 * import { connectGraph } from '@fusion.dev/helix-graph'
 * import { radialDriver } from '@fusion.dev/helix-graph/radial'
 *
 * connectGraph(frame, radialDriver(frame.querySelector('.drawing'), { center: 'Company' }))
 * ```
 *
 * **Each group is a hub on a ring**, in the order the frame lists its groups,
 * with its name and how many notes it holds, and **its notes fan out from
 * it**, joined to it by a fine spoke. The `center` group sits in the middle.
 * The layout is the driver's own: a note's `x` and `y` are not read.
 *
 * **Links are drawn for the selected note**, curved clear of the hub its
 * notes fan from, with the rest of the drawing stepped back; at rest the
 * spokes are the only lines, which keeps a dense body of notes readable.
 *
 * **`focus(group)` moves in on one group**: the other groups go, and its
 * notes open as a column beside its hub, a row apiece, each named after its
 * dot, so no name crowds another and no line crosses one.
 *
 * **SVG and nothing else**, as the isometric driver: the frame's list,
 * search, and keys work as they do with every driver, and on a narrow screen
 * the list is the way in. Drag to pan and use the wheel to zoom, as the
 * frame's `gestures` allows.
 *
 * **Experimental**: its API and its drawing can change.
 */
export const radialDriver = (
  container: HTMLElement,
  options: RadialDriverOptions = {},
): RadialDriver => {
  const svg = document.createElementNS(SVG, 'svg')
  /* The frame's list is what a reader reads the graph from, so the drawing
     is a picture beside it. */
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('data-helix-radial', '')
  /* **The words keep their own spacing.** A page's letter spacing is inherited
     as a length in pixels, and a unit here is tens of them, so a hundredth of
     an em set on the page drew these names on top of themselves or backwards. */
  svg.setAttribute('letter-spacing', 'normal')
  svg.setAttribute('word-spacing', 'normal')
  svg.style.cssText =
    'display:block;inline-size:100%;block-size:100%;overflow:hidden;user-select:none;-webkit-user-select:none'
  const layer = (name: string): SVGGElement => {
    const group = document.createElementNS(SVG, 'g')
    group.setAttribute('data-layer', name)
    svg.append(group)
    return group
  }
  const rings = layer('rings')
  const spokes = layer('spokes')
  const lines = layer('links')
  /* Sources, under the notes they back. */
  const backers = layer('sources')
  const notes = layer('notes')
  const hubs = layer('hubs')
  const names = layer('names')
  /* Over the names, for the second and a half a ping lasts, so it is seen. */
  const pings = layer('pings')
  /* A hidden name the drawing measures each name with, in its own face and units. */
  const probe = document.createElementNS(SVG, 'text')
  probe.setAttribute('visibility', 'hidden')
  probe.setAttribute('font-weight', '600')
  probe.setAttribute('aria-hidden', 'true')
  /* **No transition, whatever the page says.** A page's reduced motion reset
     that gives every element `transition-duration: 0.01ms` leaves the property
     at `all`, so a size set here had not arrived when it was measured: each
     name read as at 16 pixels, and hub pills drew 1,283 to 3,483 pixels wide
     (memory map, December 22, 2026). */
  probe.style.setProperty('transition', 'none', 'important')
  /* In the drawing itself, under its view, so it measures in the names' own units. */
  svg.append(probe)
  /** Each name's width by its face, size and text, kept until the drawing's scale changes how it rounds. */
  const widths = new Map<string, number>()
  const measureIn =
    (font: string) =>
    (text: string, size: number): number | undefined => {
      if (typeof probe.getComputedTextLength !== 'function' || !probe.isConnected) {
        return undefined
      }
      const key = `${font}|${size}|${text}`
      const known = widths.get(key)
      if (known !== undefined) {
        return known
      }
      probe.setAttribute('font-family', font)
      probe.setAttribute('font-size', String(size))
      probe.textContent = text
      const width = probe.getComputedTextLength()
      if (!Number.isFinite(width) || width <= 0) {
        return undefined
      }
      if (widths.size >= MEASURED_MOST) {
        widths.delete(widths.keys().next().value as string)
      }
      widths.set(key, width)
      return width
    }
  names.setAttribute('paint-order', 'stroke')
  names.setAttribute('stroke-linejoin', 'round')
  names.setAttribute('pointer-events', 'none')
  /* A ping is drawn over the notes and never takes a press: a reader pressing
     a note while it rings selects the note. */
  pings.setAttribute('pointer-events', 'none')
  container.append(svg)
  /* **A way back from a focused group on the canvas itself**, beside where
     the reader is looking: the legend's chip was the only one, and a reader
     who had not pressed it did not find it (radial review, December 13,
     2026). */
  const back = document.createElement('button')
  back.type = 'button'
  back.textContent = 'Back to All Groups'
  back.hidden = true
  back.dataset.radialBack = ''
  Object.assign(back.style, {
    borderRadius: '999px',
    borderStyle: 'solid',
    borderWidth: '1px',
    cursor: 'pointer',
    fontWeight: '500',
    insetBlockStart: `${BACK_INSET}px`,
    insetInlineStart: `${BACK_INSET}px`,
    position: 'absolute',
  })
  /* When a press on the drawing ended, until one starts on the way back. */
  let lifted: number | undefined
  back.addEventListener('pointerdown', () => {
    lifted = undefined
  })
  back.addEventListener('click', (event) => {
    /* **The click of the tap that opened the group is not a press here.** A
       touch sends it to whatever is under the finger once the finger lifts,
       and at a larger text size that is this button, so the group closed as it
       opened, in Chromium on December 30, 2026. A key's click has no `detail`. */
    if (event.detail > 0 && lifted !== undefined && event.timeStamp - lifted < PRESS_CLICK) {
      return
    }
    driver.focus(undefined)
  })
  if (getComputedStyle(container).position === 'static') {
    container.style.position = 'relative'
  }
  container.append(back)
  /**
   * The way back's box in the drawing's box, in pixels, while a group is
   * focused, so no name runs under it: a column framed again by a legend's
   * filter put its top name under the button (memory map, December 17,
   * 2026). Before the button has a layout, its size from its own text.
   */
  const backBox = (): Box | undefined => {
    if (focus === undefined) {
      return undefined
    }
    const at = back.getBoundingClientRect()
    const origin = container.getBoundingClientRect()
    if (at.width > 0 && at.height > 0) {
      return {
        bottom: at.bottom - origin.top,
        left: at.left - origin.left,
        right: at.right - origin.left,
        top: at.top - origin.top,
      }
    }
    return {
      bottom: BACK_INSET + backHeight(),
      left: BACK_INSET,
      right:
        BACK_INSET +
        pixelsOf(back.textContent ?? '', BACK_TEXT * textScale()) +
        24 * textScale() +
        2,
      top: BACK_INSET,
    }
  }

  const nodes = new Map<string, DrawnNode>()
  /* Each drawn link's chosen curve, kept until the layout or the scale moves. */
  const routes = new Map<string, Bend>()
  const links = new Map<string, DrawnLink>()
  let looks: GraphLooks | undefined
  let groups: readonly GraphGroup[] = []
  let hubAt = new Map<string, Point & { angle: number }>()
  let hovered: string | undefined
  /* The group whose pill or dot is under the pointer, whose pill is then drawn whole. */
  let hoveredHub: string | undefined
  let focus: string | undefined
  /* The group `highlight` picked out, which the others step back from while the view is on the whole ring. */
  let lit: string | undefined
  /* The sources `sources` gave, where each is drawn, the picked one, and who hears a press on one. */
  let sourceList: readonly RadialSource[] = []
  let sourceAt = new Map<string, Point>()
  let pickedSource: string | undefined
  let sourcePress: ((id: string) => void) | undefined
  /* What the sources were last drawn from, so a pan or a zoom leaves their markup alone and moves only their size. */
  let sourcesDrawn = ''
  let sourcesVersion = 0
  let looksVersion = 0
  let mode: ViewportGestureMode = 'free'
  let view: View = { scale: 24, x: 0, y: 0 }
  let framed = false
  /* The scale the whole ring was last framed at, which `namesByZoom` measures zooming in from. */
  let wholeScale: number | undefined
  /* Whether the view is gliding, when `namesByZoom` keeps the notes it named last: a glide back to the ring would name a burst on its way out, and a zoom button's glide would make them flicker. */
  let moving = false
  let zoomNamed = new Set<string>()
  let measured: { height: number; width: number } | undefined
  /* Where the names were last drawn, which a link keeps off: they hold their places through a selection. */
  let nameBoxes: Box[] = []
  let gliding = 0
  let press: ((id: string | undefined) => void) | undefined
  const held = gesturesHeld(container)

  const sizeOfBox = (): { height: number; width: number } => {
    const box = svg.getBoundingClientRect()
    return { height: box.height || 1, width: box.width || 1 }
  }

  /** How much smaller hub pills draw on a phone-wide drawing, so they leave the dots clear. */
  const shrink = (): number => {
    const { width } = sizeOfBox()
    return width > 1 && width < 480 ? PHONE_PILL : 1
  }

  /** How much larger than their own sizes the names are drawn, as the theme's text is. */
  const textScale = (): number => looks?.textScale ?? 1

  /** How tall the way back is: it grows with the names, and stays as easy to press where they are smaller. */
  const backHeight = (): number => BACK_HEIGHT * Math.max(1, textScale())

  /** Draws the way back as large as the names, before anything asks where it stands. */
  const sizeBack = (): void => {
    back.style.blockSize = `${backHeight()}px`
    back.style.fontSize = `${BACK_TEXT * textScale()}px`
    back.style.paddingInline = `${12 * textScale()}px`
  }
  sizeBack()

  /** How large a hub's pill is drawn against its own size. */
  const pillScale = (): number => shrink() * textScale()

  /** How large a name is drawn, in pixels, and one in an opened group. */
  const nameSize = (): number => NAME * textScale()
  const openedSize = (): number => (sizeOfBox().width >= 900 ? OPENED_NAME : NAME) * textScale()

  /** The widest a name runs, in pixels, before it is cut. */
  const widest = (): number => COLUMN * textScale()

  /**
   * How much wider than tall the ring is drawn, below 1 taller. **A wide drawing stretches
   * the ring across**, so the fans and their names use the width instead of
   * leaving a band empty either side: a round ring fitted to the height used
   * under half of a 1440 frame (radial review, December 13, 2026).
   */
  const stretch = (): number => {
    const { height, width } = sizeOfBox()
    if (height < 2 || width < 2 || (width >= LINKS_FROM && width < 900)) {
      return 1
    }
    const room = clearing()
    /* On a phone each hub's pill hangs half its width past the ring either side, so the ring has the width less the widest pill to stand in. */
    const pill =
      width < LINKS_FROM
        ? Math.max(
            0,
            ...groups.map(
              (group) => pillOf(group.name, countOf(group.name), false, pillScale()).width,
            ),
          )
        : 0
    const ratio =
      (width - room.left - room.right - pill) / Math.max(height - room.top - room.bottom, 1)
    /* A phone's ring has no names beside it, so it fills the width as it fills the height: wider than tall on a phone held sideways, and **taller than wide on one held upright**, so ten pills stand apart down its height instead of crowding its width (memory map at ten groups, December 14, 2026). */
    return width < LINKS_FROM
      ? Math.min(1.6, Math.max(0.55, ratio / 0.93))
      : Math.min(1.6, Math.max(1, ratio / 1.5))
  }

  /** Whether the drawing is a phone's: the list names its notes, and a focused group keeps its fan, unnamed. */
  const isNarrow = (): boolean => {
    const { width } = sizeOfBox()
    return width >= 2 && width < LINKS_FROM
  }

  /**
   * **On a phone at rest the ring is its groups alone**: the pills, with no
   * note dots, since twenty dots and seven pills did not fit a phone's
   * drawing and the dots carried nothing a reader could use. Pressing a pill
   * opens its group, and selecting a note opens the note's (radial review,
   * December 14, 2026).
   */
  const pillsOnly = (): boolean => isNarrow() && focus === undefined

  /**
   * What a phone's drawing leaves to the frame's list: `groups` at rest with
   * more groups than its ring draws, `group` with an opened group too long
   * for a column, and nothing otherwise.
   */
  const resting = (): 'group' | 'groups' | undefined => {
    if (!isNarrow()) {
      return undefined
    }
    if (focus === undefined) {
      const outer = groups.filter((group) => group.name !== options.center).length
      return options.phoneRingUpTo !== undefined && outer > options.phoneRingUpTo
        ? 'groups'
        : undefined
    }
    if (options.phoneColumnUpTo === undefined) {
      return undefined
    }
    /* A phone's column rows are never closer than two lines and a gap, so a group past what the drawing's height holds ran its names under the legend (memory map at 200 notes, December 14, 2026). */
    const { height } = sizeOfBox()
    const room = clearing()
    const fits = Math.max(
      1,
      Math.floor((height - 36 - room.top - room.bottom) / (PHONE_ROW * textScale())),
    )
    return countOf(focus) > Math.min(options.phoneColumnUpTo, fits) ? 'group' : undefined
  }

  /** Marks the frame with what the drawing leaves to its list, for the page to give the list the room. */
  const markFrame = (rest: 'group' | 'groups' | undefined): void => {
    const frame = container.closest('helix-graph, helix-headless-graph')
    if (!frame) {
      return
    }
    if (rest) {
      frame.setAttribute('data-radial-rest', rest)
    } else {
      frame.removeAttribute('data-radial-rest')
    }
  }

  /** Tells the frame which group is in view, which its legend marks. */
  const tellFrame = (): void => {
    const frame = container.closest('helix-graph, helix-headless-graph') as
      | (Element & { focusedGroup?: string | undefined })
      | null
    if (frame) {
      frame.focusedGroup = focus
    }
  }

  /** A note's group, as the frame last named the groups. */
  /* Each note's group by id, kept with the groups, so a drawing of a few thousand notes does not search every group for every note. */
  let groupBy = new Map<string, string>()
  const groupOf = (id: string): string | undefined => groupBy.get(id)

  /** The hub a note fans from: its group's, or the middle's. */
  const hubOf = (id: string): Point =>
    hubAt.get(groupOf(id) ?? options.center ?? '') ?? { x: 0, y: 0 }

  /**
   * **Each source sits just past the notes it backs**, on the side away from
   * their hub, a step out from the fan's tips, so a fact's pull requests and
   * decisions read as its own. A source backing several sits past where
   * they are together. Its spot is turned a little by its id, so the sources
   * of one fact do not stack. One that backs no drawn note is not drawn.
   */
  const placeSources = (): void => {
    sourcesVersion += 1
    sourceAt = new Map()
    for (const source of sourceList) {
      const backed = source.backs.flatMap((id) => {
        const node = nodes.get(id)
        return node ? [node] : []
      })
      const first = backed[0]
      if (!first) {
        continue
      }
      const hub = hubOf(first.id)
      const at = {
        x: backed.reduce((sum, one) => sum + one.x, 0) / backed.length,
        y: backed.reduce((sum, one) => sum + one.y, 0) / backed.length,
      }
      /* Outward from the middle of the ring where the hub is the middle's own. */
      const away =
        Math.hypot(at.x - hub.x, at.y - hub.y) > 0.01 ? { x: at.x - hub.x, y: at.y - hub.y } : at
      const length = Math.hypot(away.x, away.y) || 1
      const turn = (hashOf(source.id) - 0.5) * 0.9
      const out = SOURCE_STEP * (1 + hashOf(`${source.id}:out`) * 0.8)
      const ux = away.x / length
      const uy = away.y / length
      sourceAt.set(source.id, { x: at.x + ux * out - uy * turn, y: at.y + uy * out + ux * turn })
    }
  }

  /** Lays every note out again from the groups, which is the whole of the layout. */
  const layout = (): void => {
    const order = groups.map((group) => group.name)
    const laid = radialLayout(
      [...nodes.keys()].map((id) => ({ group: groupOf(id), id })),
      order,
      options.center,
      shrink() < 1 ? 1 : OUTER,
      sizeOfBox().width >= 900 ? 0.13 : PER_NOTE,
      stretch(),
      !isNarrow(),
    )
    hubAt = laid.hubs
    routes.clear()
    for (const [id, place] of laid.places) {
      const node = nodes.get(id)
      if (node) {
        nodes.set(id, { ...node, x: place.x, y: place.y })
      }
    }
    placeSources()
    opened()
  }

  /** Whether a phone's column of `rows`, each `row` pixels tall, shows whole: from the top of its first name to the end of its last, which may stand in the gap the room keeps at its ends. */
  const fitsPhone = (rows: number, row: number): boolean => {
    const room = clearing()
    return (
      (rows - 1) * row + PHONE_NAME * textScale() <= sizeOfBox().height - room.top - room.bottom + 8
    )
  }

  /** How far apart a focused group's column sets its notes, in pixels, and so how many pixels a unit is there. */
  const rowOf = (count: number): number => {
    const { height, width } = sizeOfBox()
    const room = clearing()
    const tall = height - 36 - room.top - room.bottom
    const times = textScale()
    /* A phone's names take two lines, so its rows are two lines and a gap apart. They close where guests join below, and as far as they need where that lets the whole column fit. */
    const whole = (tall + 36 - PHONE_NAME * times) / Math.max(count - 1, 1)
    if (isNarrow() && !fitsPhone(count, PHONE_ROW * times) && whole >= PHONE_TIGHT * times) {
      return Math.min(whole, PHONE_ROW * times)
    }
    const least = (isNarrow() ? (guests().length > 0 ? PHONE_TIGHT : PHONE_ROW) : 28) * times
    return Math.max(least, Math.min(tall / Math.max(count, 1), width >= 900 ? 72 : 52))
  }

  /** How many rows a phone's opened column of `rows` runs past the room it has: none where it fits. */
  const pastRoom = (rows: number): number => {
    if (!isNarrow()) {
      return 0
    }
    const row = rowOf(rows)
    const room = clearing()
    return fitsPhone(rows, row)
      ? 0
      : Math.max(0, rows - (sizeOfBox().height - room.top - room.bottom) / row)
  }

  /**
   * **A phone's column longer than its room fades out above the frame's own
   * parts**, and moving the view brings the rest in. It ran on under the zoom
   * controls and the legend, where a name could not be read. The list names
   * every note meanwhile.
   */
  const fadeColumn = (): void => {
    const extra = guests().length
    const rows = focus === undefined ? 0 : countOf(focus) + (extra ? extra + GUEST_GAP : 0)
    if (pastRoom(rows) === 0) {
      svg.style.maskImage = ''
      return
    }
    const room = clearing()
    const end = sizeOfBox().height - room.bottom
    svg.style.maskImage = `linear-gradient(transparent ${room.top - 8}px, #000 ${room.top}px, #000 ${end - FADE}px, transparent ${end}px)`
  }

  /**
   * How far an opened group's notes stand from their hub, in pixels: past the
   * end of its pill, whatever its name comes to, with room for the spokes.
   */
  const acrossOf = (group: string): number =>
    isNarrow()
      ? Math.max(
          64,
          pillOf(group, countOf(group), group === options.center, pillScale()).width / 2 + 24,
        )
      : Math.max(
          84,
          pillOf(group, countOf(group), group === options.center, pillScale()).width / 2 + 36,
        )

  /**
   * **A focused group opens as a column**: its hub at the start and its notes
   * one under another beside it, a row apiece, so each name has the width
   * after its dot and none crowds another. A fan's names crowded one another
   * and the zoom controls at 390, and their leaders zigzagged at 1440 (radial
   * review, December 13, 2026). The ring's own places come back when the
   * focus goes.
   */
  function opened(): void {
    if (focus === undefined) {
      return
    }
    const hub = hubAt.get(focus)
    /* By name, the order the frame's list holds them in beside it. */
    const members = [...nodes.values()]
      .filter((node) => groupOf(node.id) === focus)
      .sort((one, other) => one.label.localeCompare(other.label))
    if (!hub || members.length === 0) {
      return
    }
    /* **On a wide drawing the group opens either side of its hub**, the
       first half of the names to the left, set back from their dots, and
       the rest to the right, so the group sits in the middle: one column to
       the right left the drawing lopsided (radial review, December 13,
       2026). A phone, and a group of one, take one column to the right,
       each name up to two lines, since the controls moved to the bottom. */
    const sides = twoSided(members.length)
    const extra = guests().length
    const rows = sides
      ? Math.ceil(members.length / 2)
      : members.length + (extra ? extra + GUEST_GAP : 0)
    const across = acrossOf(focus) / rowOf(rows)
    /* A column longer than the room starts at its top, clear of the way back, beside a hub that stays in the middle of what shows. */
    const top = hub.y + pastRoom(rows) / 2
    const left = sides ? Math.ceil(members.length / 2) : 0
    members.forEach((node, index) => {
      const onLeft = index < left
      const row = onLeft ? index : index - left
      const count = onLeft ? left : members.length - left
      nodes.set(node.id, {
        ...node,
        x: hub.x + (onLeft ? -across : across),
        y: top + row - (count - 1) / 2,
      })
    })
    /* The guests follow the column after a gap that holds their group's name, which sets them apart as another group's. */
    guests().forEach((node, index) => {
      nodes.set(node.id, {
        ...node,
        x: hub.x + across,
        y: top + members.length - (members.length - 1) / 2 + GUEST_GAP + index,
      })
    })
  }

  /** Whether a focused group of `count` notes opens either side of its hub. */
  function twoSided(count: number): boolean {
    return count > 1 && sizeOfBox().width >= 900
  }

  /** Whether a note or a hub is outside the group the view is in, which fades it away. */
  const away = (group: string | undefined): boolean => focus !== undefined && group !== focus

  /**
   * **On a phone a selection's links to other groups join its opened
   * column**, below the group's own notes, each in its own group's color, so
   * the drawing shows what the note connects to and agrees with the list
   * (radial review, December 14, 2026).
   */
  const guest = (id: string): boolean => {
    const current = looks
    if (!current || !isNarrow() || focus === undefined || groupOf(id) === focus) {
      return false
    }
    const look = current.node(id)
    return (
      !look.hidden &&
      look.raised &&
      !look.selected &&
      [...nodes.keys()].some((one) => groupOf(one) === focus && current.node(one).selected)
    )
  }

  /** Whether a note is out of view: outside the opened group, unless it joins it as a guest. */
  const awayNote = (id: string): boolean => away(groupOf(id) ?? options.center) && !guest(id)

  /** Whether a group steps back for the one `highlight` picked out. */
  const dim = (group: string | undefined): boolean =>
    lit !== undefined && focus === undefined && group !== lit

  /** The notes a phone's opened column holds below its own, by name. */
  const guests = (): DrawnNode[] =>
    [...nodes.values()]
      .filter((node) => guest(node.id))
      .sort((one, other) => one.label.localeCompare(other.label))

  /** The box around the notes in `ids`, every note and hub where none are given, in the drawing's units. */
  const boundsOf = (ids?: readonly string[]): Box | undefined => {
    const points: Point[] = (
      ids ? ids.flatMap((id) => nodes.get(id) ?? []) : [...nodes.values()]
    ).map((node) => ({ x: node.x, y: node.y }))
    if (!ids) {
      points.push(...hubAt.values())
      /* The whole ring, so a sparse graph still sits in its circle. */
      points.push({ x: -RING, y: -RING }, { x: RING, y: RING })
    }
    if (points.length === 0) {
      return undefined
    }
    const xs = points.map((point) => point.x)
    const ys = points.map((point) => point.y)
    return {
      bottom: Math.max(...ys),
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
    }
  }

  /** The view that holds `box` in the drawing's box, with `side` pixels kept clear at the left and right. */
  const framing = (box: Box, side = 0): View => {
    const { height, width } = sizeOfBox()
    const room = clearing()
    const pad = width < 600 ? 24 : PADDING
    const across = Math.max(box.right - box.left, 0.001)
    const down = Math.max(box.bottom - box.top, 0.001)
    const wide = width - pad * 2 - side * 2 - room.left - room.right
    const tall = height - pad * 2 - room.top - room.bottom
    const scale = Math.min(Math.max(Math.min(wide / across, tall / down), SMALLEST), LARGEST)
    /* The box's middle goes to the middle of the room the frame's own parts leave. */
    const screen = {
      x: room.left + (width - room.left - room.right) / 2,
      y: room.top + (height - room.top - room.bottom) / 2,
    }
    return {
      scale,
      x: (box.left + box.right) / 2 - (screen.x - width / 2) / scale,
      y: (box.top + box.bottom) / 2 - (screen.y - height / 2) / scale,
    }
  }

  /**
   * The room the frame's legend takes along the top or bottom of the
   * drawing, in pixels, so the ring is framed in what is left. The zoom
   * controls take a corner on a wide drawing, where names keep clear of them
   * instead, and room of their own on a phone, with a legend or without.
   */
  const clearing = (): { bottom: number; left: number; right: number; top: number } => {
    const room = { bottom: 0, left: 0, right: 0, top: 0 }
    /* The way back from a focused group takes the top corner. */
    if (focus !== undefined) {
      room.top = BACK_INSET + backHeight() + 8
    }
    const frame = container.closest('helix-graph, helix-headless-graph')
    const origin = container.getBoundingClientRect()
    if (origin.width < 2) {
      return room
    }
    /* No legend, or one off the drawing, takes no room, and the controls below still do. */
    const at = frame?.shadowRoot?.querySelector('[part="legend"]')?.getBoundingClientRect()
    if (at && at.width > 0 && at.height > 0 && at.bottom > origin.top && at.top < origin.bottom) {
      if (at.top - origin.top > origin.height / 2) {
        room.bottom = origin.bottom - at.top + 8
      } else {
        room.top = Math.max(room.top, at.bottom - origin.top + 8)
      }
    }
    /* **On a phone the zoom controls keep a column**, so the ring is framed
       in the width beside them and its dots never sit under a button: in a
       corner they left the ring 60% of the width (radial review, December
       13, 2026). */
    if (origin.width < LINKS_FROM) {
      const controls = chromeOver(container).filter(
        /* The corner's by their middle: at a larger text size they start before the drawing's. */
        (box) => box.left + box.right > origin.width + 1 && box.top < origin.height,
      )
      const below = controls.filter((box) => box.top > origin.height / 2)
      if (below.length > 0) {
        /* Controls in a row at the bottom keep a band, which the selected note's name shares. */
        room.bottom = Math.max(
          room.bottom,
          origin.height - Math.min(...below.map((box) => box.top)) + 6,
        )
      } else {
        /* A phone keeps a band under the ring for the selected note's name. */
        room.bottom += CAPTION
        if (controls.length > 0) {
          room.right = origin.width - Math.min(...controls.map((box) => box.left)) + 4
        }
      }
    }
    return room
  }

  const drawRings = (): void => {
    const ink = looks?.quiet ?? 'currentColor'
    const opacity = focus === undefined ? 0.22 : 0
    /* Two guides, the middle's and the hubs'; one round the fans ran through their names. */
    const across = stretch()
    /* A stretched ring draws no guides: as ellipses they read as a distortion, and they ran through names. */
    rings.innerHTML = (across === 1 ? [0.3, HUB] : [])
      .map(
        (share) =>
          `<ellipse cx="0" cy="0" rx="${share * RING * across}" ry="${share * RING}" fill="none" stroke="${ink}" stroke-opacity="${opacity}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
      )
      .join('')
  }

  const drawSpokes = (): void => {
    if (!looks) {
      spokes.innerHTML = ''
      return
    }
    const current = looks
    const marks: string[] = []
    for (const [name, hub] of hubAt) {
      if (
        focus === undefined &&
        name !== (options.center ?? '') &&
        hubAt.has(options.center ?? '')
      ) {
        const middle = hubAt.get(options.center ?? '') as Point
        marks.push(
          `<line x1="${middle.x}" y1="${middle.y}" x2="${hub.x}" y2="${hub.y}" stroke="${current.quiet}" stroke-opacity="0.25" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
        )
      }
    }
    const selecting = [...nodes.keys()].some((id) => current.node(id).selected)
    /* **In a phone's column the selection's links are the only lines.** Its arcs
       run up the side the spokes come from, to the same dots, and the two read
       as a knot; the column under one pill already says whose notes they are. */
    const linked =
      focus !== undefined &&
      isNarrow() &&
      [...links.values()].some((link) => {
        const look = current.link(link.source, link.target)
        return look.raised && !look.hidden
      })
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      if (look.hidden || linked || pillsOnly()) {
        continue
      }
      const hub = hubOf(node.id)
      /* A guest's own hub is out of view, so its link is the one line that reaches it. */
      if (awayNote(node.id) || guest(node.id)) {
        continue
      }
      /* A linked note's spoke steps back too, so the link is the one strong line that reaches it. */
      const faded = (selecting && !look.selected) || dim(groupOf(node.id) ?? options.center)
      /* In an opened column every spoke leaves the pill's end, one anchor for all, not its middle. */
      const end =
        focus !== undefined && groupOf(node.id) === focus
          ? pillOf(focus, countOf(focus), focus === options.center, pillScale()).width /
            2 /
            view.scale
          : 0
      const start = node.x < hub.x ? hub.x - end : hub.x + end
      marks.push(
        `<line x1="${start}" y1="${hub.y}" x2="${node.x}" y2="${node.y}" stroke="${current.quiet}" stroke-opacity="${faded ? 0.08 : 0.45}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
      )
    }
    spokes.innerHTML = marks.join('')
  }

  const drawLinks = (): void => {
    /* **Links draw only where the drawing is wide enough to route them**: on
       a phone a link had no clear way between the pills and swung past the
       controls, and the list names the selection's links beside it. */
    const { width: across } = sizeOfBox()
    if (!looks || (across >= 2 && across < LINKS_FROM && focus === undefined)) {
      lines.innerHTML = ''
      return
    }
    const marks: string[] = []
    const margin = 4 / view.scale
    const walls = pills().map(({ box }) => box)
    /* Every drawn dot is a wall too, so a link never runs through another note. */
    const dots = [...nodes.values()]
      .filter((node) => !looks?.node(node.id).hidden && !awayNote(node.id))
      .map((node) => {
        /* Kept a little way off, so a link never seems to point at a dot it passes. */
        const r = (radiusOf(node.size) + 14) / view.scale
        return {
          box: { bottom: node.y + r, left: node.x - r, right: node.x + r, top: node.y - r },
          id: node.id,
        }
      })
    /* The spokes a line may cross: hub to note, and the center's hub to each other hub. */
    const middleHub = hubAt.get(options.center ?? '')
    const spokeLines: { ends: readonly string[]; from: Point; to: Point }[] = [
      ...[...nodes.values()]
        .filter((node) => !looks?.node(node.id).hidden && !awayNote(node.id))
        .map((node) => ({ ends: [node.id], from: hubOf(node.id), to: node as Point })),
      ...(middleHub && focus === undefined
        ? [...hubAt.entries()]
            .filter(([name]) => name !== (options.center ?? ''))
            .map(([, hub]) => ({
              ends: [] as string[],
              from: middleHub as Point,
              to: hub as Point,
            }))
        : []),
    ]
    /* How many of the curve's points fall on a pill, so a line can bend around one instead of through it. */
    const hits = (from: Point, bend: Bend, to: Point, ends: readonly string[]): number => {
      /* A pill weighs most: a line through one reads as a link to its group. A name or a dot only crowds. */
      const blocks: [Box, number][] = [
        ...walls.map((box): [Box, number] => [grown(box, CLEAR / view.scale), 16]),
        ...nameBoxes.map((box): [Box, number] => [box, 8]),
        ...dots.filter((dot) => !ends.includes(dot.id)).map((dot): [Box, number] => [dot.box, 4]),
      ]
      let count = 0
      /* A long way round costs too, so of two clear curves the plainer one wins. */
      let run = 0
      let last = from
      /* So does turning: a hook into a dot reads as a knot, not a link. */
      let turned = 0
      let heading: number | undefined
      /* And a sharp corner most of all: a curve should sweep, not kink. */
      let sharpest = 0
      for (let step = 1; step <= 24; step += 1) {
        const at = step / 24
        const { x, y } = along(from, bend, to, at)
        run += Math.hypot(x - last.x, y - last.y)
        const toward = Math.atan2(y - last.y, x - last.x)
        if (heading !== undefined) {
          const bent = Math.abs(Math.atan2(Math.sin(toward - heading), Math.cos(toward - heading)))
          turned += bent
          sharpest = Math.max(sharpest, bent)
        }
        heading = toward
        for (const spoke of spokeLines) {
          if (
            !spoke.ends.some((end) => ends.includes(end)) &&
            crosses(last, { x, y }, spoke.from, spoke.to)
          ) {
            count += CROSS
          }
        }
        last = { x, y }
        /* The ends are left out: a line leaves a dot that may sit beside a pill. */
        if (step < 2 || step > 22) {
          continue
        }
        for (const [box, weight] of blocks) {
          if (
            x > box.left - margin &&
            x < box.right + margin &&
            y > box.top - margin &&
            y < box.bottom + margin
          ) {
            count += weight
          }
        }
      }
      const chord = Math.hypot(to.x - from.x, to.y - from.y) || 1
      return (
        count +
        (run / chord - 1) * DETOUR +
        Math.max(0, turned - Math.PI / 2) * TURN +
        Math.max(0, sharpest - 0.3) * TURN * 8
      )
    }
    /* Control points across the drawing, for curves no bow or turn found clear. */
    const spread = boundsOf()
    const grid: Point[] = []
    if (spread) {
      for (let row = 0; row < GRID; row += 1) {
        for (let column = 0; column < GRID; column += 1) {
          grid.push({
            x: spread.left + ((spread.right - spread.left) * column) / (GRID - 1),
            y: spread.top + ((spread.bottom - spread.top) * row) / (GRID - 1),
          })
        }
      }
    }
    for (const link of links.values()) {
      const look = looks.link(link.source, link.target)
      /* Only the selection's links: the spokes carry the drawing at rest. */
      if (look.hidden || !look.raised) {
        continue
      }
      const from = nodes.get(link.source)
      const to = nodes.get(link.target)
      if (!from || !to) {
        continue
      }
      /* The bow clear of the hub first, then bows either side of the line, deeper each time, until one misses every pill. */
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
      const normal = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length }
      const tries = [
        bowFrom(from, to, hubOf(link.source), (HUB_RADIUS * 3) / view.scale),
        ...Array.from(
          { length: 32 },
          (_, index) => (index % 2 ? -1 : 1) * 0.1 * (1 + (index >> 1)),
        ).map((share) => ({
          x: middle.x + normal.x * share * length,
          y: middle.y + normal.y * share * length,
        })),
        /* Through the open middle, between two hubs' spokes, where no name sits. */
        ...[...hubAt.values()]
          .filter((hub) => hub.x !== 0 || hub.y !== 0)
          .flatMap((hub) => {
            const turn = Math.PI / Math.max(hubAt.size - 1, 1)
            return [hub.angle - turn, hub.angle + turn].flatMap((angle) =>
              [0.25, 0.4, 0.55].map((share) => polar(angle, share)),
            )
          }),
        /* Round the outside of the ring, past every fan, where no bow beside the line is clear. */
        ...[1.05, 1.2, 1.35].map((share) => {
          const angle = Math.atan2(middle.y, middle.x)
          const out = Math.max(Math.hypot(from.x, from.y), Math.hypot(to.x, to.y)) * share
          return { x: Math.cos(angle) * out, y: Math.sin(angle) * out }
        }),
      ]
      /* Then curves that first leave the note outward from its hub, clear of its own pill, before they turn. */
      const own = hubOf(link.source)
      const away = { x: from.x - own.x, y: from.y - own.y }
      const reach = Math.hypot(away.x, away.y) || 1
      const leaving = [0.3, 0.5].flatMap((share) => {
        const first = {
          x: from.x + (away.x / reach) * share * length,
          y: from.y + (away.y / reach) * share * length,
        }
        return tries.map((one): Bend => ({ first, second: one }))
      })
      /* And curves that arrive along the target's spoke, from its hub's side, so the line lands on the dot without a hook. */
      const theirs = hubOf(link.target)
      const inward = { x: theirs.x - to.x, y: theirs.y - to.y }
      const inwardReach = Math.hypot(inward.x, inward.y) || 1
      const arriving = [0.25, 0.45].flatMap((share) => {
        const second = {
          x: to.x + (inward.x / inwardReach) * share * length,
          y: to.y + (inward.y / inwardReach) * share * length,
        }
        /* Leaving straight down, up or across, which drops a line between two pills. */
        const straight = [
          { x: 0, y: 1 },
          { x: 0, y: -1 },
          { x: 1, y: 0 },
          { x: -1, y: 0 },
        ].flatMap((way) =>
          [0.3, 0.55].map((out) => ({
            x: from.x + way.x * out * length,
            y: from.y + way.y * out * length,
          })),
        )
        return [0.3, 0.5].flatMap((out) => [
          ...grid.map((first): Bend => ({ first, second })),
          ...straight.map((first): Bend => ({ first, second })),
          {
            first: {
              x: from.x + (away.x / reach) * out * length,
              y: from.y + (away.y / reach) * out * length,
            },
            second,
          },
        ])
      })
      const bends: Bend[] = [
        ...tries.map(
          (one): Bend => ({
            first: {
              x: from.x + ((one.x - from.x) * 2) / 3,
              y: from.y + ((one.y - from.y) * 2) / 3,
            },
            second: { x: to.x + ((one.x - to.x) * 2) / 3, y: to.y + ((one.y - to.y) * 2) / 3 },
          }),
        ),
        ...leaving,
        ...arriving,
        ...grid.flatMap((first) => grid.map((second): Bend => ({ first, second }))),
      ]
      const key = `${link.source}>${link.target}@${view.scale.toFixed(2)}:${nameBoxes.length}`
      let bend = routes.get(key)
      /* **On a phone an opened column's links bow to the left of its dots**,
         each its own arc, deeper the further it reaches, so two links read as
         two and not as one line down the column (radial review, December 14,
         2026). */
      if (!bend && isNarrow() && focus !== undefined) {
        const reach = Math.abs(to.y - from.y)
        const out = Math.min(reach * 0.55, 44 / view.scale) + 10 / view.scale
        const x = Math.min(from.x, to.x) - out
        bend = {
          first: { x, y: from.y + (to.y - from.y) * 0.15 },
          second: { x, y: to.y - (to.y - from.y) * 0.15 },
        }
        routes.set(key, bend)
      }
      if (!bend) {
        let least = Infinity
        /* Which side of the line from one end to the other a point is on. */
        const sideOf = (point: Point): number =>
          (to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x)
        const slack = (length * length) / 50
        for (const one of bends) {
          /* **One bend, never an S**: control points either side of the line make a curve that bows out and back (radial review, December 14, 2026). */
          if (sideOf(one.first) * sideOf(one.second) < -slack * slack) {
            continue
          }
          /* A second control point behind the first folds the curve back on itself, a cusp, never a sweep. */
          if (
            (one.second.x - one.first.x) * (to.x - from.x) +
              (one.second.y - one.first.y) * (to.y - from.y) <
            0
          ) {
            continue
          }
          const count = hits(from, one, to, [link.source, link.target])
          if (count < least) {
            least = count
            bend = one
          }
        }
        bend ??= bends[0] as Bend
        routes.set(key, bend)
      }
      /* The line starts and ends at the dots' edges, outside the ring a selected note wears, never across it. */
      const trim = (end: DrawnNode, toward: Point): Point => {
        const r = (radiusOf(end.size) + 4) / view.scale
        const dx = toward.x - end.x
        const dy = toward.y - end.y
        const reach = Math.hypot(dx, dy) || 1
        return { x: end.x + (dx / reach) * r, y: end.y + (dy / reach) * r }
      }
      const start = trim(from, bend.first)
      const stop = trim(to, bend.second)
      const d = `M${start.x} ${start.y}C${bend.first.x} ${bend.first.y} ${bend.second.x} ${bend.second.y} ${stop.x} ${stop.y}`
      /* A halo of the ground under the line, so where it passes a spoke or a pill's edge it reads as its own. */
      marks.push(
        `<path d="${d}" fill="none" stroke="${looks.ground}" stroke-linecap="round" stroke-width="5" vector-effect="non-scaling-stroke"/>`,
        `<path d="${d}" fill="none" stroke="${look.color}" stroke-linecap="round" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`,
      )
    }
    lines.innerHTML = marks.join('')
  }

  /**
   * **A note in question wears a dashed ring in the accent**, just outside
   * its dot, whatever its dot is: the one mark on a fact that is not the ink,
   * as the brain prototype drew a contest.
   */
  const contested = (node: DrawnNode, r: number): string =>
    `<circle cx="${node.x}" cy="${node.y}" r="${r + 3.5 / view.scale}" fill="none" stroke="${looks?.mark ?? looks?.ink ?? 'currentColor'}" stroke-width="1.2" stroke-dasharray="2 2.5" vector-effect="non-scaling-stroke"/>`

  /**
   * **A source is a small, faint dot**, under the notes: filled in the
   * accent where its tone is `accent`, as a pull request's is; a ring where
   * its shape is one, as a queue row's is, in the quiet ink; and otherwise the
   * ink, as a decision's. The picked one grows, is ringed, is named, and is
   * joined to the notes it backs. In a focused group the sources go with the
   * rest of the ring.
   */
  const drawSources = (): void => {
    const current = looks
    if (!current || focus !== undefined || pillsOnly() || sourceList.length === 0) {
      backers.innerHTML = ''
      sourcesDrawn = ''
      return
    }
    /* **A few thousand sources keep their pace**: each dot's size is a
       number of pixels times `--u`, a unit in pixels, so a pan or a zoom sets
       `--u` and the markup stays; it is written again only when what it is
       drawn from changes, or while one is picked and named. */
    backers.style.setProperty('--u', String(1 / view.scale))
    const key = `${sourcesVersion}|${looksVersion}|${lit}|${pickedSource}|${isNarrow()}`
    if (pickedSource === undefined && key === sourcesDrawn) {
      return
    }
    sourcesDrawn = key
    const marks: string[] = []
    const reach = isNarrow() ? 12 : 7
    let picked: { at: Point; source: RadialSource } | undefined
    for (const source of sourceList) {
      const at = sourceAt.get(source.id)
      if (!at || source.backs.every((id) => current.node(id).hidden || !nodes.has(id))) {
        continue
      }
      const chosen = source.id === pickedSource
      if (chosen) {
        picked = { at, source }
      }
      const hollow = source.shape === 'ring'
      const accent = source.tone === 'accent'
      const color = accent ? (current.mark ?? current.ink) : hollow ? current.quiet : current.ink
      const r = (accent || hollow ? SOURCE_DOT : DECISION_DOT) + (chosen ? 2 : 0)
      const opacity = chosen ? 1 : hollow ? 0.55 : accent ? 0.6 : 0.4
      const size = (px: number) => `style="r:calc(var(--u) * ${px}px)"`
      const dot = hollow
        ? `<circle cx="${at.x}" cy="${at.y}" ${size(r)} fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="1" vector-effect="non-scaling-stroke"/>`
        : `<circle cx="${at.x}" cy="${at.y}" ${size(r)} fill="${color}" fill-opacity="${opacity}"/>`
      const ring = chosen
        ? `<circle cx="${at.x}" cy="${at.y}" ${size(r + 4)} fill="none" stroke="${current.mark ?? current.ink}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`
        : ''
      const faded = dim(groupOf(source.backs[0] ?? '') ?? options.center)
      marks.push(
        `<g data-source="${escaped(source.id)}" style="cursor:pointer"${faded ? ' opacity="0.25"' : ''}><circle cx="${at.x}" cy="${at.y}" ${size(r + reach)} fill="transparent"/>${dot}${ring}</g>`,
      )
    }
    /* The picked source's links to the notes it backs, under the dots, and its name beside it. */
    if (picked) {
      const { at, source } = picked
      const links = source.backs
        .map((id) => nodes.get(id))
        .filter((node): node is DrawnNode => node !== undefined)
        .map(
          (node) =>
            `<line x1="${at.x}" y1="${at.y}" x2="${node.x}" y2="${node.y}" stroke="${current.mark ?? current.ink}" stroke-opacity="0.75" stroke-width="1.1" vector-effect="non-scaling-stroke"/>`,
        )
      const size = nameSize() / view.scale
      /* **Named on the side away from its hub**, out past the fan, where a name to the hub's side ran into its pill (the owner's map, December 17, 2026), and cut to the room before the frame's edge there. */
      const hub = hubOf(source.backs.find((id) => nodes.has(id)) ?? '')
      const outward = at.x >= hub.x
      const { width } = sizeOfBox()
      const edge = outward ? view.x + width / 2 / view.scale : view.x - width / 2 / view.scale
      const room = width < 2 ? widest() : Math.max(0, Math.abs(edge - at.x) * view.scale - 20)
      const label = fitted(source.label, Math.min(widest(), room), nameSize())
      marks.unshift(...links)
      marks.push(
        `<text x="${at.x + ((outward ? 1 : -1) * 8) / view.scale}" y="${at.y + size * 0.35}" text-anchor="${outward ? 'start' : 'end'}" font-size="${size}" font-weight="600" fill="${current.ink}" stroke="${current.ground}" stroke-width="${6 / view.scale}" paint-order="stroke" stroke-linejoin="round" font-family="${current.font}" pointer-events="none">${escaped(label)}</text>`,
      )
    }
    backers.innerHTML = marks.join('')
  }

  const drawNotes = (): void => {
    if (!looks || resting()) {
      notes.innerHTML = ''
      return
    }
    const current = looks
    const marks: string[] = []
    const selecting = [...nodes.keys()].some((id) => current.node(id).selected)
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      if (look.hidden || pillsOnly()) {
        continue
      }
      if (awayNote(node.id)) {
        continue
      }
      const r = radiusOf(node.size) / view.scale
      /* **A held note is a ring in its own color**, the ground through it, as an outlined one is. */
      const hollow = look.emphasis === 'outlined' || look.shape === 'ring'
      const fill = hollow ? current.ground : look.color
      const ringed = look.selected ? 2 : node.id === hovered || look.keyed ? 1.5 : 0
      /* **A note the selection links to wears a thin ring in its own color**
         on a wide drawing, beside its link. Not on a phone: there the rings of
         a fan's neighbors met in one blob (radial review, December 13, 2026). */
      const linked =
        !look.selected && look.raised && selecting && (!isNarrow() || focus !== undefined)
      const ring =
        ringed > 0
          ? `<circle cx="${node.x}" cy="${node.y}" r="${r + 5 / view.scale}" fill="none" stroke="${look.selected ? (current.mark ?? current.ink) : current.ink}" stroke-width="${ringed}" vector-effect="non-scaling-stroke"/>`
          : linked
            ? `<circle cx="${node.x}" cy="${node.y}" r="${r + 4 / view.scale}" fill="none" stroke="${look.color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`
            : ''
      /* A hit area wider than the dot, so a small note is easy to press: wider on a phone, where a finger presses it. */
      const reach = (isNarrow() ? 14 : 8) / view.scale
      marks.push(
        `<g data-id="${escaped(node.id)}" style="cursor:pointer"${dim(groupOf(node.id) ?? options.center) ? ' opacity="0.25"' : ''}><circle cx="${node.x}" cy="${node.y}" r="${r + reach}" fill="transparent"/><circle cx="${node.x}" cy="${node.y}" r="${r}" fill="${fill}" stroke="${look.color}" stroke-width="${hollow ? 1.4 : 0}" vector-effect="non-scaling-stroke"/>${look.shape === 'dashed-ring' ? contested(node, r) : ''}${ring}</g>`,
      )
    }
    notes.innerHTML = marks.join('')
  }

  /** How many notes a hub holds, as the frame shows them. */
  const countOf = (name: string): number => {
    const group = groups.find((one) => one.name === name)
    const current = looks
    return group && current
      ? group.ids.filter((id) => nodes.has(id) && !current.node(id).hidden).length
      : 0
  }

  /**
   * The groups whose pills are drawn whole whatever they cover: the opened
   * one, the one under the pointer, and the groups of the selected note and
   * the note under the pointer, since a reader asked about each.
   */
  const asked = (): Set<string> => {
    const out = new Set<string>()
    for (const one of [focus, hoveredHub, hovered === undefined ? undefined : groupOf(hovered)]) {
      if (one !== undefined) {
        out.add(one)
      }
    }
    const current = looks
    if (current) {
      for (const id of nodes.keys()) {
        if (current.node(id).selected) {
          const group = groupOf(id)
          if (group !== undefined) {
            out.add(group)
          }
        }
      }
    }
    return out
  }

  /**
   * The pill each hub is drawn as, in the drawing's units, and the hubs
   * drawn as a dot instead.
   *
   * **A pill is drawn only where it fits**: at 25 groups the pills at the
   * ring's foot overlapped, and at 60 they stacked into a wall no name could be
   * read in (memory map, December 14, 2026). The middle's pill comes first,
   * then those a reader asked about, then the rest from the most notes down,
   * each kept where it stays `PILL_GAP` clear of every pill kept before it,
   * measured as the drawing draws it, so the rule holds at any width. A
   * group left out is a dot in its color on the ring, which the legend names;
   * pointing at it, opening it, or selecting one of its notes draws its pill,
   * over the rest.
   */
  const pillPlan = (): {
    dots: { at: Point; name: string }[]
    pills: { box: Box; name: string }[]
  } => {
    const all = drawnPills()
    /* Not judged before the drawing has a size: unmeasured, every pill overlaps every other, and none would be drawn. */
    if (svg.getBoundingClientRect().width <= 1) {
      return { dots: [], pills: all }
    }
    const wanted = asked()
    const rank = (name: string): number => (name === options.center ? 0 : wanted.has(name) ? 1 : 2)
    const order = [...all].sort(
      (one, other) => rank(one.name) - rank(other.name) || countOf(other.name) - countOf(one.name),
    )
    const gap = PILL_GAP / view.scale
    const kept: { box: Box; name: string }[] = []
    const dots: { at: Point; name: string }[] = []
    for (const pill of order) {
      const always = pill.name === options.center || wanted.has(pill.name)
      if (always || !kept.some((one) => overlapping(grown(one.box, gap), pill.box))) {
        kept.push(pill)
      } else {
        const hub = hubAt.get(pill.name)
        if (hub) {
          dots.push({ at: hub, name: pill.name })
        }
      }
    }
    /* Drawn in the order they came, so the pills a reader asked about are drawn last, over the rest. */
    const drawn = all
      .filter((pill) => kept.includes(pill) && !wanted.has(pill.name))
      .concat(kept.filter((pill) => wanted.has(pill.name) && pill.name !== options.center))
    const middle = kept.find((pill) => pill.name === options.center)
    return {
      dots,
      pills:
        middle && wanted.has(middle.name)
          ? [...drawn.filter((pill) => pill !== middle), middle]
          : drawn,
    }
  }

  /** The pills drawn, in the drawing's units: the ones `pillPlan` keeps. */
  const pills = (): { box: Box; name: string }[] => pillPlan().pills

  /** The pill each hub would be drawn as, in the drawing's units: its name and how many notes it holds, in one shape. */
  const drawnPills = (): { box: Box; name: string }[] => {
    const out: { box: Box; name: string }[] = []
    for (const [name, hub] of hubAt) {
      if ((!groups.some((group) => group.name === name) && name !== options.center) || away(name)) {
        continue
      }
      /* On a phone the middle pill is the size of the rest, so it does not crowd its neighbors. */
      const size = pillOf(name, countOf(name), name === options.center && !isNarrow(), pillScale())
      const half = { x: size.width / 2 / view.scale, y: size.height / 2 / view.scale }
      out.push({
        box: {
          bottom: hub.y + half.y,
          left: hub.x - half.x,
          right: hub.x + half.x,
          top: hub.y - half.y,
        },
        name,
      })
    }
    return out
  }

  const drawHubs = (): void => {
    if (!looks || options.hubLabels === false) {
      hubs.innerHTML = ''
      return
    }
    const current = looks
    measure = measureIn(current.font)
    drawnScale = view.scale
    const marks: string[] = []
    const plan = pillPlan()
    /* The groups whose pills do not fit, a dot apiece under the pills, which a press opens as a pill does. */
    for (const { at, name } of plan.dots) {
      const group = groups.find((one) => one.name === name)
      const color = group?.color ?? current.ink
      marks.push(
        `<g data-hub="${escaped(name)}" data-hub-dot="" style="cursor:pointer"><circle cx="${at.x}" cy="${at.y}" r="${HUB_DOT / view.scale}" fill="${color}" fill-opacity="${group?.faded || dim(name) ? 0.45 : 1}" stroke="${current.ground}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></g>`,
      )
    }
    for (const { box, name } of plan.pills) {
      const group = groups.find((one) => one.name === name)
      const middle = name === options.center && !isNarrow()
      /* The opened group's pill, or on the whole ring the one `highlight` picked out, filled in its color. */
      const on = focus === name || (focus === undefined && lit === name)
      const color = group?.color ?? current.ink
      const small = pillScale()
      const font = ((middle ? HUB_NAME + 1 : HUB_NAME) * small) / view.scale
      const y = (box.top + box.bottom) / 2
      marks.push(
        `<g data-hub="${escaped(name)}" style="cursor:pointer"><rect x="${box.left}" y="${box.top}" width="${box.right - box.left}" height="${box.bottom - box.top}" rx="${(box.bottom - box.top) / 2}" fill="${on ? color : middle ? `color-mix(in srgb, ${color} ${MIDDLE_TINT}%, ${current.ground})` : current.ground}" stroke="${color}" stroke-opacity="${group?.faded || dim(name) ? 0.55 : 1}" stroke-width="${middle ? 1.75 : 1.5}" vector-effect="non-scaling-stroke"/><text fill-opacity="${group?.faded || dim(name) ? 0.68 : 1}" x="${(box.left + box.right) / 2}" y="${y}" dy="0.35em" text-anchor="middle" font-family="${current.font}" font-size="${font}" font-weight="600" fill="${on ? current.ground : current.ink}">${escaped(name)}<tspan data-count="" dx="${(6 * small) / view.scale}" font-size="${(COUNT * small) / view.scale}" font-weight="500" fill="${on ? current.ground : current.quiet}">${countOf(name)}</tspan></text></g>`,
      )
    }
    hubs.innerHTML = marks.join('')
  }

  /**
   * The names: each hub's under its circle; the selected note's and the
   * hovered one's always; the rest outward beside their dots where they do
   * not cover a name already drawn. In a focused group, each name follows
   * its dot in the opened column instead.
   */
  function drawNames(): void {
    if (!looks || resting()) {
      names.innerHTML = ''
      return
    }
    const current = looks
    measure = measureIn(current.font)
    drawnScale = view.scale
    const size = nameSize() / view.scale
    const halo = 3 / view.scale
    /* The frame's own controls and panel, in the drawing's units, so a name never runs under them. */
    const { height, width } = sizeOfBox()
    const toDrawing = (box: Box): Box => ({
      bottom: view.y + (box.bottom - height / 2) / view.scale,
      left: view.x + (box.left - width / 2) / view.scale,
      right: view.x + (box.right - width / 2) / view.scale,
      top: view.y + (box.top - height / 2) / view.scale,
    })
    const way = backBox()
    const chrome = [...chromeOver(container), ...(way ? [way] : [])].map(toDrawing)
    const inside = (box: Box): boolean => {
      const edge = toDrawing({ bottom: height - 4, left: 4, right: width - 4, top: 4 })
      return (
        box.left >= edge.left &&
        box.right <= edge.right &&
        box.top >= edge.top &&
        box.bottom <= edge.bottom
      )
    }
    /* On a narrow screen the frame's list carries the notes' names, the selection's and its links' included, and the ring keeps its hubs'. */
    const narrow = width >= 2 && width < 480
    const taken: Box[] = [...chrome]
    const marks: string[] = []
    const drawn: Box[] = []
    const name = (
      text: string,
      x: number,
      y: number,
      anchor: 'end' | 'middle' | 'start',
      strong: boolean,
      font = size,
      faint = false,
      /* The note a press on the name selects, where a name is as much the note as its dot is. */
      presses?: string,
    ): void => {
      /* **A halo of the ground behind the glyphs, and no plate**, so a line
         that passes under a name never crosses its text, and on a glass or
         transparent frame no box shows round each name (the owner's map,
         December 17, 2026). The names layer paints the stroke first. */
      const wide = widthOf(text, font)
      const left = anchor === 'start' ? x : anchor === 'end' ? x - wide : x - wide / 2
      drawn.push({ bottom: y + font * 0.32, left, right: left + wide, top: y - font * 0.92 })
      marks.push(
        `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${font}" font-weight="${strong ? 600 : 500}" fill="${strong ? current.ink : current.quiet}" fill-opacity="${faint ? 0.7 : 1}" stroke="${current.ground}" stroke-width="${halo * 2}"${presses === undefined ? '' : ` data-id="${escaped(presses)}" pointer-events="all" style="cursor:pointer"`}>${escaped(text)}</text>`,
      )
    }
    /* Each hub's pill is taken space: a name never covers one. */
    // A pill keeps 4px clear around it, so no name touches its edge.
    const margin = 4 / view.scale
    /* Every drawn dot is taken too, so no name covers a note. */
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      if (look.hidden || awayNote(node.id)) {
        continue
      }
      const r = (radiusOf(node.size) + 2) / view.scale
      taken.push({ bottom: node.y + r, left: node.x - r, right: node.x + r, top: node.y - r })
    }
    const pillBoxes = pills().map(({ box }) => box)
    /* What is read: the pills, and each name as it is placed. */
    const words: Box[] = pillBoxes.map((box) => ({
      bottom: box.bottom + margin,
      left: box.left - margin,
      right: box.right + margin,
      top: box.top - margin,
    }))
    taken.push(...words)
    /* The spokes drawn now, hub to dot, so no name sits across one. */
    const spokeLines: [Point, Point][] = []
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      const group = groupOf(node.id) ?? options.center
      if (look.hidden || away(group)) {
        continue
      }
      spokeLines.push([hubOf(node.id), node])
    }
    const crossesSpoke = (box: Box): boolean =>
      spokeLines.some(([from, to]) => {
        for (let step = 1; step < 48; step += 1) {
          const x = from.x + ((to.x - from.x) * step) / 48
          const y = from.y + ((to.y - from.y) * step) / 48
          if (x > box.left && x < box.right && y > box.top && y < box.bottom) {
            return true
          }
        }
        return false
      })
    /* Whether a leader from a dot to its name stays off every pill. */
    const leaderClear = (from: Point, to: Point): boolean => {
      for (let step = 1; step < 16; step += 1) {
        const x = from.x + ((to.x - from.x) * step) / 16
        const y = from.y + ((to.y - from.y) * step) / 16
        if (
          pillBoxes.some((box) => x > box.left && x < box.right && y > box.top && y < box.bottom)
        ) {
          return false
        }
      }
      return true
    }
    const focused = focus !== undefined && hubAt.has(focus)
    if (focused) {
      /* The opened column: each name after its dot, in up to three rows of the width left before the frame's edge or its controls. */
      /* **On a wide drawing the opened group is set larger**, so moving in reads as moving in, not only as the ring going (radial review, December 13, 2026). */
      const font = openedSize()
      const big = font / view.scale
      const line = big * 1.25
      const controls = [...chromeOver(container), ...(way ? [way] : [])]
      /* **A crowded column names each note in one line**, and more as the
         view moves in: the rows a name takes are the rows its place holds,
         a unit of the drawing apart, after a gap, so 44 notes of two lines
         at once no longer read as a wall of text (the owner's map, December
         17, 2026). The note under the pointer, keyed or selected is named in
         full, over its neighbors. */
      const most = Math.max(
        1,
        Math.min(narrow ? 2 : 3, Math.floor((view.scale - font * 0.8) / (font * 1.25))),
      )
      const column = [...nodes.values()].filter((node) => {
        const look = current.node(node.id)
        return (groupOf(node.id) === focus || guest(node.id)) && !look.hidden
      })
      /* The named in full first, and a row beside one that its lines would cover is left unnamed, since no plate hides it. */
      const whole = (id: string): boolean => {
        const look = current.node(id)
        return look.selected || look.keyed === true || id === hovered
      }
      column.sort((one, other) => Number(whole(other.id)) - Number(whole(one.id)))
      const covered: Box[] = []
      for (const node of column) {
        const look = current.node(node.id)
        const lines = whole(node.id) ? (narrow ? 2 : 3) : most
        /* Clear of the ring a selected or linked note wears. */
        const gap = (radiusOf(node.size) + 11) / view.scale
        const onLeft = node.x < (hubAt.get(focus as string)?.x ?? node.x)
        const x = onLeft ? node.x - gap : node.x + gap
        const screenX = (x - view.x) * view.scale + width / 2
        const screenY = (node.y - view.y) * view.scale + height / 2
        /* Only controls level with the name's own lines, as many as it takes at full width, cut it short. */
        const full = rowsOf(node.label, onLeft ? screenX - 12 : width - 12 - screenX, font, lines)
        const half = (font * 1.25 * (full.length - 1)) / 2 + font * 0.6
        const level = controls.filter(
          (one) => one.top < screenY + half && one.bottom > screenY - half,
        )
        const stop = Math.min(
          width - 12,
          ...level.filter((one) => one.left > screenX).map((one) => one.left - 10),
        )
        const start = Math.max(
          12,
          ...level.filter((one) => one.right < screenX).map((one) => one.right + 10),
        )
        /* A box with no layout yet gives each name the widest column. */
        const room = onLeft ? screenX - start : stop - screenX
        const rows =
          lines === 1
            ? [fitted(node.label, width < 2 ? widest() : room, font)]
            : rowsOf(node.label, width < 2 ? widest() : room, font, lines)
        const top = node.y - ((rows.length - 1) * line) / 2
        const reach = Math.max(...rows.map((row) => widthOf(row, big)))
        const box: Box = {
          bottom: top + (rows.length - 1) * line + big * 0.5,
          left: onLeft ? x - reach : x,
          right: onLeft ? x : x + reach,
          top: top - big * 0.9,
        }
        if (!whole(node.id) && !clearOf(box, covered)) {
          continue
        }
        if (whole(node.id)) {
          covered.push(box)
        }
        const strong = look.selected || look.raised || node.id === hovered
        rows.forEach((row, index) => {
          name(
            row,
            x,
            top + index * line + big * 0.35,
            onLeft ? 'end' : 'start',
            strong,
            big,
            false,
            node.id,
          )
        })
      }
      /* Above the first guest of each other group, that group's name in its color, so a note from another group says which. */
      const tagged = new Set<string>()
      for (const node of guests()) {
        const group = groupOf(node.id) ?? options.center ?? ''
        if (tagged.has(group)) {
          continue
        }
        tagged.add(group)
        const color = groups.find((one) => one.name === group)?.color ?? current.ink
        /* In line with the names under it, and in the pills' own words. */
        const x = node.x + (radiusOf(node.size) + 11) / view.scale
        const tag = (TAG * textScale()) / view.scale
        const y = node.y - (GUEST_GAP / 2 + 0.5) + tag * 0.35
        marks.push(
          `<text data-guest-group="" x="${x}" y="${y}" font-size="${tag}" font-weight="600" fill="${color}">${escaped(group)}</text>`,
        )
      }
    } else {
      /* At rest, and in focus on a narrow drawing, where the fan is drawn large and each name sits by its dot. */
      /* While a note is selected the rest keep their names, faint, so the drawing keeps its context. */
      const selecting = [...nodes.keys()].some((id) => current.node(id).selected)
      /* **Past `namesUpTo` notes, the rest go unnamed**: a thousand names was a wall of text, and the pills and counts carry the overview (owner's steward, December 14, 2026). */
      const quiet =
        !focused && !narrow && options.namesUpTo !== undefined && nodes.size > options.namesUpTo
      /* **Zooming in names more** (`namesByZoom`): a budget that grows with
         how far in the view is, spent on the largest notes in view; the
         placing below still drops a name that would cover one. The square
         named nearly every note in view by the fourth step, a wall of text
         again (the owner's map, December 17, 2026). */
      const zoomed = moving ? zoomNamed : new Set<string>()
      if (
        quiet &&
        options.namesByZoom &&
        options.namesUpTo !== undefined &&
        wholeScale !== undefined &&
        !moving &&
        view.scale > wholeScale * 1.05
      ) {
        const budget = Math.floor(options.namesUpTo * (view.scale / wholeScale))
        /* Only notes a name could be placed beside: inside the edge, and off the frame's controls. */
        const seen = toDrawing({ bottom: height - 4, left: 4, right: width - 4, top: 4 })
        const candidates = [...nodes.values()]
          .filter((node) => {
            const look = current.node(node.id)
            return (
              !look.hidden &&
              look.label !== 'never' &&
              node.x >= seen.left &&
              node.x <= seen.right &&
              node.y >= seen.top &&
              node.y <= seen.bottom &&
              !chrome.some(
                (box) =>
                  node.x >= box.left &&
                  node.x <= box.right &&
                  node.y >= box.top &&
                  node.y <= box.bottom,
              )
            )
          })
          .sort((one, other) => other.size - one.size || (one.id < other.id ? -1 : 1))
        for (const node of candidates.slice(0, budget)) {
          zoomed.add(node.id)
        }
      }
      if (!moving) {
        zoomNamed = zoomed
      }
      const order = [...nodes.values()]
        .filter((node) => {
          const look = current.node(node.id)
          return (
            !look.hidden &&
            (quiet
              ? look.label === 'always' ||
                look.selected ||
                look.raised ||
                look.keyed === true ||
                node.id === hovered ||
                zoomed.has(node.id)
              : look.label !== 'never' || node.id === hovered || selecting) &&
            (!focused || groupOf(node.id) === focus)
          )
        })
        .sort((one, other) => {
          const rank = (id: string): number => {
            const look = current.node(id)
            /* The resting order, whatever is selected, so a selection only changes how names are drawn, never where. */
            return id === hovered ? 2 : look.label === 'always' && !look.selected ? 1 : 0
          }
          return rank(other.id) - rank(one.id) || other.size - one.size
        })
      for (const node of order) {
        const look = current.node(node.id)
        const hub = hubOf(node.id)
        /* Clear of the ring a selected note wears, so the ring never touches its name. */
        const gap = (radiusOf(node.size) + 9) / view.scale
        const edges = toDrawing({ bottom: height - 4, left: 4, right: width - 4, top: 4 })
        const roomRight = (edges.right - node.x - gap) * view.scale
        const roomLeft = (node.x - gap - edges.left) * view.scale
        const outward = node.x >= hub.x
        const want = pixelsOf(node.label, nameSize())
        const first =
          width < 2
            ? outward
            : (outward ? roomRight : roomLeft) >= want
              ? outward
              : roomRight >= roomLeft
        const forced = look.selected || look.label === 'always' || node.id === hovered
        const limit = look.selected ? widest() * 1.6 : widest()
        /* Tried in order until one is clear: beside the dot on its better side, then the other side, then a line above or below, then each cut shorter. A name is dropped only when none is clear. */
        const tries: { right: boolean; dy: number; cut: number; shift: number }[] = []
        for (const cut of [1, 0.6]) {
          for (const shift of [0, 40, 80]) {
            for (const dy of [0, -1.15, 1.15, -2.3, 2.3]) {
              for (const right of [first, !first]) {
                tries.push({ cut, dy, right, shift })
              }
            }
          }
        }
        /* **On a phone the drawing names only the selected note**, in one
           line beside its dot: above it in the drawing's upper half, below it
           in the lower, where the ring on the dot says which it is. Under the
           ring or beside the controls it sat a phone's height from its dot
           (radial review, December 14, 2026). */
        if (narrow && !focused) {
          continue
        }
        /* **A dot straight above or below its hub is named over or under it**, centered, where that is clear: beside it, its name crowded its neighbors'. */
        const out = { x: node.x - hub.x, y: node.y - hub.y }
        if (Math.abs(out.y) > Math.abs(out.x) * 3) {
          const text = fitted(
            node.label,
            Math.min(limit, width < 2 ? Infinity : width - 24),
            nameSize(),
          )
          const wide = widthOf(text, size)
          const down = out.y > 0
          const reach = (radiusOf(node.size) + 6) / view.scale
          const base = down ? node.y + reach + size * 0.85 : node.y - reach - size * 0.3
          const box: Box = {
            bottom: base + size * 0.4,
            left: node.x - wide / 2,
            right: node.x + wide / 2,
            top: base - size * 0.8,
          }
          if (clearOf(box, taken) && clearOf(box, chrome) && inside(box) && !crossesSpoke(box)) {
            taken.push(box)
            words.push(box)
            name(
              text,
              node.x,
              base,
              'middle',
              look.selected || look.raised,
              size,
              look.label === 'never',
            )
            continue
          }
        }
        /* **A name that must show gives way in steps where nothing is clear**:
           over a dot or a spoke first, cut to its first words and set further
           off if it has to be, then with its leader across a pill, and never
           itself over a group's pill or another name while any place is left.
           Only then does it take its first place, over
           whatever is there. */
        const faint = look.label === 'never' && node.id !== hovered
        type Attempt = (typeof tries)[number] & { gives?: 'all' | 'leader' | 'spot' }
        const plan: Attempt[] = [...tries]
        /* The first place that is clear but for its leader, kept so none is measured twice. */
        let spare: Attempt | undefined
        if (forced) {
          const near = [
            ...tries,
            ...tries.filter((one) => one.cut === 1).map((one) => ({ ...one, cut: 0.35 })),
          ]
          const far = [-3.45, 3.45, -4.6, 4.6, -5.75, 5.75].flatMap((dy) =>
            [0, 40, 80].flatMap((shift) =>
              [first, !first].map((right) => ({ cut: 0.35, dy, right, shift })),
            ),
          )
          plan.push(...[...near, ...far].map((one) => ({ ...one, gives: 'spot' as const })))
        }
        const attempts = function* (): Generator<Attempt> {
          yield* plan
          if (spare) {
            yield spare
          }
          if (forced) {
            yield { ...(tries[0] as (typeof tries)[number]), gives: 'all' }
          }
        }
        for (const attempt of attempts()) {
          const room = width < 2 ? Infinity : (attempt.right ? roomRight : roomLeft) - attempt.shift
          const across = Math.min(limit, room) * attempt.cut
          /* Whole where it fits, else in two rows broken between words, and only then cut. */
          const rows =
            pixelsOf(node.label, nameSize()) <= across || width < 2
              ? [node.label]
              : attempt.cut === 1
                ? rowsOf(node.label, across, nameSize(), narrow ? 3 : 2)
                : [fitted(node.label, across, nameSize())]
          if ((rows[0] ?? '').length < 6 && !forced) {
            continue
          }
          const wide = Math.max(...rows.map((row) => widthOf(row, size)))
          const line = size * 1.25
          const reach = gap + attempt.shift / view.scale
          const x = attempt.right ? node.x + reach : node.x - reach
          /* Two rows sit centered on the dot, so the dot points at the name between them. */
          const y = node.y + attempt.dy * size - ((rows.length - 1) * line) / 2
          const box: Box = {
            bottom: y + (rows.length - 1) * line + size * 0.4,
            left: attempt.right ? x : x - wide,
            right: attempt.right ? x + wide : x,
            top: y - size * 0.8,
          }
          const { gives } = attempt
          if (
            !clearOf(box, chrome) ||
            (gives !== 'all' && (!clearOf(box, words) || !inside(box))) ||
            (gives === undefined && (!clearOf(box, taken) || crossesSpoke(box)))
          ) {
            continue
          }
          const moved = attempt.dy !== 0 || attempt.shift > 0
          if (moved && gives !== 'leader' && !leaderClear(node, { x, y })) {
            if (gives === 'spot') {
              spare ??= { ...attempt, gives: 'leader' }
            }
            continue
          }
          taken.push(box)
          words.push(box)
          const strong = look.selected || look.raised || node.id === hovered
          if (moved) {
            /* Moved a line off its dot, a short leader ties it back. */
            const from = radiusOf(node.size) / view.scale
            marks.push(
              `<line x1="${node.x + (attempt.right ? from : -from)}" y1="${node.y}" x2="${x + (attempt.right ? -2 : 2) / view.scale}" y2="${y}" stroke="${current.quiet}" stroke-opacity="0.5" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
            )
          }
          rows.forEach((row, index) => {
            name(
              row,
              x,
              y + index * line + size * 0.35,
              attempt.right ? 'start' : 'end',
              strong,
              size,
              faint,
            )
          })
          break
        }
      }
    }
    names.setAttribute('font-family', current.font)
    names.innerHTML = marks.join('')
    nameBoxes = drawn
  }

  /** Shows the way back while a group is focused, in the drawing's own ink. */
  const drawBack = (): void => {
    back.hidden = focus === undefined
    if (looks) {
      back.style.background = looks.ground
      back.style.borderColor = looks.quiet
      back.style.color = looks.ink
      back.style.fontFamily = looks.font
    }
  }

  const render = (): void => {
    const rest = resting()
    fadeColumn()
    markFrame(rest)
    if (rest) {
      /* The list names the notes: the drawing keeps the way back alone. */
      drawBack()
      for (const one of [rings, spokes, lines, backers, notes, names]) {
        one.innerHTML = ''
      }
      /* The legend marks the opened group, so its pill is not drawn again. */
      hubs.innerHTML = ''
      return
    }
    drawBack()
    drawRings()
    drawSpokes()
    drawLinks()
    drawSources()
    drawNotes()
    drawHubs()
    drawNames()
  }

  /** Puts the view's box on the drawing, and draws what keeps its size in pixels. */
  const show = (): void => {
    const { height, width } = sizeOfBox()
    const across = width / view.scale
    const down = height / view.scale
    svg.setAttribute('viewBox', `${view.x - across / 2} ${view.y - down / 2} ${across} ${down}`)
    render()
  }

  /** Moves the view to `next`, over `steps` steps where `animate`, or at once. */
  const go = (next: View, animate: boolean, whole = false, steps = 1): void => {
    framed = whole
    if (whole) {
      wholeScale = next.scale
    }
    cancelAnimationFrame(gliding)
    moving = false
    if (!animate) {
      view = next
      show()
      return
    }
    const from = view
    const started = performance.now()
    moving = true
    const frame = (now: number): void => {
      const at = Math.min((now - started) / (STEP * steps), 1)
      const eased = ease(at)
      view = {
        scale: from.scale * (next.scale / from.scale) ** eased,
        x: from.x + (next.x - from.x) * eased,
        y: from.y + (next.y - from.y) * eased,
      }
      moving = at < 1
      show()
      if (at < 1) {
        gliding = requestAnimationFrame(frame)
      }
    }
    gliding = requestAnimationFrame(frame)
  }

  /** Whether a point is in the box now, clear of its edges. */
  const inView = (point: Point | undefined): boolean => {
    if (!point) {
      return true
    }
    const { height, width } = sizeOfBox()
    const margin = 24 / view.scale
    return (
      Math.abs(point.x - view.x) <= width / 2 / view.scale - margin &&
      Math.abs(point.y - view.y) <= height / 2 / view.scale - margin
    )
  }

  /** Frames what the reader chose to see again: the focused group, or the whole ring. */
  const reframeKept = (animate: boolean): void => {
    const aimed = focus === undefined ? undefined : focusView(focus)
    if (aimed) {
      go(aimed, animate)
    } else {
      fitAll(animate)
    }
  }

  const fitAll = (animate: boolean): void => {
    if (pillsOnly()) {
      /* The pills alone, each kept whole: the widest's half clear of either side. */
      const points = [...hubAt.entries()].filter(
        ([name]) => groups.some((group) => group.name === name) || name === options.center,
      )
      if (points.length > 0) {
        const xs = points.map(([, hub]) => hub.x)
        const ys = points.map(([, hub]) => hub.y)
        const widest = Math.max(
          ...points.map(([name]) => pillOf(name, countOf(name), false, pillScale()).width),
        )
        go(
          framing(
            {
              bottom: Math.max(...ys),
              left: Math.min(...xs),
              right: Math.max(...xs),
              top: Math.min(...ys),
            },
            widest / 2,
          ),
          animate,
          true,
        )
        return
      }
    }
    const box = boundsOf()
    if (box) {
      go(framing(box), animate, true)
    }
  }

  /** The view on a focused group, opened as a column with its names after it. */
  const focusView = (group: string): View | undefined => {
    const ids = groups.find((one) => one.name === group)?.ids.filter((id) => nodes.has(id)) ?? []
    const hub = hubAt.get(group)
    if (ids.length === 0 || !hub) {
      return undefined
    }
    const { height, width } = sizeOfBox()
    /* The opened column: a unit a row, the column centered down the room the
       legend leaves, and the hub, its notes and their names centered across,
       the hub's pill clear of the start where they do not fit. */
    const sides = twoSided(ids.length)
    const extra = group === focus ? guests().length : 0
    const rows = sides ? Math.ceil(ids.length / 2) : ids.length + (extra ? extra + GUEST_GAP : 0)
    const scale = rowOf(rows)
    const clear = clearing()
    const pill = pillOf(group, countOf(group), false, pillScale()).width
    const named = Math.min(
      widest(),
      Math.max(0, ...ids.map((id) => pixelsOf(nodes.get(id)?.label ?? '', openedSize()))),
    )
    const atY = clear.top + (height - clear.top - clear.bottom) / 2
    /* Either side of the hub, the hub in the middle; in one column, the hub
       and its names centered across, the pill clear of the start where they
       do not fit. */
    const across = acrossOf(group)
    const block = pill / 2 + across + 14 + named
    /* Guests below the column move its middle down by half their rows. */
    const middle = hub.y + (extra ? (extra + GUEST_GAP) / 2 : 0)
    /* **A column longer than its room moves up to show the selected note**, clear of where it fades. */
    const over = pastRoom(rows)
    const chosen = over > 0 ? ids.find((id) => looks?.node(id).selected) : undefined
    const lowest = middle + (rows - over) / 2 - 0.5 - FADE / scale
    const further = Math.max(0, (nodes.get(chosen ?? '')?.y ?? lowest) - lowest)
    const atX = sides ? width / 2 : Math.max(18 + pill / 2, (width - block) / 2 + pill / 2)
    return {
      scale,
      x: hub.x - (atX - width / 2) / scale,
      y: middle + further - (atY - height / 2) / scale,
    }
  }

  /* Drag to pan and the wheel to zoom, as far as the frame's gestures allow.
     A press that did not move is a press, on a note or on a hub. */
  let dragging: { id: number; moved: boolean; x: number; y: number } | undefined
  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || mode === 'off') {
      dragging = undefined
      return
    }
    dragging = { id: event.pointerId, moved: false, x: event.clientX, y: event.clientY }
  }
  const onMove = (event: PointerEvent): void => {
    const over =
      (event.target as Element | null)?.closest?.('[data-id]')?.getAttribute('data-id') ?? undefined
    const overHub =
      (event.target as Element | null)?.closest?.('[data-hub]')?.getAttribute('data-hub') ??
      undefined
    if ((over !== hovered || overHub !== hoveredHub) && !dragging?.moved) {
      const hubChanged = overHub !== hoveredHub || groupOf(over ?? '') !== groupOf(hovered ?? '')
      hovered = over
      hoveredHub = overHub
      if (hubChanged) {
        drawHubs()
      }
      drawNotes()
      drawNames()
    }
    if (!dragging || dragging.id !== event.pointerId) {
      return
    }
    const dx = event.clientX - dragging.x
    const dy = event.clientY - dragging.y
    if (!dragging.moved && Math.hypot(dx, dy) < DRAG) {
      return
    }
    if (!dragging.moved) {
      dragging.moved = true
      /* **One finger's drag is the page's in cooperative mode, and its tap is still a press**: the whole touch was dropped, so on a phone a tap opened no group. */
      if (mode === 'cooperative' && event.pointerType === 'touch') {
        dragging = undefined
        return
      }
      try {
        svg.setPointerCapture?.(event.pointerId)
      } catch {
        /* Nothing to capture. */
      }
    }
    dragging.x = event.clientX
    dragging.y = event.clientY
    cancelAnimationFrame(gliding)
    moving = false
    framed = false
    view = { ...view, x: view.x - dx / view.scale, y: view.y - dy / view.scale }
    show()
  }
  const onUp = (event: PointerEvent): void => {
    const was = dragging
    dragging = undefined
    if (!was || was.moved || was.id !== event.pointerId) {
      return
    }
    lifted = event.timeStamp
    const target = event.target as Element | null
    const source = target?.closest?.('[data-source]')?.getAttribute('data-source')
    if (source) {
      sourcePress?.(source)
      return
    }
    const hub = target?.closest?.('[data-hub]')?.getAttribute('data-hub')
    if (hub !== undefined && hub !== null) {
      driver.focus(hub === focus || (hub === options.center && !isNarrow()) ? undefined : hub)
      return
    }
    press?.(target?.closest?.('[data-id]')?.getAttribute('data-id') ?? undefined)
  }
  const onLeave = (): void => {
    if (hovered !== undefined || hoveredHub !== undefined) {
      hovered = undefined
      hoveredHub = undefined
      drawHubs()
      drawNotes()
      drawNames()
    }
  }
  const onWheel = (event: WheelEvent): void => {
    if (mode === 'off') {
      return
    }
    event.preventDefault()
    const box = svg.getBoundingClientRect()
    const px = event.clientX - box.left - box.width / 2
    const py = event.clientY - box.top - box.height / 2
    const factor = Math.exp(-event.deltaY * 0.0015)
    const scale = Math.min(Math.max(view.scale * factor, SMALLEST), LARGEST)
    const at = { x: view.x + px / view.scale, y: view.y + py / view.scale }
    cancelAnimationFrame(gliding)
    moving = false
    framed = false
    view = { scale, x: at.x - px / scale, y: at.y - py / scale }
    show()
  }
  svg.addEventListener('pointerdown', onDown)
  svg.addEventListener('pointermove', onMove)
  svg.addEventListener('pointerup', onUp)
  svg.addEventListener('pointerleave', onLeave)
  svg.addEventListener('wheel', onWheel, { passive: false })

  /* A new box keeps what the reader saw: the whole ring while the view is the
     driver's own framing, the focused group while one is in focus, and
     otherwise the same middle with the scale moved as the box's shorter side. */
  const reframe = (): void => {
    const next = sizeOfBox()
    const before = measured
    if (
      before &&
      Math.abs(next.width - before.width) < 1 &&
      Math.abs(next.height - before.height) < 1
    ) {
      return
    }
    measured = next
    if (focus !== undefined) {
      const aimed = focusView(focus)
      if (aimed) {
        go(aimed, false)
        return
      }
    }
    if (framed) {
      fitAll(false)
      return
    }
    if (before) {
      const ratio = Math.min(next.width, next.height) / Math.min(before.width, before.height)
      view = { ...view, scale: Math.min(Math.max(view.scale * ratio, SMALLEST), LARGEST) }
      /* The whole ring would be framed at the new size by the same ratio, so a zoom names as many as before. */
      wholeScale = wholeScale === undefined ? undefined : wholeScale * ratio
    }
    show()
  }
  /* Drawn in the next frame, never inside the resize notice, for the reason
     the isometric driver gives. */
  let resizing = 0
  const resized = (): void => {
    if (resizing !== 0) {
      return
    }
    resizing = requestAnimationFrame(() => {
      resizing = 0
      reframe()
    })
  }
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(resized) : undefined
  sized?.observe(svg)

  const set = (list: readonly DrawnNode[]): void => {
    for (const node of list) {
      nodes.set(node.id, {
        ...(nodes.get(node.id) ?? node),
        label: node.label,
        size: node.size,
      })
    }
  }

  /** The pings in flight, by note, oldest first. */
  const pinging = new Map<string, SVGGElement>()

  /** Takes every ping away at once. */
  const clearPings = (): void => {
    for (const group of pinging.values()) {
      group.remove()
    }
    pinging.clear()
  }

  /**
   * A flash and two rings that spread from a note and fade, in `color`:
   * nothing for a note the drawing does not hold, a hidden one, one away
   * from an opened group, or any while a phone rests on its legend. **A note
   * pinged again starts over**, with one ring at a time, and past
   * `PINGS_MOST` the oldest goes, so a burst reads as a few rings. Without
   * motion, one ring that fades where it stands.
   */
  const ping = (id: string, color: string, animate: boolean): void => {
    const node = nodes.get(id)
    if (!node || !looks || resting() || awayNote(id) || looks.node(id).hidden) {
      return
    }
    pinging.get(id)?.remove()
    pinging.delete(id)
    while (pinging.size >= PINGS_MOST) {
      const [oldest] = pinging
      if (!oldest) {
        break
      }
      oldest[1].remove()
      pinging.delete(oldest[0])
    }
    const r = radiusOf(node.size) / view.scale
    const group = document.createElementNS(SVG, 'g')
    group.setAttribute('data-ping', id)
    group.setAttribute('transform', `translate(${node.x} ${node.y})`)
    /* **A radar's ping**: the note flashes in the color, and two rings
       spread from it a beat apart, each holding its strength for a third of
       the way before it fades. Without motion, one ring wider where the
       note stands, fading. */
    const circle = (radius: number, filled: boolean): SVGCircleElement => {
      const one = document.createElementNS(SVG, 'circle')
      one.setAttribute('r', String(radius))
      one.setAttribute('fill', filled ? color : 'none')
      one.setAttribute('stroke', filled ? 'none' : color)
      one.setAttribute('stroke-width', '2.5')
      one.setAttribute('vector-effect', 'non-scaling-stroke')
      one.style.transformBox = 'fill-box'
      one.style.transformOrigin = 'center'
      group.append(one)
      return one
    }
    pings.append(group)
    pinging.set(id, group)
    const gone = (): void => {
      if (pinging.get(id) === group) {
        pinging.delete(id)
      }
      group.remove()
    }
    const easing = 'cubic-bezier(0.2, 0, 0, 1)'
    const runs: Promise<unknown>[] = []
    /* `backwards` holds the second ring at its first frame through its delay,
       which is how it is drawn anyway: no jump as it starts. */
    const run = (one: SVGCircleElement, keyframes: Keyframe[], delay = 0): void => {
      if (typeof one.animate === 'function') {
        runs.push(
          one.animate(keyframes, { delay, duration: PING_MS - delay, easing, fill: 'backwards' })
            .finished,
        )
      }
    }
    if (animate) {
      const spread: Keyframe[] = [
        { opacity: 1, transform: 'scale(1)' },
        { offset: 0.3, opacity: 0.85 },
        { opacity: 0, transform: 'scale(5)' },
      ]
      run(circle(r * 1.15, true), [
        { opacity: 0.9, transform: 'scale(1.6)' },
        { opacity: 0, transform: 'scale(1)' },
      ])
      run(circle(r + 3 / view.scale, false), spread)
      run(circle(r + 3 / view.scale, false), spread, PING_MS / 5)
    } else {
      run(circle(r * 1.6 + 3 / view.scale, false), [
        { opacity: 1 },
        { offset: 0.4, opacity: 0.85 },
        { opacity: 0 },
      ])
    }
    if (runs.length > 0) {
      Promise.all(runs).then(gone, gone)
    } else {
      setTimeout(gone, PING_MS)
    }
  }

  const driver: RadialDriver = {
    /* **A selection is lit, never zoomed to**: the ring stays whole, or the
       focused group stays in focus, and the view moves only to bring a note
       that has gone out of the box back into it. */
    center: (id, animate) => {
      const node = nodes.get(id)
      if (node && !inView(node)) {
        reframeKept(animate)
      }
    },
    draw: (graph) => {
      clearPings()
      nodes.clear()
      links.clear()
      set(graph.nodes)
      for (const link of graph.links) {
        links.set(linkKey(link), link)
      }
      layout()
      show()
      fitAll(false)
    },
    fit: (ids, animate) => {
      if (!ids || ids.length === 0 || ids.some((id) => !inView(nodes.get(id)))) {
        reframeKept(animate)
      }
    },
    focus: (group, animate = !still()) => {
      /* The notes move, and a ring left where one was would mark another. */
      clearPings()
      const next =
        group !== undefined && hubAt.has(group) && (group !== options.center || isNarrow())
          ? group
          : undefined
      focus = next
      tellFrame()
      layout()
      render()
      if (next === undefined) {
        fitAll(animate)
        return
      }
      const aimed = focusView(next)
      if (aimed) {
        go(aimed, animate, false, 2)
      }
    },
    focused: () => focus,
    focusTarget: () => null,
    gestures: (next) => {
      mode = next
      held.set(next)
    },
    groups: (next) => {
      groups = next
      groupBy = new Map(next.flatMap((group) => group.ids.map((id) => [id, group.name] as const)))
      layout()
      if (lit !== undefined && !hubAt.has(lit)) {
        lit = undefined
      }
      if (focus !== undefined && !hubAt.has(focus)) {
        focus = undefined
        tellFrame()
      }
      if (framed) {
        fitAll(false)
        /* The legend the groups fill is drawn after them, so frame again once it is. */
        requestAnimationFrame(() => {
          if (framed) {
            fitAll(false)
          }
        })
      } else {
        show()
      }
    },
    highlight: (group) => {
      const next = group !== undefined && hubAt.has(group) ? group : undefined
      if (next === lit) {
        return
      }
      lit = next
      render()
    },
    highlighted: () => lit,
    look: (next) => {
      const resized = (next.textScale ?? 1) !== textScale()
      looks = remembered(next)
      looksVersion += 1
      sizeBack()
      /* The pills and rows are as large as their words, so names of another size lay them out again. */
      if (resized) {
        layout()
        const aimed = focus === undefined ? undefined : focusView(focus)
        if (aimed) {
          go(aimed, false, false, 2)
        } else if (framed) {
          fitAll(false)
        }
      }
      /* On a phone a selection opens its note's group, where it is named. */
      if (isNarrow()) {
        const chosen = [...nodes.keys()].find((id) => next.node(id).selected)
        const group = chosen === undefined ? undefined : (groupOf(chosen) ?? options.center)
        if (group !== undefined && group !== focus && hubAt.has(group)) {
          driver.focus(group)
          return
        }
        /* The same group open: its guests may have changed, so lay the column out again. */
        if (focus !== undefined) {
          layout()
          render()
          const aimed = focusView(focus)
          if (aimed) {
            go(aimed, false, false, 2)
          }
          return
        }
      }
      render()
    },
    onPress: (listener) => {
      press = listener
      return () => {
        press = undefined
      }
    },
    onSource: (listener) => {
      sourcePress = listener
      return () => {
        sourcePress = undefined
      }
    },
    panBy: (x, y, animate) => {
      go({ ...view, x: view.x + x / view.scale, y: view.y + y / view.scale }, animate)
    },
    pickSource: (id) => {
      if (id === pickedSource) {
        return
      }
      pickedSource = id
      drawSources()
    },
    ping,
    settle: (_unplaced, placed) => {
      /* **The layout is the driver's own**: every note sits in its group's
         fan whether or not it came with a place, so the ring reads the same
         each time the graph is drawn. */
      layout()
      show()
      /* **A change keeps what the reader chose**: the whole ring is framed
         again only while the view is the driver's own framing. A fact
         arriving reset a reader's zoom and pan (the owner's map, December 17,
         2026). A graph drawn whole is framed afresh by `draw`. */
      if (framed) {
        fitAll(false)
      }
      const told = setTimeout(() => {
        placed(
          new Map<string, GraphPoint>(
            [...nodes].map(([id, node]) => [id, { x: node.x, y: node.y }]),
          ),
        )
      }, 0)
      return () => clearTimeout(told)
    },
    sources: (next) => {
      sourceList = next
      placeSources()
      drawSources()
    },
    stop: () => {
      clearPings()
      focus = undefined
      tellFrame()
      cancelAnimationFrame(gliding)
      moving = false
      cancelAnimationFrame(resizing)
      sized?.disconnect()
      held.stop()
      svg.removeEventListener('pointerdown', onDown)
      svg.removeEventListener('pointermove', onMove)
      svg.removeEventListener('pointerup', onUp)
      svg.removeEventListener('pointerleave', onLeave)
      svg.removeEventListener('wheel', onWheel)
      svg.remove()
      back.remove()
    },
    update: (changes) => {
      for (const id of changes.removeNodes) {
        nodes.delete(id)
      }
      for (const link of changes.removeLinks) {
        links.delete(linkKey(link))
      }
      set(changes.addNodes)
      set(changes.changeNodes)
      for (const link of changes.addLinks) {
        links.set(linkKey(link), link)
      }
      layout()
      show()
    },
    zoomBy: (direction, animate) => {
      const scale = Math.min(
        Math.max(view.scale * (direction > 0 ? ZOOM : 1 / ZOOM), SMALLEST),
        LARGEST,
      )
      go({ ...view, scale }, animate)
    },
  }
  return driver
}
