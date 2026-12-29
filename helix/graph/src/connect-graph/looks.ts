import { type ColorBytesAlpha, readColorAlpha } from '@fusion.dev/helix-core'

/**
 * The colors a graph is drawn in, each `rgb()`, read from the page's tokens
 * where the frame is.
 */
export interface GraphColors {
  /** A signal meaning something to look at: `accent`. */
  accent: string
  /** A signal meaning something went wrong: `danger`. */
  danger: string
  /** What the drawing is laid on, which faded notes are mixed toward: `background`. */
  ground: string
  /** The links: `border`. */
  line: string
  /** The labels: `foreground`. */
  ink: string
  /** A note in no group, and the links that touch the selected note: `foreground-muted`. */
  muted: string
  /** What a note's name is drawn on while the pointer is over it: `surface-overlay`. */
  overlay: string
  /** The selected note: `primary`. */
  primary: string
  /** One color for each group, in the order of the groups' names: `series-1` and on. */
  series: string[]
  /** A signal meaning something done: `success`. */
  success: string
  /** A signal meaning something to know: `info`. */
  info: string
  /** A signal meaning something to watch: `warning`. */
  warning: string
}

/** How many of the series tokens a graph reads. */
const SERIES = 24

/** The Helix token each color is read from. */
const TOKENS = {
  accent: '--helix-color-accent',
  danger: '--helix-color-danger',
  ground: '--helix-color-background',
  info: '--helix-color-info',
  ink: '--helix-color-foreground',
  line: '--helix-color-border',
  muted: '--helix-color-foreground-muted',
  overlay: '--helix-color-surface-overlay',
  primary: '--helix-color-primary',
  success: '--helix-color-success',
  warning: '--helix-color-warning',
} as const

/**
 * The page's colors where the frame is, or `null` while they cannot be read.
 *
 * **Settled by the browser and read back as `rgb()`**, because a token is not
 * a color yet: it is `light-dark()` over a ramp, which only the browser can
 * settle for the frame's scheme, and what it settles to may be `oklch()`,
 * which a WebGL renderer cannot parse. Read inside the frame, so a graph in a
 * dark region of a light page is drawn dark.
 *
 * **Not yet rather than never.** A stylesheet being swapped takes the tokens
 * away for a moment, which is `null` here, and the connector asks again on the
 * next change.
 *
 * **A see-through token is laid over the ground**, the color it is seen as in
 * the drawing. A theme may write its border as white at 12%, as the Fusion
 * site does, and an opaque reading refused it: the colors never arrived, and
 * the Cortex trace drew every note in the renderer's own gray, its chosen
 * answer unlit and its groups unnamed.
 */
export const graphColorsFrom = (element: Element): GraphColors | null => {
  if (typeof document === 'undefined') {
    return null
  }
  const probe = document.createElement('span')
  probe.style.display = 'none'
  probe.setAttribute('aria-hidden', 'true')
  element.append(probe)
  try {
    const bytesOf = (token: string): ColorBytesAlpha | null => {
      if (getComputedStyle(probe).getPropertyValue(token).trim() === '') {
        return null
      }
      probe.style.color = `var(${token})`
      return readColorAlpha(getComputedStyle(probe).color) ?? null
    }
    const ground = bytesOf(TOKENS.ground)
    const read = (token: string): string | null => {
      const bytes = bytesOf(token)
      if (!bytes || !ground) {
        return null
      }
      const [red, green, blue, alpha] = bytes
      const over = (one: number, under: number): number =>
        Math.round(one * alpha + under * (1 - alpha))
      return `rgb(${over(red, ground[0])}, ${over(green, ground[1])}, ${over(blue, ground[2])})`
    }
    const named = Object.fromEntries(
      Object.entries(TOKENS).map(([name, token]) => [name, read(token)]),
    ) as Record<keyof typeof TOKENS, string | null>
    if (Object.values(named).some((one) => one === null)) {
      return null
    }
    const series: string[] = []
    for (let at = 1; at <= SERIES; at++) {
      const one = read(`--helix-color-series-${at}`)
      if (one === null) {
        break
      }
      series.push(one)
    }
    return { ...(named as Record<keyof typeof TOKENS, string>), series }
  } finally {
    probe.remove()
  }
}

/** The size a note's name at rest is drawn at, in pixels, where the theme's smallest text is as it comes. */
const NAME = 12

/**
 * How much larger than their own sizes the names in the drawing are drawn,
 * from the `--helix-text-xs` that reaches `element`. 1 where it is no size.
 */
export const textScaleFrom = (element: Element): number => {
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `display:none;font-size:var(--helix-text-xs, ${NAME}px)`
  element.append(probe)
  const size = Number.parseFloat(getComputedStyle(probe).fontSize)
  probe.remove()
  return size > 0 ? size / NAME : 1
}

/** An `rgb()` color's red, green and blue, from 0 to 255, each `missing` where the color does not say. */
export const rgbOf = (color: string, missing = 128): [number, number, number] => {
  const [red = missing, green = missing, blue = missing] = color.match(/[\d.]+/g)?.map(Number) ?? []
  return [red, green, blue]
}

/** One `rgb()` moved toward another by `amount`, from 0 to 1. */
export const mixRgb = (from: string, to: string, amount: number): string => {
  const [one, other] = [rgbOf(from, 0), rgbOf(to, 0)]
  const channel = (at: 0 | 1 | 2): number => Math.round(one[at] + (other[at] - one[at]) * amount)
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`
}

/** How one note is drawn. */
export interface NodeLook {
  /** The color it is drawn in: its own, or faded toward the ground where the selection sets it back. */
  color: string
  /** Outside the local graph that `depth` keeps. */
  hidden: boolean
  /**
   * When its name is drawn: `always`, whatever the room, as the selected
   * note's is; `room`, where it does not cover another name, as the
   * renderer decides for every note at rest; `never`, as a faded note's is.
   *
   * **The neighbors get room and not always.** Forced, a hub's twenty
   * neighbors drew their names over each other in a knot nobody could read.
   */
  label: 'always' | 'never' | 'room'
  /** How heavily it is drawn, where the note says. */
  emphasis?: 'outlined' | 'solid' | 'subtle' | undefined
  /** How strongly it glows, from 0 to 1: the selected note's halo. */
  glow: number
  /** What it is drawn as made of, where the note says. */
  material?: 'frosted' | 'glass' | 'mark' | undefined
  /**
   * The note the keys are on in the frame's list or search field, which a
   * renderer marks as it marks the note under the pointer, so a reader moving
   * by the keys sees where they are in the drawing.
   */
  keyed?: boolean | undefined
  /** Drawn over the rest, as the selected note and its neighbors are. */
  raised: boolean
  /** The selected note. */
  selected: boolean
  /** Its shape, where the note says. */
  shape?: 'circle' | 'dashed-ring' | 'diamond' | 'ring' | 'square' | undefined
  /**
   * Its color says something about the note, where a group's color only says
   * which group it is in: a tone's, such as `danger`, or under the `ink`
   * palette the accent a note that asks for a look is drawn in.
   */
  toned?: boolean | undefined
}

/** A tone from the `tone` axis. */
export type GraphTone = 'accent' | 'danger' | 'info' | 'neutral' | 'primary' | 'success' | 'warning'

/** What the looks read off one note. */
export interface NoteFacts {
  emphasis?: NodeLook['emphasis']
  group?: string | undefined
  material?: NodeLook['material']
  shape?: NodeLook['shape']
  tone?: GraphTone | undefined
}

/** A tone's color: `neutral` is the muted ink, and no tone is `primary`. */
export const toneColor = (colors: GraphColors, tone: GraphTone | undefined): string =>
  tone === undefined || tone === 'primary'
    ? colors.primary
    : tone === 'neutral'
      ? colors.muted
      : colors[tone]

/** How one link is drawn. */
export interface LinkLook {
  /** The color it is drawn in. */
  color: string
  /** Outside the local graph that `depth` keeps. */
  hidden: boolean
  /** Drawn over the rest, as a link that touches the selected note is. */
  raised: boolean
}

/** How every note and link is drawn, asked one at a time, so ten thousand cost nothing until drawn. */
export interface GraphLooks {
  /** A note's own color, its tone's or its group's, whatever the selection fades. */
  colorOf(id: string): string
  /** The typefaces the labels are drawn in: the frame's own font stack, as CSS writes it. */
  font: string
  /** What the drawing is laid on, which a name is ringed in so it reads over the links. */
  ground: string
  /** The color the labels are drawn in. */
  ink: string
  /** The note the keys are on in the frame's list or search field, which a renderer marks as it marks the note under the pointer. */
  keyed?: string | undefined
  /**
   * The color a renderer rings the selected note in: the ink, or the accent
   * under the `ink` palette, where the ink is every note's color and a ring
   * in it would not stand out. Where absent, the ink.
   */
  mark?: string | undefined
  /**
   * How much larger than their own sizes the names are drawn, which are 12
   * pixels for a note's at rest, from the theme's smallest text. Where absent, 1.
   */
  textScale?: number | undefined
  /** What a name is drawn on while the pointer is over its note. */
  overlay: string
  /** The quieter ink a name at rest is drawn in, beside the selected note's and its neighbors'. */
  quiet: string
  /** How the link from `source` to `target` is drawn. */
  link(source: string, target: string): LinkLook
  /** How the note `id` is drawn. */
  node(id: string): NodeLook
}

/**
 * How far a note outside the selected one's neighborhood is faded toward the
 * ground. At 0.75 a muted note on the light ground worked out to about 1.4:1
 * and read as a smudge. At 0.6 it is about 1.8:1, a note set back and still
 * well under the neighborhood's full color.
 */
const FADED = 0.6

/**
 * The same on a dark ground, where a note mixed 0.6 toward black fell to
 * about 1.3:1 and dropped out of the drawing (radial review, December 13,
 * 2026). At 0.42 it keeps about 2:1, still well under the neighborhood.
 */
const FADED_DARK = 0.42

/**
 * How far a group's series color is moved toward the muted ink before a note
 * is drawn in it. The series are chosen to be told apart in a bar chart, at
 * full chroma, and a thousand notes in them at once read as confetti. At 0.3
 * the groups stay apart, which is what they are for, and no group is a
 * primary.
 */
export const TEMPER = 0.3

/**
 * How far a group's color is then moved toward the brand, so every group
 * sits in one family and the graph takes the page's temperature: cool under
 * the default brand, warm under a warm one. Small, so the groups stay apart.
 */
export const COOL = 0.14

/**
 * Which colors the notes are drawn in: `series`, each group in its own, or
 * `ink`, every note in the page's ink with the accent as the one signal.
 */
export type GraphPalette = 'ink' | 'series'

/**
 * How the graph is drawn for one selection.
 *
 * **The neighborhood stands out and the rest steps back**, which is what
 * selecting a note in a graph of thousands is for: the selected note
 * glowing, the notes it links to and from in their groups' colors with
 * their names drawn where there is room, and every other note faded toward
 * the ground, unnamed. With
 * nothing selected, every note is in its group's color.
 *
 * Groups take the series in the order of their names, so a group keeps its
 * color whichever notes a page loads first.
 */
export const looksOf = (options: {
  /**
   * Whether a link is one the selection reaches along, which lights it. The
   * links that touch the selected note, where not given.
   */
  along?: ((source: string, target: string) => boolean) | undefined
  colors: GraphColors
  font?: string | undefined
  groups: readonly string[]
  /** The note the keys are on in the frame's list or search field, where they are on one. */
  keyed?: string | undefined
  /** How many links the graph draws, which sets how far a link at rest steps back. */
  links?: number | undefined
  near: ReadonlySet<string>
  noteOf: (id: string) => NoteFacts | undefined
  /**
   * `ink` draws every note in the ink, and in the accent the selected note,
   * the links it lights, and the notes that ask for a look, by a tone other
   * than `neutral` or an `outlined` emphasis. `series`, the default, draws
   * each group in its own color.
   */
  palette?: GraphPalette | undefined
  selected: string | undefined
  shown: ReadonlySet<string> | undefined
  /** How much larger than their own sizes the names are drawn. */
  textScale?: number | undefined
}): GraphLooks => {
  const { colors, keyed, near, noteOf, selected, shown } = options
  const inked = options.palette === 'ink'
  /** Whether a note asks for a look: a tone other than `neutral`, or an outline. */
  const signals = (id: string): boolean => {
    const note = noteOf(id)
    return (note?.tone !== undefined && note.tone !== 'neutral') || note?.emphasis === 'outlined'
  }
  const order = new Map([...new Set(options.groups)].sort().map((group, at) => [group, at]))
  const own = (id: string): string => {
    const note = noteOf(id)
    /* **One ink and one signal**: the groups told apart by place and name
       alone, and the accent kept for the notes that ask for a look. */
    if (inked) {
      return signals(id) ? colors.accent : note?.tone === 'neutral' ? colors.muted : colors.ink
    }
    if (note?.tone) {
      return toneColor(colors, note.tone)
    }
    const group = note?.group
    const at = group === undefined ? undefined : order.get(group)
    return at === undefined || colors.series.length === 0
      ? colors.muted
      : mixRgb(
          mixRgb(colors.series[at % colors.series.length] as string, colors.muted, TEMPER),
          colors.primary,
          COOL,
        )
  }
  const focused = selected !== undefined
  /* The selected note's color, which the links it lights take: its own, or
     the accent under `ink`, where its own is the ink every note shares. */
  const lit = selected !== undefined && !inked ? own(selected) : colors.accent
  const hidden = (id: string): boolean => shown !== undefined && !shown.has(id)
  /* **A link at rest steps back as far as the graph is dense**: thousands of
     links drawn plainly cover the notes in a web, and a few dozen drawn as
     faintly vanish, though in a small graph the links are the point. From
     0.35 of the way to the ground at fifty links or fewer to 0.72 at two
     thousand or more, evenly by the order of the count between. */
  const count = options.links ?? 2000
  const along = Math.min(Math.max(Math.log(count / 50) / Math.log(2000 / 50), 0), 1)
  const rest = 0.35 + (0.72 - 0.35) * along
  const [red, green, blue] = rgbOf(colors.ground, 255)
  const fade = 0.2126 * red + 0.7152 * green + 0.0722 * blue < 128 ? FADED_DARK : FADED
  return {
    colorOf: own,
    font: options.font || 'sans-serif',
    ground: colors.ground,
    ink: colors.ink,
    keyed,
    link: (source, target) => {
      const touches =
        focused &&
        (options.along ? options.along(source, target) : source === selected || target === selected)
      /* **Tinted by the note it leaves**, faintly, so a cluster reads as a
         region of its own color and not a gray web. The selected note's
         links take its color, and every other steps back. */
      return {
        color: touches
          ? lit
          : focused
            ? mixRgb(colors.line, colors.ground, 0.6)
            : mixRgb(own(source), colors.ground, rest),
        hidden: hidden(source) || hidden(target),
        raised: touches,
      }
    },
    mark: inked ? colors.accent : colors.ink,
    node: (id) => {
      const note = noteOf(id)
      const facts = {
        emphasis: note?.emphasis,
        material: note?.material,
        shape: note?.shape,
        toned: (inked ? signals(id) : note?.tone) ? true : undefined,
      }
      /* **The selected note keeps its own color**, its tone or its group's,
         and is told apart by its glow, its size and its name: drawn in the
         brand color, an incident selected stopped looking like one. */
      if (id === selected) {
        return {
          ...facts,
          color: lit,
          glow: 1,
          hidden: hidden(id),
          keyed: id === keyed,
          label: 'always',
          raised: true,
          selected: true,
        }
      }
      const neighbor = focused && near.has(id)
      /* The note the keys are on keeps its color and its name wherever it
         is, as the note under the pointer does. */
      const faded = focused && !neighbor && id !== keyed
      return {
        ...facts,
        color: faded ? mixRgb(own(id), colors.ground, fade) : own(id),
        glow: 0,
        hidden: hidden(id),
        keyed: id === keyed,
        label: id === keyed ? 'always' : faded ? 'never' : 'room',
        raised: neighbor || id === keyed,
        selected: false,
      }
    },
    overlay: colors.overlay,
    quiet: colors.muted,
    textScale: options.textScale,
  }
}
