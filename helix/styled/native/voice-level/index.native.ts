/* `@fusion.dev/helix/voice-level` on React Native, written by hand: it draws
   shapes from readings many times a second, which no intermediate form
   describes. Core has the arithmetic, which the web's canvas draws from too,
   and `react-native-svg` draws the shapes here. */
import {
  bandFor,
  barCount,
  centered,
  ease,
  envelope,
  QUIET_STOP,
  SILENT,
  STILL_TIME,
  stillLength,
  unit,
  type VoiceLevelPattern,
  WAVE_LINES,
  type WaveLine,
  waveAt,
} from '@fusion.dev/helix-core/voice-level'
import { lookupWord } from '@fusion.dev/helix-core/words'
import {
  createElement,
  type ElementType,
  type ReactElement,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react'
import { View } from 'react-native'
import { useLocale, useReducedMotion, useTokens, vectorPackage } from '../helix-native'

export type { VoiceLevelPattern }

/** The hooks `HelixVoiceLevel` takes in `hooks`, each a field named for the web's. */
export type HelixVoiceLevelHooks = {
  /** The color of the second wave. Defaults to the accent color. */
  readonly accentColor?: string
  /** How many bars the spectrum draws, from 3 to 96. Defaults to `24`. */
  readonly bars?: number
  /** The height in points. Defaults to the icon size for `spectrum` and the control size for `waves`. */
  readonly blockSize?: number
  /** The color of the center bars and the main wave. Defaults to the primary color. */
  readonly color?: string
  /** The color of the bars at either end. Defaults to `color` at 55 percent. */
  readonly edgeColor?: string
  /** The width in points. Defaults to four times the height for `spectrum` and three times for `waves`. */
  readonly inlineSize?: number
}

/** What `HelixVoiceLevel` takes. */
export type HelixVoiceLevelProps = {
  /**
   * How loud each frequency band is, from `0` to `1`, lowest band first. Empty
   * draws every bar from `level`.
   */
  readonly bands?: string | readonly number[]
  /** The name where `label` is empty, "Voice level" by default. */
  readonly fallbackLabel?: string
  readonly hooks?: HelixVoiceLevelHooks
  /** The name a screen reader reads, such as "Your voice". */
  readonly label?: string
  /**
   * How loud the voice is, from `0` for silence to `1`.
   *
   * @default 0
   */
  readonly level?: number
  /** The drawing: a row of bars, one for each band, or three moving waves. */
  readonly pattern?: VoiceLevelPattern
  /**
   * Draws the readings as a still picture, with no easing.
   *
   * @default false
   */
  readonly still?: boolean
}

/** How faint the third wave, the still bar's track, and the end bars are against the main color. */
const FAINT = 0.45
const TRACK = 0.18
const EDGE = 0.55

/** The distance between two points of a wave, in points. */
const WAVE_STEP = 2

const numbers = (bands: string | readonly number[]): number[] =>
  (typeof bands === 'string'
    ? bands
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number)
    : bands
  ).map(unit)

/** What the drawing holds from one frame to the next. */
interface Drawing {
  quiet: number
  shown: number[]
  swing: number
  time: number
}

/** What is asked of it now. */
interface Asked {
  readonly bands: readonly number[]
  readonly count: number
  readonly level: number
}

const targets = ({ bands, count, level }: Asked): number[] =>
  Array.from({ length: count }, (_, at) => bandFor(bands, level, at, count) * envelope(at, count))

/** Moves every bar and the waves toward their readings over `delta` seconds. */
const step = (drawing: Drawing, asked: Asked, delta: number): void => {
  const goals = targets(asked)
  drawing.shown = goals.map((goal, at) => ease(drawing.shown[at] ?? 0, goal, delta))
  drawing.swing = ease(drawing.swing, asked.level, delta)
  drawing.time += delta
  const top = Math.max(asked.level, drawing.swing, ...goals, ...drawing.shown)
  drawing.quiet = top > SILENT ? 0 : drawing.quiet + delta
}

/** A bar with round ends, as a path. */
const bar = (x: number, y: number, width: number, height: number): string => {
  const round = Math.min(width, height) / 2
  const [across, down] = [width - 2 * round, height - 2 * round]
  const arc = (dx: number, dy: number) => `a${round} ${round} 0 0 1 ${dx} ${dy}`
  return `M${x + round} ${y}h${across}${arc(round, round)}v${down}${arc(-round, round)}h${-across}${arc(-round, -round)}v${-down}${arc(round, -round)}z`
}

interface Box {
  readonly height: number
  readonly width: number
}

const thicknessOf = (width: number, count: number): number =>
  Math.min(4, Math.max(1.5, (width / count) * 0.5))

/** The center bars and the end bars, one path each. */
const spectrum = (shown: readonly number[], { height, width }: Box): [string, string] => {
  const count = shown.length
  const slot = width / count
  const thick = thicknessOf(width, count)
  const paths: [string, string] = ['', '']
  shown.forEach((value, at) => {
    const tall = thick + value * (height - thick)
    paths[centered(at, count) ? 0 : 1] += bar(
      slot * (at + 0.5) - thick / 2,
      (height - tall) / 2,
      thick,
      tall,
    )
  })
  return paths
}

const wave = (line: WaveLine, swing: number, time: number, { height, width }: Box): string => {
  const middle = height / 2
  const reach = Math.max(0, middle - line.width) * swing
  let path = `M0 ${middle}`
  for (let x = WAVE_STEP; x < width; x += WAVE_STEP) {
    path += `L${x} ${(middle - reach * waveAt(line, x / width, time)).toFixed(2)}`
  }
  return `${path}L${width} ${middle}`
}

/**
 * Runs the drawing a frame at a time while there is something to draw, and
 * stops once it has rested at zero.
 */
const useDrawing = (asked: Asked, moves: boolean): Drawing => {
  const drawing = useRef<Drawing>({ quiet: 0, shown: [], swing: 0, time: STILL_TIME }).current
  const now = useRef(asked)
  now.current = asked
  const [, drawAgain] = useReducer((count: number) => count + 1, 0)
  const sounding = asked.level > SILENT || asked.bands.some((band) => band > SILENT)
  const running = useRef(false)
  const frame = useRef(0)
  useEffect(() => {
    if (!moves || !sounding || running.current) {
      return
    }
    running.current = true
    drawing.quiet = 0
    let before: number | undefined
    const next = (at: number) => {
      /* A frame after a pause moves as one frame does. */
      step(drawing, now.current, before === undefined ? 0 : Math.min(0.1, (at - before) / 1000))
      before = at
      drawAgain()
      if (drawing.quiet >= QUIET_STOP) {
        running.current = false
      } else {
        frame.current = requestAnimationFrame(next)
      }
    }
    frame.current = requestAnimationFrame(next)
  }, [drawing, moves, sounding])
  /* `moves` turning off, or the component leaving, ends the loop. The one above
     outlives a level that falls silent, which it eases down. */
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      running.current = false
    },
    [moves],
  )
  if (!moves) {
    drawing.shown = targets(asked)
    drawing.swing = asked.level
    drawing.time = STILL_TIME
  } else if (drawing.shown.length !== asked.count) {
    drawing.shown = Array.from({ length: asked.count }, (_, at) => drawing.shown[at] ?? 0)
  }
  return drawing
}

/**
 * A live level of a voice, drawn as a row of bars or as moving waves.
 *
 * `helix-voice-level` drawn natively, with `react-native-svg`. Where the reader
 * asks for reduced motion it draws one bar from the middle over a faint track,
 * whose length is the level.
 */
export const HelixVoiceLevel = (props: HelixVoiceLevelProps): ReactElement => {
  const { bands = '', hooks = {}, label = '', pattern = 'spectrum', still = false } = props
  const tokens = useTokens()
  const reduced = useReducedMotion()
  const locale = useLocale()
  const read = useMemo(() => numbers(bands), [bands])
  const count = barCount(String(hooks.bars ?? ''))
  const asked: Asked = { bands: read, count, level: unit(Number(props.level ?? 0)) }
  const drawing = useDrawing(asked, !still && !reduced)

  const waves = pattern === 'waves'
  const height = hooks.blockSize ?? Number(tokens[waves ? 'size-control' : 'size-icon'])
  const box: Box = { height, width: hooks.inlineSize ?? height * (waves ? 3 : 4) }
  const main = hooks.color ?? String(tokens['color-primary'])
  const word = props.fallbackLabel ?? lookupWord(locale, 'helix-voice-level', 'fallbackLabel')?.[0]

  const { Path, Svg } = vectorPackage() as unknown as Record<'Path' | 'Svg', ElementType>
  const filled = (d: string, fill: string, fillOpacity = 1) =>
    createElement(Path, { d, fill, fillOpacity })

  let shapes: ReactElement[]
  if (reduced && !still) {
    const thick = waves ? 2 : thicknessOf(box.width, count)
    const loudest =
      asked.level > 0 || read.length === 0
        ? asked.level
        : Math.max(...read.map((band, at) => band * envelope(at, read.length)))
    const long = stillLength(loudest, box.width, thick)
    const top = (height - thick) / 2
    shapes = [
      filled(bar(0, top, box.width, thick), main, TRACK),
      filled(bar((box.width - long) / 2, top, long, thick), main),
    ]
  } else if (waves) {
    const accent = hooks.accentColor ?? String(tokens['color-accent'])
    shapes = WAVE_LINES.map((line) =>
      createElement(Path, {
        d: wave(line, drawing.swing, drawing.time, box),
        fill: 'none',
        stroke: line.ink === 'accent' ? accent : main,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        strokeOpacity: line.ink === 'faint' ? FAINT : 1,
        strokeWidth: line.width,
      }),
    )
  } else {
    const [center, ends] = spectrum(drawing.shown, box)
    shapes = [
      filled(ends, hooks.edgeColor ?? main, hooks.edgeColor === undefined ? EDGE : 1),
      filled(center, main),
    ]
  }
  return createElement(
    View,
    {
      accessibilityLabel: label || (typeof word === 'string' ? word : 'Voice level'),
      accessibilityRole: 'image' as const,
      accessible: true,
      style: { ...box, flexShrink: 0 },
    },
    createElement(Svg, box, ...shapes),
  )
}
