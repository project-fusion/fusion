import {
  type DiffFile,
  type DiffHunk,
  type DiffLine,
  type DiffRow,
  type DiffRun,
  foldContext,
  highestNumber,
  pairLines,
} from './patch.js'

/** How many rows a diff draws at once. One with no more than this is drawn whole. */
export const FIRST_ROWS = 1000

/** How many rows each group after the first ones holds. */
export const GROUP_ROWS = 200

/** One row of a diff: a hunk's header, a fold with the lines under it, a line, or a pair of lines side by side. */
export type Row =
  | { fold: DiffRun; key: string; kind: 'fold' }
  | { hunk: DiffHunk; kind: 'hunk' }
  | { kind: 'line'; line: DiffLine }
  | { kind: 'pair'; pair: DiffRow }

/** A file as it is drawn: its rows in groups, and what is read from the whole of it. */
export interface FileRows {
  groups: Row[][]
  name: string
  /** What the file reads as now, which its copy button takes: every line but the removed ones. */
  now: string
  /** The longest line the old version has, and the new one, which set how far the file scrolls sideways. */
  widest: { new: DiffLine | undefined; old: DiffLine | undefined }
  /** How many digits the highest line number has. */
  width: number
}

/** A hunk's lines in runs, folded where `keep` asks. */
const runsOf = (hunk: DiffHunk, keep: number | undefined): DiffRun[] =>
  keep === undefined || keep < 0
    ? [{ folded: false, lines: hunk.lines, start: 0 }]
    : foldContext(hunk.lines, Math.floor(keep))

/**
 * A file's rows, in order.
 *
 * **A fold is one row with its lines**, so opening one moves no later row to
 * another group.
 */
const rowsOf = (file: DiffFile, at: number, split: boolean, keep: number | undefined): Row[] => {
  const rows: Row[] = []
  for (const [h, hunk] of file.hunks.entries()) {
    rows.push({ hunk, kind: 'hunk' })
    for (const run of runsOf(hunk, keep)) {
      if (run.folded) {
        rows.push({ fold: run, key: `${at}:${h}:${run.start}`, kind: 'fold' })
      } else if (split) {
        for (const pair of pairLines(run.lines)) {
          rows.push({ kind: 'pair', pair })
        }
      } else {
        for (const line of run.lines) {
          rows.push({ kind: 'line', line })
        }
      }
    }
  }
  return rows
}

/** What a file reads as with the patch applied, as far as its hunks show it. */
const textNow = (file: DiffFile): string => {
  const lines: string[] = []
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.kind !== 'removed') {
        lines.push(line.text)
      }
    }
  }
  return lines.join('\n')
}

/** How many columns a line takes, near enough to tell which line is longest. */
const columns = ({ text }: DiffLine): number => text.length + 7 * (text.split('\t').length - 1)

/** The longest line on each side of a file, a line both share counted on each. */
const widestOf = (file: DiffFile): FileRows['widest'] => {
  const most = { new: -1, old: -1 }
  const widest: FileRows['widest'] = { new: undefined, old: undefined }
  for (const { lines } of file.hunks) {
    for (const line of lines) {
      const size = columns(line)
      for (const side of ['new', 'old'] as const) {
        if (size > most[side] && line.kind !== (side === 'new' ? 'removed' : 'added')) {
          most[side] = size
          widest[side] = line
        }
      }
    }
  }
  return widest
}

/**
 * Every file's rows in the groups they are drawn in, and how many of those
 * groups hold the first `FIRST_ROWS` rows.
 *
 * A file's first group takes what is left of the first rows, so a diff short
 * enough to draw at once has one group a file.
 */
export const groupRows = (
  files: DiffFile[],
  split: boolean,
  keep: number | undefined,
): { files: FileRows[]; first: number } => {
  let left = FIRST_ROWS
  let first = 0
  const grouped = files.map((file, at): FileRows => {
    const rows = rowsOf(file, at, split, keep)
    const groups: Row[][] = []
    let from = 0
    do {
      const size = from === 0 ? Math.max(left, GROUP_ROWS) : GROUP_ROWS
      if (left > 0) {
        first += 1
      }
      const group = rows.slice(from, from + size)
      groups.push(group)
      left -= group.length
      from += size
    } while (from < rows.length)
    return {
      groups,
      name: file.name,
      now: textNow(file),
      widest: widestOf(file),
      width: String(highestNumber(file)).length,
    }
  })
  return { files: grouped, first }
}
