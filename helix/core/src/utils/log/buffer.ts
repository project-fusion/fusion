import { type LogRun, type LogStyle, parseAnsi } from './ansi.js'

/** How much a line matters, which a stylesheet draws and a screen reader may hear. */
export type LogLevel = 'debug' | 'error' | 'info' | 'log' | 'warn'

/**
 * The levels from the quietest to the loudest, which `level` on a log counts
 * up from: `log` is a plain line, a console's `console.log`, below `info`.
 */
export const LOG_LEVELS: readonly LogLevel[] = ['debug', 'log', 'info', 'warn', 'error']

/** Whether a line at `level` shows under a log whose quietest level shown is `floor`. A line with no level is `info`. */
export const loudEnough = (level: LogLevel | undefined, floor: LogLevel | undefined): boolean =>
  floor === undefined || LOG_LEVELS.indexOf(level ?? 'info') >= LOG_LEVELS.indexOf(floor)

/**
 * The words a screen reader hears before a line's text, or nothing where the
 * text already starts with them: `console.error(error)` writes `Error: …`,
 * which `Error:` before it would read twice. The words' closing colon is not
 * needed, and a word that only starts the text's first word, such as `Error`
 * before `Errors`, is still said.
 */
export const levelSaid = (words: string | undefined, text: string): string | undefined => {
  const word = words?.trim().replace(/:$/, '').toLocaleLowerCase()
  if (!word) {
    return undefined
  }
  const start = text.trimStart()
  const repeats =
    start.slice(0, word.length).toLocaleLowerCase() === word &&
    !/^[\p{L}\p{N}]/u.test(start.slice(word.length))
  return repeats ? undefined : words
}

/** Where a step of the run stands. */
export type LogStatus = 'done' | 'failed' | 'pending' | 'running' | 'skipped'

/** One line of output, as `lines` holds it and `parse` returns it. */
export interface LogLine {
  /** When it was written: milliseconds since the epoch, or anything `Date` parses. */
  at?: number | string
  /** The `id` of the group in `groups` the line belongs to. */
  group?: string
  /**
   * How many times it was written in a row, where the log folds repeats with
   * `collapse`. Absent is once.
   */
  count?: number
  /** How much it matters. Absent is `info`. */
  level?: LogLevel
  /** What was written, with any ANSI escape codes still in it. */
  text: string
}

/** Whether two lines are the same line written twice: the same text, level and group. */
const repeats = (line: LogLine, last: LogLine | undefined): boolean =>
  last !== undefined &&
  last.text === line.text &&
  last.level === line.level &&
  last.group === line.group

/** One step of the run, which folds the lines that name its `id`. */
export interface LogGroup {
  /** How long the step took, as it should read, such as `12s`. */
  duration?: string
  /** What the step is called. */
  heading: string
  /** What its lines name in `group`. */
  id: string
  /**
   * Whether it is open. Read the first time the log sees the group, and again
   * whenever it changes, so a page can open the step that failed.
   */
  open?: boolean
  /** Where it stands. */
  status?: LogStatus
}

/**
 * What a parser says about one finished line: the line's fields, and whether
 * it opens or closes a step.
 */
export interface LogParsed extends Partial<LogLine> {
  /**
   * Closes the step that is open. Its status is `failed` where a line in it
   * was at `error`, and `done` otherwise, and its duration runs from its first
   * line's `at` to this one's, unless either is given here.
   */
  close?: boolean | { duration?: string; status?: LogStatus }
  /**
   * Opens a step with this heading, closing the one that is open. The lines
   * after it belong to the step until another opens or this one closes.
   */
  open?: string
}

/**
 * Reads one finished line of written text and says what it is.
 *
 * Return the fields to set, such as a `level` read off a prefix, and `text` to
 * show something else. Return `null` to drop the line. Return `open` or
 * `close` to start or end a step, and the log keeps its steps itself: a line
 * carrying either is a marker and is dropped, unless the result sets `text`,
 * in which case an opening line is the step's first and a closing line stands
 * after it.
 */
export type LogParser = (text: string) => LogParsed | null | undefined

/** `seconds` as a step's duration reads: `12s`, `1m 12s`, or `1h 2m`. */
export const stepDuration = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds))
  if (whole < 60) {
    return `${whole}s`
  }
  if (whole < 3600) {
    const rest = whole % 60
    return rest === 0 ? `${Math.floor(whole / 60)}m` : `${Math.floor(whole / 60)}m ${rest}s`
  }
  const minutes = Math.floor((whole % 3600) / 60)
  return minutes === 0 ? `${Math.floor(whole / 3600)}h` : `${Math.floor(whole / 3600)}h ${minutes}m`
}

/** Milliseconds since the epoch for `at`, or undefined where it names no time. */
export const timeOf = (at: number | string | undefined): number | undefined => {
  if (at === undefined || at === '') {
    return undefined
  }
  const time = typeof at === 'number' || /^\d+$/.test(at) ? Number(at) : Date.parse(at)
  return Number.isFinite(time) ? time : undefined
}

/**
 * The text of a run, kept as lines.
 *
 * **Written text arrives in pieces that do not end at line breaks**, so the
 * line still being written is held apart and shown as it stands, the way a
 * terminal shows a prompt or a progress bar before its line ends. A line is
 * finished by `\n` or `\r\n`.
 *
 * **A carriage return on its own starts the line over.** A progress bar is
 * one line rewritten a hundred times, and drawing each rewrite as a line of
 * its own is the failure every log viewer is judged by. The text after the
 * last `\r` replaces the line. A terminal overwrites only as many characters
 * as were written, so `abc\rxy` reads `xyc` there and `xy` here; a program
 * that redraws a line writes the whole line, which reads the same in both.
 *
 * **Color carries from line to line**, as it does in a terminal, so a block
 * that opens with green and closes many lines later is green throughout. It
 * carries through text a carriage return replaced as well.
 *
 * **Steps a parser opens are kept here**, in `steps`, each a new object
 * whenever it changes, so a log can compare one set with the next and see a
 * step finish.
 */
export class LogBuffer {
  /** The finished lines kept, oldest first. */
  lines: LogLine[] = []

  /** How many finished lines were let go from the start to stay within `limit`. */
  dropped = 0

  /** The most finished lines kept, or 0 to keep them all. */
  limit = 0

  /** Whether a line written again straight after itself folds into it, with a count. */
  collapse = false

  /** Reads each finished line of written text. */
  parse: LogParser | undefined = undefined

  /** The steps `parse` opened, in order, replaced as a whole when one changes. */
  steps: LogGroup[] = []

  /** The step that is open, by its place in `steps`. */
  private openStep: number | undefined = undefined

  /** Whether a line in the open step was at `error`, and when the step began. */
  private stepFailed = false
  private stepStarted: number | undefined = undefined

  /** The line still being written, as it reads now. */
  private partial = ''

  /** Whether the next text written starts the line over. */
  private returned = false

  /** The style the line being written started in. */
  private lineStyle: LogStyle = {}

  /** The runs of each line, read once. */
  private readonly runs = new WeakMap<LogLine, LogRun[]>()

  /** The line `current` last returned, which stands until the text changes. */
  private shown: LogLine | undefined = undefined

  /**
   * Adds text, finishing a line at every line break, and returns how many
   * lines it finished.
   */
  write(chunk: string): number {
    let finished = 0
    for (const token of chunk.split(/(\r\n|\n|\r)/)) {
      if (token === '\n' || token === '\r\n') {
        this.finish()
        finished += 1
      } else if (token === '\r') {
        this.returned = true
      } else if (token !== '') {
        if (this.returned) {
          this.lineStyle = parseAnsi(this.partial, this.lineStyle).style
          this.partial = token
          this.returned = false
        } else {
          this.partial += token
        }
      }
    }
    this.trim()
    return finished
  }

  /** Replaces every line, starting a fresh buffer that keeps its `parse`, `limit` and `collapse`. */
  replace(lines: readonly LogLine[]): void {
    this.lines = []
    for (const line of lines) {
      this.add(line)
    }
    this.dropped = 0
    this.partial = ''
    this.returned = false
    this.lineStyle = {}
    this.shown = undefined
    this.steps = []
    this.openStep = undefined
    this.stepFailed = false
    this.stepStarted = undefined
    this.trim()
  }

  /** Folds the lines held now, for `collapse` set after the lines and before any was drawn. */
  fold(): void {
    const held = this.lines
    this.lines = []
    for (const line of held) {
      this.add(line)
    }
  }

  /**
   * Adds one finished line as data, after the lines held, folding it where
   * `collapse` says, and lets the oldest go past `limit`.
   */
  push(line: LogLine): void {
    this.add(line)
    this.trim()
  }

  /** Lets every line go. */
  clear(): void {
    this.replace([])
  }

  /** The line still being written, or undefined where the last line ended. */
  current(): LogLine | undefined {
    if (this.partial === '') {
      return undefined
    }
    const group =
      this.openStep === undefined ? this.lines.at(-1)?.group : this.steps[this.openStep]?.id
    if (this.shown?.text !== this.partial || this.shown.group !== group) {
      this.shown = group === undefined ? { text: this.partial } : { group, text: this.partial }
    }
    return this.shown
  }

  /**
   * The runs a line is drawn in. A written line was read with the color the
   * line before it left; a line handed over in `lines` starts plain.
   */
  runsOf(line: LogLine): LogRun[] {
    if (line === this.shown) {
      return parseAnsi(line.text, this.lineStyle).runs
    }
    const known = this.runs.get(line)
    if (known) {
      return known
    }
    const { runs } = parseAnsi(line.text)
    this.runs.set(line, runs)
    return runs
  }

  /** Finishes the line being written. */
  private finish(): void {
    const raw = this.partial
    const flow = parseAnsi(raw, this.lineStyle)
    this.partial = ''
    this.returned = false
    const read = this.parse?.(raw)
    if (read !== null) {
      const { close, open, ...fields } = read ?? {}
      const marker = close !== undefined || open !== undefined
      const at = timeOf(fields.at)
      if (close) {
        this.closeStep(close, at)
      }
      if (open !== undefined) {
        this.openStepNamed(open, at)
      }
      if (!marker || Object.hasOwn(fields, 'text')) {
        const step = this.openStep === undefined ? undefined : this.steps[this.openStep]
        const line: LogLine = {
          ...(step && fields.group === undefined ? { group: step.id } : {}),
          ...fields,
          text: fields.text ?? raw,
        }
        if (step && line.group === step.id) {
          this.stepFailed ||= line.level === 'error'
          this.stepStarted ??= at
          this.stepEnded = at ?? this.stepEnded
        }
        this.runs.set(
          line,
          line.text === raw ? flow.runs : parseAnsi(line.text, this.lineStyle).runs,
        )
        this.add(line)
      }
    }
    this.lineStyle = flow.style
  }

  /** When the open step's latest line was written. */
  private stepEnded: number | undefined = undefined

  /** Opens a step named `heading`, closing the one that is open. */
  private openStepNamed(heading: string, at: number | undefined): void {
    if (this.openStep !== undefined) {
      this.closeStep(true, at)
    }
    this.steps = [
      ...this.steps,
      { heading, id: `step-${this.steps.length + 1}`, open: true, status: 'running' },
    ]
    this.openStep = this.steps.length - 1
    this.stepFailed = false
    this.stepStarted = at
    this.stepEnded = at
  }

  /**
   * Closes the open step: failed where one of its lines was at `error`, done
   * otherwise, timed from its first line to `at`, and folded unless it failed,
   * as a CI page folds a step that passed.
   */
  private closeStep(close: NonNullable<LogParsed['close']>, at: number | undefined): void {
    const index = this.openStep
    const step = index === undefined ? undefined : this.steps[index]
    if (index === undefined || !step) {
      return
    }
    const given = typeof close === 'object' ? close : {}
    const status = given.status ?? (this.stepFailed ? 'failed' : 'done')
    const end = at ?? this.stepEnded
    const duration =
      given.duration ??
      (this.stepStarted !== undefined && end !== undefined
        ? stepDuration((end - this.stepStarted) / 1000)
        : undefined)
    const closed: LogGroup = {
      ...step,
      ...(duration === undefined ? {} : { duration }),
      open: status === 'failed',
      status,
    }
    this.steps = this.steps.map((each, place) => (place === index ? closed : each))
    this.openStep = undefined
  }

  /**
   * Keeps a finished line, or folds it into the line before it where it
   * repeats that line and `collapse` is set. The fold is a new object, so a
   * log comparing lines sees it change, drawn in the runs of the first.
   */
  private add(line: LogLine): void {
    const last = this.lines.at(-1)
    if (!this.collapse || !last || !repeats(line, last)) {
      this.lines.push(line)
      return
    }
    const folded: LogLine = { ...last, count: (last.count ?? 1) + (line.count ?? 1) }
    const runs = this.runs.get(last)
    if (runs) {
      this.runs.set(folded, runs)
    }
    this.lines[this.lines.length - 1] = folded
  }

  /** Lets the oldest lines go past `limit`, all at once. */
  private trim(): void {
    const over = this.limit > 0 ? this.lines.length - this.limit : 0
    if (over > 0) {
      this.lines.splice(0, over)
      this.dropped += over
    }
  }
}

/**
 * The runs of lines a list of numbers and ranges names, such as `2, 4-6`, as
 * `[first, last]` pairs counted from 1, in order and merged where they touch.
 * Anything that is not a whole number or a range of them is passed over, and
 * a range written backward is read forward.
 */
export const lineRuns = (list: string): Array<[number, number]> => {
  const runs: Array<[number, number]> = []
  for (const piece of list.split(/[\s,]+/)) {
    const range = /^(\d+)(?:-(\d+))?$/.exec(piece)
    if (!range) {
      continue
    }
    const a = Number(range[1])
    const b = Number(range[2] ?? range[1])
    if (a < 1 || b < 1) {
      continue
    }
    runs.push([Math.min(a, b), Math.max(a, b)])
  }
  runs.sort((x, y) => x[0] - y[0])
  const merged: Array<[number, number]> = []
  for (const run of runs) {
    const last = merged.at(-1)
    if (last && run[0] <= last[1] + 1) {
      last[1] = Math.max(last[1], run[1])
    } else {
      merged.push([run[0], run[1]])
    }
  }
  return merged
}

/** `seconds` as `m:ss`, or `h:mm:ss` from an hour, which is how far into a run reads. */
export const elapsedClock = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}
