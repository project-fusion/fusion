import type { ViewportGestureMode } from '@fusion.dev/helix-core'
import type { GraphDriver, GraphGroup } from '../connect-graph/connect-graph.js'
import { type DrawnLink, type DrawnNode, linkKey } from '../connect-graph/diff.js'
import type { GraphLooks } from '../connect-graph/looks.js'
import type { GraphPoint } from '../connect-graph/seed.js'
import { type Box, chromeOver, clearOf, ease, gesturesHeld } from '../overlay/overlay.js'
import { bowFrom, HUB, type Point, RING, radialLayout, stack } from './geometry.js'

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
}

/** The radial driver, which a page can also point at one group. */
export interface RadialDriver extends GraphDriver {
  /**
   * Moves in on a group, by name, so its fan fills the box and its notes'
   * names stand in columns beside it; no name, or `undefined`, goes back to
   * the whole ring. Animated unless `animate` is false or the reader asked
   * for less motion.
   */
  focus(group: string | undefined, animate?: boolean): void
  /** The group the view is in now, if any. */
  focused(): string | undefined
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
const HUB_NAME = 13
const COUNT = 11

/** How far a drag goes before it is a pan rather than a press, in pixels. */
const DRAG = 4

/** How wide a column of names beside a focused group is at most, in pixels, and the room between names. */
const COLUMN = 300
const GAP = 6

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
      widthOf(name, font) * 1.1 +
      6 +
      widthOf(String(count), COUNT * shrink) +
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

/** How wide a name is drawn, measured without a canvas, as the other drivers measure it. */
const widthOf = (text: string, size: number): number => text.length * size * 0.56

/** A name cut at a word to fit `width`, with an ellipsis where it was cut. */
const fitted = (text: string, width: number, size: number): string => {
  if (widthOf(text, size) <= width) {
    return text
  }
  const room = Math.max(1, Math.floor(width / (size * 0.56)) - 1)
  const cut = text.slice(0, room)
  const space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, '').trimEnd()}…`
}

/** A name in at most `most` rows of `width` pixels, two unless asked, broken between words, the last cut to fit. */
export const rowsOf = (text: string, width: number, size = NAME, most = 2): string[] => {
  const words = text.split(' ')
  let first = ''
  while (
    words.length > 0 &&
    widthOf(first ? `${first} ${words[0]}` : (words[0] as string), size) <= width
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
 * **`focus(group)` moves in on one group**: its fan fills the box, the other
 * groups fade away, and its notes' names stand in a column on each side with
 * a leader line to each note, in the order of the notes so no two lines cross.
 *
 * **SVG and nothing else**, as the isometric driver: the frame's list,
 * search, and keys work as they do with every driver, and on a narrow screen
 * the list is the way in. Drag to pan and use the wheel to zoom, as the
 * frame's `gestures` allows.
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
  const notes = layer('notes')
  const hubs = layer('hubs')
  const names = layer('names')
  names.setAttribute('paint-order', 'stroke')
  names.setAttribute('stroke-linejoin', 'round')
  names.setAttribute('pointer-events', 'none')
  container.append(svg)

  const nodes = new Map<string, DrawnNode>()
  const links = new Map<string, DrawnLink>()
  let looks: GraphLooks | undefined
  let groups: readonly GraphGroup[] = []
  let hubAt = new Map<string, Point & { angle: number }>()
  let hovered: string | undefined
  let focus: string | undefined
  let mode: ViewportGestureMode = 'free'
  let view: View = { scale: 24, x: 0, y: 0 }
  let framed = false
  let measured: { height: number; width: number } | undefined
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
    return width > 1 && width < 480 ? 0.76 : 1
  }

  /** A note's group, as the frame last named the groups. */
  const groupOf = (id: string): string | undefined =>
    groups.find((group) => group.ids.includes(id))?.name

  /** The hub a note fans from: its group's, or the middle's. */
  const hubOf = (id: string): Point =>
    hubAt.get(groupOf(id) ?? options.center ?? '') ?? { x: 0, y: 0 }

  /** Lays every note out again from the groups, which is the whole of the layout. */
  const layout = (): void => {
    const order = groups.map((group) => group.name)
    const laid = radialLayout(
      [...nodes.keys()].map((id) => ({ group: groupOf(id), id })),
      order,
      options.center,
    )
    hubAt = laid.hubs
    for (const [id, place] of laid.places) {
      const node = nodes.get(id)
      if (node) {
        nodes.set(id, { ...node, x: place.x, y: place.y })
      }
    }
    opened()
  }

  /** How far apart a narrow drawing's opened column sets its notes, in pixels, and so how many pixels a unit is there. */
  const rowOf = (count: number): number => {
    const { height } = sizeOfBox()
    const room = clearing()
    const tall = height - 36 - room.top - room.bottom
    return Math.max(28, Math.min(tall / Math.max(count, 1), 72))
  }

  /**
   * **On a narrow drawing a focused group opens as a column**: its hub at the
   * start and its notes one under another beside it, a row apiece, so each
   * name has the width after its dot and none crowds another. A fan's names
   * crowded one another and the zoom controls at 390 (radial review, December
   * 13, 2026). The ring's own places come back when the focus goes.
   */
  function opened(): void {
    const { width } = sizeOfBox()
    if (focus === undefined || width < 2 || width >= 600) {
      return
    }
    const hub = hubAt.get(focus)
    const members = [...nodes.values()]
      .filter((node) => groupOf(node.id) === focus)
      .sort((one, other) => one.y - other.y || one.x - other.x)
    if (!hub || members.length === 0) {
      return
    }
    const scale = rowOf(members.length)
    const across = 84 / scale
    members.forEach((node, index) => {
      nodes.set(node.id, {
        ...node,
        x: hub.x + across,
        y: hub.y + index - (members.length - 1) / 2,
      })
    })
  }

  /** Whether a note or a hub is outside the group the view is in, which fades it away. */
  const away = (group: string | undefined): boolean => focus !== undefined && group !== focus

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
    const pad = width < 600 ? 18 : PADDING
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
   * controls take a corner, not a column: names keep clear of them instead.
   */
  const clearing = (): { bottom: number; left: number; right: number; top: number } => {
    const room = { bottom: 0, left: 0, right: 0, top: 0 }
    const frame = container.closest('helix-graph, helix-headless-graph')
    const origin = container.getBoundingClientRect()
    const legend = frame?.shadowRoot?.querySelector('[part="legend"]')
    if (!legend || origin.width < 2) {
      return room
    }
    const at = legend.getBoundingClientRect()
    if (at.width === 0 || at.height === 0 || at.bottom <= origin.top || at.top >= origin.bottom) {
      return room
    }
    if (at.top - origin.top > origin.height / 2) {
      room.bottom = origin.bottom - at.top + 8
    } else {
      room.top = at.bottom - origin.top + 8
    }
    return room
  }

  const drawRings = (): void => {
    const ink = looks?.quiet ?? 'currentColor'
    const opacity = focus === undefined ? 0.22 : 0
    rings.innerHTML = [0.3, HUB, 1.02]
      .map(
        (share) =>
          `<circle cx="0" cy="0" r="${share * RING}" fill="none" stroke="${ink}" stroke-opacity="${opacity}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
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
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      if (look.hidden) {
        continue
      }
      const hub = hubOf(node.id)
      if (away(groupOf(node.id) ?? options.center)) {
        continue
      }
      const faded = selecting && !look.raised && !look.selected
      marks.push(
        `<line x1="${hub.x}" y1="${hub.y}" x2="${node.x}" y2="${node.y}" stroke="${current.quiet}" stroke-opacity="${faded ? 0.08 : 0.45}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
      )
    }
    spokes.innerHTML = marks.join('')
  }

  const drawLinks = (): void => {
    if (!looks) {
      lines.innerHTML = ''
      return
    }
    const marks: string[] = []
    const margin = 4 / view.scale
    const walls = pills().map(({ box }) => box)
    /* Every drawn dot is a wall too, so a link never runs through another note. */
    const dots = [...nodes.values()]
      .filter((node) => !looks?.node(node.id).hidden && !away(groupOf(node.id) ?? options.center))
      .map((node) => {
        const r = (radiusOf(node.size) + 3) / view.scale
        return {
          box: { bottom: node.y + r, left: node.x - r, right: node.x + r, top: node.y - r },
          id: node.id,
        }
      })
    /* How many of the curve's points fall on a pill, so a line can bend around one instead of through it. */
    const hits = (from: Point, bend: Point, to: Point, ends: readonly string[]): number => {
      const blocks = [
        ...walls,
        ...dots.filter((dot) => !ends.includes(dot.id)).map((dot) => dot.box),
      ]
      let count = 0
      /* The ends are left out: a line leaves a dot that may sit beside a pill. */
      for (let step = 3; step < 22; step += 1) {
        const at = step / 24
        const x = (1 - at) ** 2 * from.x + 2 * (1 - at) * at * bend.x + at ** 2 * to.x
        const y = (1 - at) ** 2 * from.y + 2 * (1 - at) * at * bend.y + at ** 2 * to.y
        if (
          blocks.some(
            (box) =>
              x > box.left - margin &&
              x < box.right + margin &&
              y > box.top - margin &&
              y < box.bottom + margin,
          )
        ) {
          count += 1
        }
      }
      return count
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
        ...[0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.85, -0.85, 1.1, -1.1].map((share) => ({
          x: middle.x + normal.x * share * length,
          y: middle.y + normal.y * share * length,
        })),
      ]
      let bend = tries[0] as Point
      let least = Infinity
      for (const one of tries) {
        const count = hits(from, one, to, [link.source, link.target])
        if (count < least) {
          least = count
          bend = one
        }
        if (count === 0) {
          break
        }
      }
      const d = `M${from.x} ${from.y}Q${bend.x} ${bend.y} ${to.x} ${to.y}`
      /* A halo of the ground under the line, so where it passes a spoke or a pill's edge it reads as its own. */
      marks.push(
        `<path d="${d}" fill="none" stroke="${looks.ground}" stroke-linecap="round" stroke-width="5" vector-effect="non-scaling-stroke"/>`,
        `<path d="${d}" fill="none" stroke="${look.color}" stroke-linecap="round" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`,
      )
    }
    lines.innerHTML = marks.join('')
  }

  const drawNotes = (): void => {
    if (!looks) {
      notes.innerHTML = ''
      return
    }
    const current = looks
    const marks: string[] = []
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      if (look.hidden) {
        continue
      }
      if (away(groupOf(node.id) ?? options.center)) {
        continue
      }
      const r = radiusOf(node.size) / view.scale
      const fill = look.emphasis === 'outlined' ? current.ground : look.color
      const ringed = look.selected ? 2 : node.id === hovered || look.keyed ? 1.5 : 0
      const ring =
        ringed > 0
          ? `<circle cx="${node.x}" cy="${node.y}" r="${r + 5 / view.scale}" fill="none" stroke="${current.ink}" stroke-width="${ringed}" vector-effect="non-scaling-stroke"/>`
          : ''
      /* A hit area wider than the dot, so a small note is easy to press. */
      marks.push(
        `<g data-id="${escaped(node.id)}" style="cursor:pointer"><circle cx="${node.x}" cy="${node.y}" r="${r + 8 / view.scale}" fill="transparent"/><circle cx="${node.x}" cy="${node.y}" r="${r}" fill="${fill}" stroke="${look.color}" stroke-width="${look.emphasis === 'outlined' ? 1.5 : 0}" vector-effect="non-scaling-stroke"/>${ring}</g>`,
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

  /** The pill each hub is drawn as, in the drawing's units: its name and how many notes it holds, in one shape. */
  const pills = (): { box: Box; name: string }[] => {
    const out: { box: Box; name: string }[] = []
    for (const [name, hub] of hubAt) {
      if ((!groups.some((group) => group.name === name) && name !== options.center) || away(name)) {
        continue
      }
      const size = pillOf(name, countOf(name), name === options.center, shrink())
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
    const marks: string[] = []
    for (const { box, name } of pills()) {
      const group = groups.find((one) => one.name === name)
      const middle = name === options.center
      const on = focus === name
      const color = group?.color ?? current.ink
      const small = shrink()
      const font = ((middle ? HUB_NAME + 1 : HUB_NAME) * small) / view.scale
      const y = (box.top + box.bottom) / 2
      marks.push(
        `<g data-hub="${escaped(name)}" style="cursor:pointer"><rect x="${box.left}" y="${box.top}" width="${box.right - box.left}" height="${box.bottom - box.top}" rx="${(box.bottom - box.top) / 2}" fill="${on ? color : current.ground}" stroke="${color}" stroke-opacity="${group?.faded ? 0.45 : 1}" stroke-width="${middle ? 1.75 : 1.5}" vector-effect="non-scaling-stroke"/><text fill-opacity="${group?.faded ? 0.5 : 1}" x="${(box.left + box.right) / 2}" y="${y}" dy="0.35em" text-anchor="middle" font-family="${current.font}" font-size="${font}" font-weight="600" fill="${on ? current.ground : current.ink}">${escaped(name)}<tspan data-count="" dx="${(6 * small) / view.scale}" font-size="${(COUNT * small) / view.scale}" font-weight="500" fill="${on ? current.ground : current.quiet}">${countOf(name)}</tspan></text></g>`,
      )
    }
    hubs.innerHTML = marks.join('')
  }

  /**
   * The names: each hub's under its circle; the selected note's and the
   * hovered one's always; the rest outward beside their dots where they do
   * not cover a name already drawn. In a focused group, its notes' names
   * stand in a column each side instead, joined to their dots.
   */
  function drawNames(): void {
    if (!looks) {
      names.innerHTML = ''
      return
    }
    const current = looks
    const size = NAME / view.scale
    const halo = 3 / view.scale
    /* The frame's own controls and panel, in the drawing's units, so a name never runs under them. */
    const { height, width } = sizeOfBox()
    const toDrawing = (box: Box): Box => ({
      bottom: view.y + (box.bottom - height / 2) / view.scale,
      left: view.x + (box.left - width / 2) / view.scale,
      right: view.x + (box.right - width / 2) / view.scale,
      top: view.y + (box.top - height / 2) / view.scale,
    })
    const chrome = chromeOver(container).map(toDrawing)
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
    const name = (
      text: string,
      x: number,
      y: number,
      anchor: 'end' | 'middle' | 'start',
      strong: boolean,
      font = size,
      faint = false,
    ): void => {
      /* A plate of the ground behind the name, so no line crosses its text. */
      const wide = widthOf(text, font)
      const left = anchor === 'start' ? x : anchor === 'end' ? x - wide : x - wide / 2
      const pad = 3 / view.scale
      marks.push(
        `<rect x="${left - pad}" y="${y - font * 0.92}" width="${wide + pad * 2}" height="${font * 1.24}" rx="${3 / view.scale}" fill="${current.ground}" stroke="none"/>`,
        `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${font}" font-weight="${strong ? 600 : 500}" fill="${strong ? current.ink : current.quiet}" fill-opacity="${faint ? 0.4 : 1}" stroke="${current.ground}" stroke-width="${halo * 2}">${escaped(text)}</text>`,
      )
    }
    /* Each hub's pill is taken space: a name never covers one. */
    // A pill keeps 4px clear around it, so no name touches its edge.
    const margin = 4 / view.scale
    /* Every drawn dot is taken too, so no name covers a note. */
    for (const node of nodes.values()) {
      const look = current.node(node.id)
      if (look.hidden || away(groupOf(node.id) ?? options.center)) {
        continue
      }
      const r = (radiusOf(node.size) + 2) / view.scale
      taken.push({ bottom: node.y + r, left: node.x - r, right: node.x + r, top: node.y - r })
    }
    const pillBoxes = pills().map(({ box }) => box)
    taken.push(
      ...pillBoxes.map((box) => ({
        bottom: box.bottom + margin,
        left: box.left - margin,
        right: box.right + margin,
        top: box.top - margin,
      })),
    )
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
        for (let step = 1; step < 20; step += 1) {
          const x = from.x + ((to.x - from.x) * step) / 20
          const y = from.y + ((to.y - from.y) * step) / 20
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
    if (focused && (width >= 600 || width < 2)) {
      columns(current, marks, size, halo)
    } else if (focused) {
      /* The opened column: each name after its dot, in up to three rows of the width left before the frame's edge or its controls. */
      const line = size * 1.25
      const controls = chromeOver(container)
      for (const node of nodes.values()) {
        const look = current.node(node.id)
        if (groupOf(node.id) !== focus || look.hidden) {
          continue
        }
        const gap = (radiusOf(node.size) + 6) / view.scale
        const x = node.x + gap
        const screenX = (x - view.x) * view.scale + width / 2
        const screenY = (node.y - view.y) * view.scale + height / 2
        const stop = Math.min(
          width - 12,
          ...controls
            .filter(
              (one) => one.top < screenY + 30 && one.bottom > screenY - 30 && one.left > screenX,
            )
            .map((one) => one.left - 10),
        )
        const rows = rowsOf(node.label, stop - screenX, NAME, 3)
        const top = node.y - ((rows.length - 1) * line) / 2
        const strong = look.selected || look.raised || node.id === hovered
        rows.forEach((row, index) => {
          name(row, x, top + index * line + size * 0.35, 'start', strong)
        })
      }
    } else {
      /* At rest, and in focus on a narrow drawing, where the fan is drawn large and each name sits by its dot. */
      /* While a note is selected the rest keep their names, faint, so the drawing keeps its context. */
      const selecting = [...nodes.keys()].some((id) => current.node(id).selected)
      const order = [...nodes.values()]
        .filter((node) => {
          const look = current.node(node.id)
          return (
            !look.hidden &&
            (look.label !== 'never' || node.id === hovered || selecting) &&
            (!focused || groupOf(node.id) === focus)
          )
        })
        .sort((one, other) => {
          const rank = (id: string): number => {
            const look = current.node(id)
            return look.selected || id === hovered
              ? 2
              : look.label === 'always' || look.raised
                ? 1
                : look.label === 'never'
                  ? -1
                  : 0
          }
          return rank(other.id) - rank(one.id) || other.size - one.size
        })
      for (const node of order) {
        const look = current.node(node.id)
        const hub = hubOf(node.id)
        /* Clear of the ring a selected note wears, so the ring never touches its name. */
        const gap = (radiusOf(node.size) + (look.selected ? 10 : 5)) / view.scale
        const edges = toDrawing({ bottom: height - 4, left: 4, right: width - 4, top: 4 })
        const roomRight = (edges.right - node.x - gap) * view.scale
        const roomLeft = (node.x - gap - edges.left) * view.scale
        const outward = node.x >= hub.x
        const want = widthOf(node.label, NAME)
        const first =
          width < 2
            ? outward
            : (outward ? roomRight : roomLeft) >= want
              ? outward
              : roomRight >= roomLeft
        const forced = look.selected || look.label === 'always' || node.id === hovered
        const limit = look.selected ? COLUMN * 1.6 : COLUMN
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
        if (narrow && !focused) {
          continue
        }
        /* A name that must show, where nothing is clear, takes its first place over whatever is there. */
        /* A faint name takes only a place beside its dot, never one a leader reaches. */
        const faint = look.label === 'never' && node.id !== hovered
        const plan = faint
          ? tries.filter((one) => one.dy === 0 && one.shift === 0)
          : forced
            ? [...tries, { ...(tries[0] as (typeof tries)[number]), over: true }]
            : tries
        for (const attempt of plan) {
          const room = width < 2 ? Infinity : (attempt.right ? roomRight : roomLeft) - attempt.shift
          const across = Math.min(limit, room) * attempt.cut
          /* Whole where it fits, else in two rows broken between words, and only then cut. */
          const rows =
            widthOf(node.label, NAME) <= across || width < 2
              ? [node.label]
              : attempt.cut === 1
                ? rowsOf(node.label, across, NAME, narrow ? 3 : 2)
                : [fitted(node.label, across, NAME)]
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
          const over = 'over' in attempt
          if (
            !clearOf(box, chrome) ||
            (!over && (!clearOf(box, taken) || !inside(box) || crossesSpoke(box)))
          ) {
            continue
          }
          const moved = attempt.dy !== 0 || attempt.shift > 0
          if (moved && !leaderClear(node, { x, y })) {
            continue
          }
          taken.push(box)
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
  }

  /** The focused group's names, in a column each side of its fan, each joined to its dot by a leader line. */
  const columns = (current: GraphLooks, marks: string[], size: number, halo: number): void => {
    const hub = hubAt.get(focus as string) as Point
    const members = [...nodes.values()].filter(
      (node) => groupOf(node.id) === focus && !current.node(node.id).hidden,
    )
    const { height, width } = sizeOfBox()
    const top = view.y - height / 2 / view.scale + PADDING / view.scale
    const bottom = view.y + height / 2 / view.scale - PADDING / view.scale
    const wide = Math.max(120, Math.min(COLUMN, width / 2 - 120)) / view.scale
    const line = size * 1.35
    for (const right of [true, false]) {
      const side = members.filter((node) => node.x >= hub.x === right)
      if (side.length === 0) {
        continue
      }
      const reach = right
        ? Math.max(...side.map((node) => node.x))
        : Math.min(...side.map((node) => node.x))
      const edge = right
        ? Math.min(
            view.x + width / 2 / view.scale - PADDING / view.scale - wide,
            reach + 40 / view.scale,
          )
        : Math.max(
            view.x - width / 2 / view.scale + PADDING / view.scale + wide,
            reach - 40 / view.scale,
          )
      const wrapped = new Map(side.map((node) => [node.id, rowsOf(node.label, wide * view.scale)]))
      /* Each name aims where its dot is seen from the column's edge, so the leaders fan out and never cross. */
      const middle = side.reduce((sum, node) => sum + node.y, 0) / side.length
      const away = (node: Point): number => Math.max(Math.abs(node.x - edge), 1 / view.scale)
      const spread = side.reduce((sum, node) => sum + away(node), 0) / side.length
      const at = stack(
        side.map((node) => ({
          height: (wrapped.get(node.id)?.length ?? 1) * line,
          id: node.id,
          y: middle + ((node.y - middle) * spread) / away(node),
        })),
        top,
        bottom,
        GAP / view.scale,
      )
      for (const node of side) {
        const look = current.node(node.id)
        const y = (at.get(node.id) ?? node.y) + size
        const end = right ? edge - 6 / view.scale : edge + 6 / view.scale
        const strong = look.selected || look.raised || node.id === hovered
        marks.push(
          `<path d="M${node.x} ${node.y}L${end + (right ? -10 : 10) / view.scale} ${y - size * 0.35}L${end} ${y - size * 0.35}" fill="none" stroke="${current.quiet}" stroke-opacity="${strong ? 0.6 : 0.3}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
        )
        ;(wrapped.get(node.id) ?? []).forEach((row, index) => {
          marks.push(
            `<text x="${edge}" y="${y + index * line}" text-anchor="${right ? 'start' : 'end'}" font-size="${size}" font-weight="${strong ? 600 : 500}" fill="${strong ? current.ink : current.quiet}" stroke="${current.ground}" stroke-width="${halo * 2}">${escaped(row)}</text>`,
          )
        })
      }
    }
  }

  const render = (): void => {
    drawRings()
    drawSpokes()
    drawLinks()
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
    cancelAnimationFrame(gliding)
    if (!animate) {
      view = next
      show()
      return
    }
    const from = view
    const started = performance.now()
    const frame = (now: number): void => {
      const at = Math.min((now - started) / (STEP * steps), 1)
      const eased = ease(at)
      view = {
        scale: from.scale * (next.scale / from.scale) ** eased,
        x: from.x + (next.x - from.x) * eased,
        y: from.y + (next.y - from.y) * eased,
      }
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
    const box = boundsOf()
    if (box) {
      go(framing(box), animate, true)
    }
  }

  /** The view that fills the box with a group's fan, leaving room for a column of names each side. */
  const focusView = (group: string): View | undefined => {
    const ids = groups.find((one) => one.name === group)?.ids.filter((id) => nodes.has(id)) ?? []
    const hub = hubAt.get(group)
    const box = boundsOf(ids)
    if (!box || !hub) {
      return undefined
    }
    const { height, width } = sizeOfBox()
    const wide = width >= 600
    if (!wide && width > 1) {
      /* The opened column: a unit a row, the hub's pill clear of the start, the column centered down the room the legend leaves. */
      const scale = rowOf(ids.length)
      const clear = clearing()
      const pill = pillOf(group, countOf(group), false, shrink()).width
      const atX = 18 + pill / 2
      const atY = clear.top + (height - clear.top - clear.bottom) / 2
      return {
        scale,
        x: hub.x - (atX - width / 2) / scale,
        y: hub.y - (atY - height / 2) / scale,
      }
    }
    /* Room each side for the column of names. */
    const room = Math.min(COLUMN, width / 2 - 120) + 48
    const fit = framing(
      {
        bottom: Math.max(box.bottom, hub.y),
        left: Math.min(box.left, hub.x),
        right: Math.max(box.right, hub.x),
        top: Math.min(box.top, hub.y),
      },
      room,
    )
    /* **No closer than a few times the whole ring**, so a group of a few notes is not stretched across the box. */
    const whole = boundsOf()
    return whole ? { ...fit, scale: Math.min(fit.scale, framing(whole).scale * 3.2) } : fit
  }

  /* Drag to pan and the wheel to zoom, as far as the frame's gestures allow.
     A press that did not move is a press, on a note or on a hub. */
  let dragging: { id: number; moved: boolean; x: number; y: number } | undefined
  const onDown = (event: PointerEvent): void => {
    if (
      event.button !== 0 ||
      mode === 'off' ||
      (mode === 'cooperative' && event.pointerType === 'touch')
    ) {
      dragging = undefined
      return
    }
    dragging = { id: event.pointerId, moved: false, x: event.clientX, y: event.clientY }
  }
  const onMove = (event: PointerEvent): void => {
    const over =
      (event.target as Element | null)?.closest?.('[data-id]')?.getAttribute('data-id') ?? undefined
    if (over !== hovered && !dragging?.moved) {
      hovered = over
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
      try {
        svg.setPointerCapture?.(event.pointerId)
      } catch {
        /* Nothing to capture. */
      }
    }
    dragging.x = event.clientX
    dragging.y = event.clientY
    cancelAnimationFrame(gliding)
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
    const target = event.target as Element | null
    const hub = target?.closest?.('[data-hub]')?.getAttribute('data-hub')
    if (hub !== undefined && hub !== null) {
      driver.focus(hub === focus || hub === options.center ? undefined : hub)
      return
    }
    press?.(target?.closest?.('[data-id]')?.getAttribute('data-id') ?? undefined)
  }
  const onLeave = (): void => {
    if (hovered !== undefined) {
      hovered = undefined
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
      nodes.set(node.id, { ...(nodes.get(node.id) ?? node), label: node.label, size: node.size })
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
      const next =
        group !== undefined && hubAt.has(group) && group !== options.center ? group : undefined
      focus = next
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
      layout()
      if (focus !== undefined && !hubAt.has(focus)) {
        focus = undefined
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
    look: (next) => {
      looks = next
      render()
    },
    onPress: (listener) => {
      press = listener
      return () => {
        press = undefined
      }
    },
    panBy: (x, y, animate) => {
      go({ ...view, x: view.x + x / view.scale, y: view.y + y / view.scale }, animate)
    },
    settle: (_unplaced, placed) => {
      /* **The layout is the driver's own**: every note sits in its group's
         fan whether or not it came with a place, so the ring reads the same
         each time the graph is drawn. */
      layout()
      show()
      if (framed || focus === undefined) {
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
    stop: () => {
      cancelAnimationFrame(gliding)
      cancelAnimationFrame(resizing)
      sized?.disconnect()
      held.stop()
      svg.removeEventListener('pointerdown', onDown)
      svg.removeEventListener('pointermove', onMove)
      svg.removeEventListener('pointerup', onUp)
      svg.removeEventListener('pointerleave', onLeave)
      svg.removeEventListener('wheel', onWheel)
      svg.remove()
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
