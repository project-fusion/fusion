/**
 * How a move is animated: the page's own duration and curve.
 *
 * `null` where it is a jump instead, which is what a reader who asked for
 * less motion gets and what a theme whose durations are zero, the `instant`
 * character, asks for.
 */
export interface MapMotion {
  /** In milliseconds. */
  duration: number
  /** Progress through the time in, progress through the move out, both 0 to 1. */
  easing(t: number): number
}

/**
 * Which of the page's paces a move is: a step, a pan or a zoom a reader asked
 * for one press at a time; a travel, the view carried to a place nearby; or a
 * journey, a large camera move such as a tilt into 3D or framing a far place.
 */
export type MapPace = 'journey' | 'step' | 'travel'

/**
 * How many slow durations a journey takes, which is how the token is written.
 * A page that sets the slow duration and has no journey token of its own gets
 * the same multiple of its own slow duration.
 */
const JOURNEY = 2

/**
 * The shipped values, for a page with no Helix tokens on it, which still
 * wants the move animated rather than jumped.
 */
const SHIPPED = {
  journey: { curve: 'cubic-bezier(0.2, 0, 0, 1)', duration: 320 * JOURNEY },
  step: { curve: 'cubic-bezier(0.2, 0, 0, 1)', duration: 200 },
  travel: { curve: 'cubic-bezier(0.3, 0, 0, 1.2)', duration: 320 },
} as const

/**
 * A step a press takes, a travel to a place, and a journey across the map.
 *
 * **A journey takes the standard curve.** The emphasized curve passes its end
 * and comes back, which on a panel reads as arrival and on a camera reads as
 * the map bouncing past where it was going. The standard curve starts from
 * rest and settles without passing its end, so a long tilt or a far fit does
 * not lurch at the start or the finish.
 */
const TOKENS = {
  journey: { curve: '--helix-easing-standard', duration: '--helix-duration-journey' },
  step: { curve: '--helix-easing-standard', duration: '--helix-duration-normal' },
  travel: { curve: '--helix-easing-emphasized', duration: '--helix-duration-slow' },
} as const

/** One CSS time in milliseconds, or `null` where it is not one. */
const timeOf = (css: string): number | null => {
  const match = /^\s*(-?\d*\.?\d+)(ms|s)\s*$/i.exec(css)
  if (!match) {
    return null
  }
  const value = Number(match[1])
  return match[2]?.toLowerCase() === 's' ? value * 1000 : value
}

/**
 * A CSS time in milliseconds, or `null` where it is not one.
 *
 * **A time times a number is read too**, as `calc(320ms * 2)`. That is what a
 * browser hands back for the journey token, which is written as a multiple of
 * the slow one: a custom property with no registered type keeps its `calc()`
 * after the `var()` inside it is replaced.
 */
export const millisecondsOf = (css: string): number | null => {
  const product = /^\s*calc\(\s*([^*()]+?)\s*\*\s*([^*()]+?)\s*\)\s*$/i.exec(css)
  if (!product) {
    return timeOf(css)
  }
  const [, left = '', right = ''] = product
  const first = timeOf(left)
  const time = first ?? timeOf(right)
  const factor = Number(first === null ? left : right)
  return time === null || Number.isNaN(factor) ? null : time * factor
}

/** A cubic Bézier from its two control points, solved for progress at each time. */
const cubic = (x1: number, y1: number, x2: number, y2: number): ((t: number) => number) => {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const x = (s: number): number => ((ax * s + bx) * s + cx) * s
  const y = (s: number): number => ((ay * s + by) * s + cy) * s
  const slope = (s: number): number => (3 * ax * s + 2 * bx) * s + cx
  /* The parameter whose x is the time asked: Newton first, which is quick
     wherever the curve is not flat, then halving, which always lands. */
  const solve = (time: number): number => {
    let s = time
    for (let round = 0; round < 8; round++) {
      const error = x(s) - time
      if (Math.abs(error) < 1e-6) {
        return s
      }
      const d = slope(s)
      if (Math.abs(d) < 1e-6) {
        break
      }
      s -= error / d
    }
    let low = 0
    let high = 1
    s = time
    for (let round = 0; round < 32; round++) {
      const at = x(s)
      if (Math.abs(at - time) < 1e-6) {
        break
      }
      if (at < time) {
        low = s
      } else {
        high = s
      }
      s = (low + high) / 2
    }
    return s
  }
  return (t) => (t <= 0 ? 0 : t >= 1 ? 1 : y(solve(t)))
}

/**
 * CSS `linear()`: outputs at inputs, joined by straight lines.
 *
 * Each entry is an output and up to two input percentages. Where an input is
 * left out, the first is 0, the last is 100%, and the ones between are spread
 * evenly between the nearest they sit between, which is how the spec places
 * them. An input earlier than the one before it is taken as that one.
 */
const piecewise = (body: string): ((t: number) => number) | null => {
  const points: { at: number | null; value: number }[] = []
  for (const entry of body.split(',')) {
    const parts = entry.trim().split(/\s+/).filter(Boolean)
    const value = Number(parts[0])
    if (parts.length === 0 || Number.isNaN(value)) {
      return null
    }
    const stops = parts
      .slice(1)
      .map((part) => (part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number.NaN))
    if (stops.some(Number.isNaN)) {
      return null
    }
    if (stops.length === 0) {
      points.push({ at: null, value })
    }
    for (const stop of stops) {
      points.push({ at: stop, value })
    }
  }
  if (points.length < 2) {
    return null
  }
  const first = points[0]
  const last = points[points.length - 1]
  if (first && first.at === null) {
    first.at = 0
  }
  if (last && last.at === null) {
    last.at = 1
  }
  let latest = 0
  for (let index = 0; index < points.length; index++) {
    const point = points[index] as { at: number | null; value: number }
    if (point.at !== null) {
      point.at = Math.max(point.at, latest)
      latest = point.at
      continue
    }
    let next = index + 1
    while ((points[next] as { at: number | null }).at === null) {
      next += 1
    }
    const end = (points[next] as { at: number }).at
    const span = next - index + 1
    point.at = latest + (end - latest) / span
    latest = point.at
  }
  const placed = points as { at: number; value: number }[]
  return (t) => {
    if (t <= 0) {
      return (placed[0] as { value: number }).value
    }
    for (let index = 1; index < placed.length; index++) {
      const from = placed[index - 1] as { at: number; value: number }
      const to = placed[index] as { at: number; value: number }
      if (t <= to.at) {
        return to.at === from.at
          ? to.value
          : from.value + ((t - from.at) / (to.at - from.at)) * (to.value - from.value)
      }
    }
    return (placed[placed.length - 1] as { value: number }).value
  }
}

const KEYWORDS: Record<string, [number, number, number, number]> = {
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  'ease-out': [0, 0, 0.58, 1],
}

/**
 * A CSS easing as a function a renderer can call: `cubic-bezier()`, `linear`,
 * `linear()` with its stops, and the four named curves. What it cannot read,
 * `steps()` among it, is the standard curve rather than an error, since a map
 * that eases the wrong way is better than one that throws mid-pan.
 */
export const easingOf = (css: string): ((t: number) => number) => {
  const value = css.trim().toLowerCase()
  if (value === 'linear') {
    return (t) => Math.min(Math.max(t, 0), 1)
  }
  const named = KEYWORDS[value]
  if (named) {
    return cubic(...named)
  }
  const bezier = /^cubic-bezier\(([^)]*)\)$/.exec(value)
  const points = bezier?.[1]?.split(',').map(Number)
  if (points?.length === 4 && points.every((one) => !Number.isNaN(one))) {
    return cubic(...(points as [number, number, number, number]))
  }
  const line = /^linear\(([\s\S]*)\)$/.exec(value)
  const joined = line?.[1] ? piecewise(line[1]) : null
  if (joined) {
    return joined
  }
  return cubic(0.2, 0, 0, 1)
}

/** Whether the reader asked for less motion, read when it is needed. */
export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A pace's duration on the page, from its own token, then from the slow one, then shipped. */
const durationOf = (style: CSSStyleDeclaration, pace: MapPace): number => {
  const own = millisecondsOf(style.getPropertyValue(TOKENS[pace].duration))
  if (own !== null) {
    return own
  }
  const slow =
    pace === 'journey' ? millisecondsOf(style.getPropertyValue(TOKENS.travel.duration)) : null
  return slow === null ? SHIPPED[pace].duration : slow * JOURNEY
}

/**
 * The motion a move should have, read off the page where the map is at the
 * moment it moves, so a theme that changes changes the next pan with it.
 *
 * **The motion comes from the page's tokens.** A step is the
 * standard duration and curve, and a travel the slow duration and the
 * emphasized curve, the same pair a panel sliding open takes. A journey is the
 * journey duration, twice the slow one, along the standard curve. A duration
 * of zero is a jump, which is how the `instant` character reads; a page with
 * no Helix tokens gets the shipped values, so it still moves.
 *
 * **Every journey takes the same duration.** A duration scaled to the
 * distance needs the camera the move ends at, which only the renderer works
 * out once it has framed the bounds, and it would be a time no theme could
 * set. The token keeps the pace a theme decision.
 */
export const motionOf = (element: Element, pace: MapPace): MapMotion | null => {
  if (reducedMotion()) {
    return null
  }
  const style = getComputedStyle(element)
  const tokens = TOKENS[pace]
  const duration = durationOf(style, pace)
  if (duration <= 0) {
    return null
  }
  const curve = style.getPropertyValue(tokens.curve).trim() || SHIPPED[pace].curve
  return { duration, easing: easingOf(curve) }
}
