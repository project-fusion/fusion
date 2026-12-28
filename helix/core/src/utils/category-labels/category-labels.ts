/** One reading on a category axis: its name, and the instant it stands for, where it has one. */
export interface Category {
  /**
   * The reading's own name, which is what is drawn under it.
   */
  label: string
  /**
   * The machine-readable instant, from a `<time>` in the row's header.
   */
  when?: string
}

/** One reading's name drawn along a category axis, and the room it is given. */
export interface PlacedLabel {
  /**
   * The reading's place among the readings, counting from zero.
   */
  at: number
  /**
   * How much of the axis the name's room takes, as a percentage.
   */
  size: number
  /**
   * Where the name's room starts, as a percentage of the axis from its start.
   */
  start: number
}

/** How long a category axis is and how long each name on it is, in pixels. */
export interface AxisLengths {
  /**
   * The least room left between two names.
   */
  gap: number
  /**
   * The axis' own length.
   */
  length: number
  /**
   * How long the name of the reading at this place is, along the axis.
   */
  name: (at: number) => number
}

/**
 * How many names are drawn while the axis is not measured: before its first
 * layout, and where there is no layout at all, as on a server or in a DOM
 * without boxes. Every name up to this many, which is more than any axis
 * holds at a readable size, and a share of them past it.
 */
export const UNMEASURED_LABELS = 100

/** A rung of a ladder: which bucket each reading falls in, and roughly how many there are. */
interface Rung {
  /** The bucket of the reading at this place. A name is drawn where the bucket changes. */
  bucket: (at: number) => number
  /** About how many buckets the readings span, to pass over a rung far too fine to fit. */
  estimate: number
  /** Whether the first reading falls on the step, as it does for plain names. */
  from?: boolean
}

/** The 1, 2 and 5 steps `ticks` takes, for the rung of this place on the ladder. */
const roundStep = (rung: number): number =>
  ([1, 2, 5][rung % 3] as number) * 10 ** Math.floor(rung / 3)

/**
 * Plain categories, such as names or months written as words: every reading,
 * every second, every fifth, every tenth, and on, counted from the first.
 */
const plainRungs = function* (count: number): Generator<Rung> {
  for (let rung = 0; ; rung += 1) {
    const step = roundStep(rung)
    yield { bucket: (at) => Math.floor(at / step), estimate: count / step, from: true }
    if (step >= count) {
      return
    }
  }
}

/**
 * Categories that are numbers in order, such as years: a name where the
 * readings cross a round number, the multiples of 1, 2 or 5 at some power of
 * ten, so the names drawn are 1990, 2000 and 2010.
 */
const numericRungs = function* (values: readonly number[]): Generator<Rung> {
  let finest = Number.POSITIVE_INFINITY
  for (let at = 1; at < values.length; at += 1) {
    finest = Math.min(finest, Math.abs((values[at] as number) - (values[at - 1] as number)))
  }
  const span = Math.abs((values.at(-1) as number) - (values[0] as number))
  const base = 10 ** Math.floor(Math.log10(finest))
  for (let rung = 0; ; rung += 1) {
    const step = base * roundStep(rung)
    /* From zero, so the names drawn are multiples of the step whatever the
       first reading is. The nudge keeps 0.30000000000000004 a multiple of 0.1. */
    yield {
      bucket: (at) => Math.floor((values[at] as number) / step + 1e-9),
      estimate: span / step,
    }
    if (step > span) {
      return
    }
  }
}

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Durations a clock is read in, finest first, up to a day. */
const CLOCK = [
  SECOND,
  5 * SECOND,
  15 * SECOND,
  30 * SECOND,
  MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
]

/**
 * Categories that are instants, from a `<time>` in each row's header: a name
 * where the readings cross into a new second, minute, hour, day, week, month,
 * quarter or year, at the finest of those that fits. So a year of days draws
 * the first reading of each month, and ten years draw the first of each year.
 *
 * `walls` are the instants on the clock the readings were written in: a
 * date with no time is read in UTC, as `Date.parse` reads it, and a time with
 * no zone in the page's own, so a day starts at midnight where it was written.
 */
const timeRungs = function* (walls: readonly number[]): Generator<Rung> {
  const span = Math.abs((walls.at(-1) as number) - (walls[0] as number))
  for (const step of CLOCK) {
    yield { bucket: (at) => Math.floor((walls[at] as number) / step), estimate: span / step }
  }
  /* 1 January 1970 was a Thursday, so three days on is a Monday. */
  yield {
    bucket: (at) => Math.floor((Math.floor((walls[at] as number) / DAY) + 3) / 7),
    estimate: span / (7 * DAY),
  }
  const months = (at: number): number => {
    const date = new Date(walls[at] as number)
    return date.getUTCFullYear() * 12 + date.getUTCMonth()
  }
  for (const step of [1, 3, 6]) {
    yield { bucket: (at) => Math.floor(months(at) / step), estimate: span / (step * 30 * DAY) }
  }
  for (let rung = 0; ; rung += 1) {
    const step = roundStep(rung)
    yield {
      bucket: (at) => Math.floor(Math.floor(months(at) / 12) / step),
      estimate: span / (step * 365 * DAY),
    }
    if (step * 365 * DAY > span) {
      return
    }
  }
}

/** Whether a list only rises, or only falls, which makes a round number crossable once. */
const ordered = (values: readonly number[], strict: boolean): boolean => {
  let rising = true
  let falling = true
  for (let at = 1; at < values.length; at += 1) {
    const step = (values[at] as number) - (values[at - 1] as number)
    rising &&= strict ? step > 0 : step >= 0
    falling &&= strict ? step < 0 : step <= 0
  }
  return rising || falling
}

/** A date with no time in it, which `Date.parse` reads as UTC midnight. */
const DATE_ONLY = /^\d{4}(-\d{2}(-\d{2})?)?$/

/**
 * The instants the readings stand for, on the clock they were written in, or
 * nothing where one has none or one that is no date.
 */
export const wallsOf = (categories: readonly Category[]): number[] | undefined => {
  if (categories.some((one) => one.when === undefined)) {
    return undefined
  }
  const walls = categories.map((one) => {
    const when = (one.when as string).trim()
    const instant = Date.parse(when)
    return DATE_ONLY.test(when) ? instant : instant - new Date(instant).getTimezoneOffset() * MINUTE
  })
  return walls.every(Number.isFinite) ? walls : undefined
}

/** A time that says which zone it is in. */
const ZONED = /(z|[+-]\d{2}:?\d{2})$/i

/**
 * The instants the readings stand for, to space them by, or nothing where one
 * has none.
 *
 * **Not the wall clock the names are chosen from**, which repeats an hour in
 * fall and skips one in spring, and is another clock on the server. A time
 * that names its zone is that instant everywhere. Times that name none are
 * read as they are written, so a day across a clock change is still a day.
 */
export const instantsOf = (categories: readonly Category[]): number[] | undefined => {
  const zoned = categories.some((one) => {
    const when = one.when?.trim() ?? ''
    return !DATE_ONLY.test(when) && ZONED.test(when)
  })
  if (!zoned) {
    return wallsOf(categories)
  }
  const instants = categories.map((one) => Date.parse(one.when?.trim() ?? ''))
  return instants.every(Number.isFinite) ? instants : undefined
}

/**
 * The ladder a category axis is thinned along, by what its names are: instants
 * where every reading carries one, numbers where every name is one and they
 * run in order, and plain names otherwise.
 */
const rungsOf = (categories: readonly Category[]): Generator<Rung> => {
  const count = categories.length
  const walls = count > 1 ? wallsOf(categories) : undefined
  if (walls && ordered(walls, false)) {
    return timeRungs(walls)
  }
  if (count > 1) {
    const values = categories.map((one) =>
      one.label.trim() === '' ? Number.NaN : Number(one.label.trim()),
    )
    if (values.every(Number.isFinite) && ordered(values, true)) {
      return numericRungs(values)
    }
  }
  return plainRungs(count)
}

/** The places where a rung's bucket changes, which is where its names are drawn. */
const changes = (rung: Rung, count: number): number[] => {
  const found = [0]
  let previous = rung.bucket(0)
  for (let at = 1; at < count; at += 1) {
    const bucket = rung.bucket(at)
    if (bucket !== previous) {
      found.push(at)
      previous = bucket
    }
  }
  return found
}

/** Where a reading stands along the axis, as a share of it from 0 to 1. */
type Center = (at: number) => number

/**
 * Where the name of the reading at this place sits along the axis, in pixels:
 * centered on its reading, and pushed inward at either end so it keeps half a
 * gap from the end of the axis.
 */
const extentOf =
  (center: Center, lengths: AxisLengths) =>
  (at: number): [number, number] => {
    const long = lengths.name(at)
    const middle = center(at) * lengths.length
    const inset = lengths.gap / 2
    const low = Math.max(inset, Math.min(middle - long / 2, lengths.length - inset - long))
    return [low, low + long]
  }

/**
 * The names kept from these candidates, or nothing where two of them collide.
 *
 * **The first is always kept**, so the axis says where it starts. Where the
 * readings are instants or numbers, a candidate too near it is dropped, since
 * the first is wherever the readings happen to start and is no round place of
 * its own. Plain names count their step from the first, so there a candidate
 * too near it means the step is too fine.
 *
 * **The last is kept only where it falls on the step.** Forced in, it took
 * the place of the step before it wherever the two collided, and twelve
 * months at 390px read Jan, Mar, May, Jul, Sep, then a gap, then Dec
 * (December 18, 2026). The names keep one step apart, and the axis ends with
 * the last name that falls on it. A collision between two candidates means the
 * rung is too fine for the axis, and the caller tries the next.
 */
const keep = (
  candidates: readonly number[],
  count: number,
  lengths: AxisLengths,
  center: Center,
  from = false,
): number[] | undefined => {
  const extent = extentOf(center, lengths)
  const kept = [0]
  let end = extent(0)[1]
  for (const at of candidates) {
    if (at === 0) {
      continue
    }
    const [low, high] = extent(at)
    if (low < end + lengths.gap) {
      if (kept.length === 1 && !from) {
        continue
      }
      return undefined
    }
    kept.push(at)
    end = high
  }
  /* The first alone is no step: the caller shares the axis between the two
     ends. */
  return kept.length === 1 && count > 1 ? undefined : kept
}

/**
 * How many times the smallest distance between two readings is a break between
 * them. Months are 28 to 31 days, so readings a month apart are one run, and a
 * weekend in a month of weekdays is a break.
 */
const BREAK = 1.5

/**
 * The names a step kept, and those of the readings it left out that have room.
 *
 * **For readings that are not evenly apart.** A step fits only where all of
 * its names do, so six checks with two of them three days apart drew the first
 * and the last alone, over an axis that was mostly empty.
 *
 * **By runs, so a regular axis stays regular.** A run is the readings whose
 * names would touch one after the next. One the step names twice or more is
 * read by its step, as a year of days is by its months, and a name between two
 * of those would be a date nobody expects. Any other run is named from its
 * first reading, every one that has room.
 */
const filled = (
  kept: readonly number[],
  count: number,
  lengths: AxisLengths,
  center: Center,
  slot: number,
): number[] => {
  const extent = extentOf(center, lengths)
  const all: number[] = []
  /* The next name the step kept. */
  let next = 0
  let end = Number.NEGATIVE_INFINITY
  for (let from = 0; from < count; ) {
    let to = from + 1
    while (to < count) {
      const apart = center(to) - center(to - 1)
      /* A name is measured only past a gap wide enough to be a break. */
      if (
        apart >= slot * BREAK &&
        apart * lengths.length > lengths.gap &&
        extent(to)[0] >= extent(to - 1)[1] + lengths.gap
      ) {
        break
      }
      to += 1
    }
    let named = next
    while (named < kept.length && (kept[named] as number) < to) {
      named += 1
    }
    const regular = named - next > 1
    for (let at = from; at < to; at += 1) {
      if (at === kept[next]) {
        all.push(at)
        end = extent(at)[1]
        next += 1
        continue
      }
      if (regular || center(at) * lengths.length < end) {
        continue
      }
      const [low, high] = extent(at)
      const limit = next < kept.length ? extent(kept[next] as number)[0] : lengths.length
      if (low >= end + lengths.gap && high + (next < kept.length ? lengths.gap : 0) <= limit) {
        all.push(at)
        end = high
      }
    }
    from = to
  }
  return all
}

/** A number for a style, short enough to read in an inspector. */
const short = (value: number): number => Math.round(value * 10_000) / 10_000

/** A room as percentages of an axis this long. */
const percent = (at: number, low: number, high: number, length: number): PlacedLabel => ({
  at,
  size: short(((high - low) / length) * 100),
  start: short((low / length) * 100),
})

/**
 * The room each kept name is given, as percentages of the axis, with the name
 * centered in it.
 *
 * Measured, a room is the name's own extent widened toward its neighbors by
 * half the space between them, and toward an end of the axis by all of it, so
 * a name a little wider than measured is still not cut short. A name at an end
 * keeps the half gap `extentOf` left it, which is what lets it sit flush with
 * the end of the axis while centered in its room. With every name drawn and
 * each narrower than its slot, the rooms are the slots exactly.
 *
 * Unmeasured, a room is centered on its reading and reaches halfway to the
 * nearer neighbor, which with every name drawn is again the slot.
 */
const rooms = (
  kept: readonly number[],
  center: Center,
  lengths: AxisLengths | undefined,
): PlacedLabel[] => {
  const last = kept.length - 1
  if (last === 0) {
    return [{ at: kept[0] as number, size: 100, start: 0 }]
  }
  if (!lengths) {
    return kept.map((at, place) => {
      const before = place > 0 ? center(at) - center(kept[place - 1] as number) : 2 * center(at)
      const after =
        place < last ? center(kept[place + 1] as number) - center(at) : 2 * (1 - center(at))
      const half = Math.min(before, after) / 2
      return percent(at, center(at) - half, center(at) + half, 1)
    })
  }
  const length = lengths.length
  const extent = extentOf(center, lengths)
  const spans = kept.map(extent)
  /* Two names that cannot both fit share the axis, each cut to its half, so
     neither covers the other. */
  const [head, tail] = [spans[0] as [number, number], spans[last] as [number, number]]
  if (last === 1 && head[1] + lengths.gap > tail[0]) {
    return [
      percent(kept[0] as number, 0, length / 2, length),
      percent(kept[1] as number, length / 2, length, length),
    ]
  }
  return kept.map((at, place) => {
    const [low, high] = spans[place] as [number, number]
    const before = place > 0 ? (low - (spans[place - 1] as [number, number])[1]) / 2 : low
    const after =
      place < last ? ((spans[place + 1] as [number, number])[0] - high) / 2 : length - high
    const pad = Math.max(0, Math.min(before, after))
    return percent(at, low - pad, high + pad, length)
  })
}

/**
 * Which readings a category axis names, and where each name sits.
 *
 * **Every name where every name fits, and a regular share of them where they
 * do not.** One name per reading in a grid of equal columns truncated each name
 * to its column and, past a few hundred readings, laid them over one another:
 * 10,000 readings across 900 pixels gave each name under a tenth of a pixel and
 * built ten thousand elements to draw nothing legible. So the names that fit
 * are drawn and the rest are left out, one step apart from the first.
 *
 * **Which share depends on what the names are.** Instants, from a `<time>` in
 * every row, are named where they cross into a new period: the first of each
 * month, the first of each year. Numbers in order, such as years, are named
 * where they cross a round number. Anything else is named every so many
 * readings, counted from the first. Every share is the finest of a ladder of
 * round steps, 1, 2 and 5 at each power of ten, that leaves `gap` between every
 * two names at `length`.
 *
 * Without `lengths` the axis has not been measured, and every name is drawn up
 * to `UNMEASURED_LABELS`, which is what a page with no layout sees.
 *
 * `center` says where a reading stands along the axis, for one whose readings
 * are not the same distance apart, such as a time axis, and `slot` is the
 * smallest distance between two of them. Given a slot, a reading the step left
 * out is named too where it stands apart from the others and has room.
 *
 * A pure function, so the drawing and its specs share one answer. The names
 * are read for the reading's own words only: a reading's tooltip and its
 * spoken readout say its own name, whether or not the axis draws it.
 */
export const placeLabels = (
  categories: readonly Category[],
  lengths?: AxisLengths,
  center: Center = (at) => (at + 0.5) / categories.length,
  slot?: number,
): PlacedLabel[] => {
  const count = categories.length
  if (count === 0) {
    return []
  }
  if (!lengths || !(lengths.length > 0)) {
    let step = 1
    for (let rung = 0; count / step > UNMEASURED_LABELS; rung += 1) {
      step = roundStep(rung + 1)
    }
    const kept = Array.from({ length: Math.ceil(count / step) }, (_, place) => place * step)
    return rooms(kept, center, undefined)
  }
  /* A rung that would put more names on the axis than it has gaps for cannot
     fit, so it is passed over without being walked. The estimate is a span
     divided by a step and can be off by a bucket at each end, hence the
     factor. */
  const drawn = (kept: readonly number[]): PlacedLabel[] =>
    rooms(slot === undefined ? kept : filled(kept, count, lengths, center, slot), center, lengths)
  const most = (2 * lengths.length) / Math.max(lengths.gap, 1)
  if (count <= most) {
    const every = Array.from({ length: count }, (_, at) => at)
    const all = keep(every, count, lengths, center, true)
    if (all && all.length === count) {
      return rooms(all, center, lengths)
    }
  }
  for (const rung of rungsOf(categories)) {
    if (rung.estimate > most) {
      continue
    }
    const candidates = changes(rung, count)
    if (candidates.length === count) {
      continue
    }
    const kept = keep(candidates, count, lengths, center, rung.from)
    if (kept) {
      return drawn(kept)
    }
  }
  return drawn(count > 1 ? [0, count - 1] : [0])
}
