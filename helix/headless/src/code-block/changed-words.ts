/*
 * Which words one text has and another does not, in a module that registers
 * nothing: Code Block marks the words of a changed line with it, and Text Diff
 * draws a whole change from it.
 */

/** A piece of two texts compared: words both hold, or words only one does. */
export interface WordChange {
  kind: 'added' | 'removed' | 'same'
  text: string
}

/** A run of a changed line's text, and whether the line it is paired with lacks it. */
export interface DiffPiece {
  changed: boolean
  text: string
}

/** Words, runs of space, and single marks: what a changed line is compared in. */
const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu

/**
 * Past this many tokens on either line, the comparison costs more than the
 * marks are worth, and the line is drawn whole, as GitHub draws a long one.
 */
const MOST_TOKENS = 200

/**
 * Two texts as one run of tokens in reading order, by the longest run of
 * tokens they share, or `undefined` where either holds nothing or more than
 * `most`. What went comes before what came in its place.
 */
export const compareWords = (
  before: string,
  after: string,
  token: RegExp = TOKEN,
  most: number = MOST_TOKENS,
): WordChange[] | undefined => {
  const a = before.match(token) ?? []
  const b = after.match(token) ?? []
  if (a.length === 0 || b.length === 0 || a.length > most || b.length > most) {
    return undefined
  }
  /* The longest common subsequence, filled from the ends so each row reads
     forward. */
  const width = b.length + 1
  const table = new Uint16Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] as number) + 1
          : Math.max(table[(i + 1) * width + j] as number, table[i * width + j + 1] as number)
    }
  }
  const out: WordChange[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] as string })
      i += 1
      j += 1
    } else if (
      j >= b.length ||
      (i < a.length &&
        (table[(i + 1) * width + j] as number) >= (table[i * width + j + 1] as number))
    ) {
      out.push({ kind: 'removed', text: a[i] as string })
      i += 1
    } else {
      out.push({ kind: 'added', text: b[j] as string })
      j += 1
    }
  }
  return out
}

/** Joins neighboring runs that are both changed or both shared. */
const joined = (pieces: DiffPiece[]): DiffPiece[] => {
  const out: DiffPiece[] = []
  for (const piece of pieces) {
    const last = out.at(-1)
    if (last && last.changed === piece.changed) {
      last.text += piece.text
    } else {
      out.push({ ...piece })
    }
  }
  return out
}

/**
 * The runs of two paired lines that the other line does not have, by the
 * longest run of words they share in order.
 *
 * **Space between two changes is part of the change**, so "a b" replaced by
 * "c d" is one run, with no gap for the eye to bridge. Two lines
 * that share no word share nothing worth marking: the whole line is the
 * change, which its own wash already says, and `undefined` draws it whole.
 */
export const changedWords = (
  before: string,
  after: string,
): [DiffPiece[], DiffPiece[]] | undefined => {
  const compared = compareWords(before, after)
  if (!compared?.some((piece) => piece.kind === 'same' && piece.text.trim() !== '')) {
    return undefined
  }
  const side = (gone: WordChange['kind']): DiffPiece[] => {
    const pieces = compared
      .filter((piece) => piece.kind !== gone)
      .map((piece) => ({ changed: piece.kind !== 'same', text: piece.text }))
    return joined(
      pieces.map((piece, at) =>
        !piece.changed &&
        piece.text.trim() === '' &&
        pieces[at - 1]?.changed &&
        pieces[at + 1]?.changed
          ? { ...piece, changed: true }
          : piece,
      ),
    )
  }
  return [side('added'), side('removed')]
}
