/** A point on the radial drawing, in its own units: the ring's radius is `RING`. */
export interface Point {
  x: number
  y: number
}

/** The radius of the outer ring, in the drawing's units. Hubs sit inside it, and notes reach to it. */
export const RING = 10

/** How far out a hub sits, as a share of the ring. */
export const HUB = 0.56

/** The two rows a group's notes fan along, as shares of the ring: alternate notes take the outer one. */
export const INNER = 0.74
export const OUTER = 0.84

/** The widest a group's fan opens, in radians, and how much each note widens it unless asked otherwise. */
const WIDEST = 0.56
export const PER_NOTE = 0.09

/** A note as the layout reads it: its `id` and its group, where it has one. */
export interface Placed {
  group?: string | undefined
  id: string
}

/** Where the layout put each note, and each group's hub with the bearing it sits on. */
export interface Radial {
  /** Each group's hub, by name: the center group's at the middle, at no angle. */
  hubs: Map<string, Point & { angle: number }>
  /** Each note, by `id`. */
  places: Map<string, Point>
}

/** The point at `share` of the ring along `angle`, measured clockwise from straight up. */
export const polar = (angle: number, share: number): Point => ({
  x: Math.cos(angle) * share * RING,
  y: Math.sin(angle) * share * RING,
})

/** How many notes a fan holds on one arc before it alternates two rows. */
export const ONE_ARC = 5

/** How near upright a hub's bearing is, as its sine, before its notes split either side of its spoke. */
export const UPRIGHT = 0.9

/** How far either side of an upright hub's spoke its notes stand, and how far apart its rows are, as shares of the ring. */
const SPLIT_X = 0.17
const SPLIT_NEAR = 0.3
const SPLIT_ONE = 0.22
const SPLIT_ROW = 0.11

/** How many middle notes flank the middle hub before they go round in rows. */
export const FLANKED = 6

/** How far from the middle the flanking notes sit, as a share of the ring. */
export const FLANK = 0.47

/** How far apart the flanking notes stand one above another, as a share of the ring. */
const FLANK_ROW = 0.12

/**
 * Lays notes out on a ring. **Each group is a hub** on an inner ring, in the
 * order the groups are given, starting straight up and going clockwise; the
 * `center` group, and any note without a group, sits in the middle. **A
 * group's notes fan out from its hub** in the order given, alternating
 * between two rows so neighbors do not touch, and the fan opens wider the
 * more notes it holds, up to about a sixth of a turn.
 */
export const radialLayout = (
  notes: readonly Placed[],
  order: readonly string[],
  center?: string,
  /* The share of the ring a small fan stands on: further out where pills are large beside the ring, as on a phone. */
  arc = OUTER,
  /* How much each note widens its fan, in radians: more where the drawing is wide enough to spread four dots apart. */
  per = PER_NOTE,
  /* How much wider than tall the ring is drawn: more than 1 where the drawing is much wider than tall, so the fans use its width. */
  stretch = 1,
  /* Whether an upright hub's notes split either side of its spoke: not on a phone, where its pill is as tall as a row and the pairs' spokes crossed. */
  split = true,
): Radial => {
  const outer = order.filter((name) => name !== center)
  const hubs = new Map<string, Point & { angle: number }>()
  outer.forEach((name, index) => {
    const angle = (index / Math.max(outer.length, 1)) * Math.PI * 2 - Math.PI / 2
    hubs.set(name, { ...polar(angle, HUB), angle })
  })
  const middle = center ?? ''
  hubs.set(middle, { angle: 0, x: 0, y: 0 })
  const members = new Map<string, Placed[]>()
  for (const note of notes) {
    const name = note.group !== undefined && hubs.has(note.group) ? note.group : middle
    members.set(name, [...(members.get(name) ?? []), note])
  }
  const places = new Map<string, Point>()
  /* **A few middle notes flank the middle hub**, either side of it in the gap
     between hubs nearest level, so their names run out level between the
     other pills instead of across their spokes (radial review, December 13,
     2026). More than FLANKED go round in rows. */
  const gaps =
    outer.length === 0
      ? [0]
      : outer.map((_, index) => ((index + 0.5) / outer.length) * Math.PI * 2 - Math.PI / 2)
  const level = gaps.reduce(
    (best, angle) => (Math.abs(Math.cos(angle)) > Math.abs(Math.cos(best)) ? angle : best),
    gaps[0] as number,
  )
  const toward = Math.cos(level) >= 0 ? level : level + Math.PI
  const flanked = (members.get(middle)?.length ?? 0) <= FLANKED
  for (const [name, list] of members) {
    const hub = hubs.get(name)
    if (!hub) {
      continue
    }
    list.forEach((note, index) => {
      if (name === middle && flanked) {
        const side = index % 2
        const count = Math.ceil((list.length - side) / 2)
        const row = Math.floor(index / 2)
        const base = polar(toward + side * Math.PI, FLANK)
        places.set(note.id, { x: base.x, y: base.y + (row - (count - 1) / 2) * FLANK_ROW * RING })
        return
      }
      if (name === middle) {
        /* The middle group goes round in three rows close to the center. */
        const angle = (index / list.length) * Math.PI * 2 + 0.2
        places.set(note.id, polar(angle, 0.15 + (index % 3) * 0.055))
        return
      }
      /* **A hub straight above or below the middle splits its notes** into
         pairs either side of its spoke, a row apiece going outward, with an
         odd last note further out on the end side: fanned, their level names ran into
         one another above the pill (radial review, December 13, 2026). */
      if (split && Math.abs(Math.sin(hub.angle)) > UPRIGHT && list.length <= ONE_ARC) {
        const out = Math.sign(Math.sin(hub.angle))
        const pairs = Math.floor(list.length / 2)
        const rows = Math.ceil(list.length / 2)
        const row = Math.floor(index / 2)
        const alone = index === list.length - 1 && list.length % 2 === 1
        const reach = arc * RING - (rows - 1 - row) * SPLIT_ROW * RING
        /* An odd last note stands to the end side of the spoke, named beside its dot like the rest. */
        const side = alone ? 1 : index % 2 ? 1 : -1
        /* The pair nearest the hub stands widest, out past the ends of its pill, so a line can leave a dot there without crossing the pill (radial review, December 13, 2026). */
        const wide = (pairs > 1 ? (row === 0 ? SPLIT_NEAR : SPLIT_X) : SPLIT_ONE) * RING
        places.set(note.id, { x: hub.x + side * wide, y: out * reach })
        return
      }
      const spread = Math.min(WIDEST, per * list.length)
      const step = list.length > 1 ? index / (list.length - 1) - 0.5 : 0
      /* A small fan stands on one arc, so its dots and their names keep one order; a large one alternates two rows for room. */
      const row = list.length <= ONE_ARC ? arc : index % 2 ? OUTER : INNER
      places.set(note.id, polar(hub.angle + step * spread, row))
    })
  }
  if (!members.has(middle) && center === undefined) {
    hubs.delete(middle)
  }
  if (stretch !== 1) {
    for (const hub of hubs.values()) {
      hub.x *= stretch
    }
    for (const place of places.values()) {
      place.x *= stretch
    }
  }
  return { hubs, places }
}

/**
 * The control point of a link drawn as a curve from `from` to `to` that
 * **bows away from `hub`**, so a link never runs through the hub its notes
 * fan from: a short link bows a little, and one that passes close to the hub
 * is pushed clear of it, never by more than a third of its length.
 */
export const bowFrom = (from: Point, to: Point, hub: Point, clearance: number): Point => {
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  const dx = middle.x - hub.x
  const dy = middle.y - hub.y
  const distance = Math.hypot(dx, dy) || 1
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const push = Math.min(length * 0.35, Math.max(0, clearance - distance) + length * 0.1)
  return { x: middle.x + (dx / distance) * push, y: middle.y + (dy / distance) * push }
}
