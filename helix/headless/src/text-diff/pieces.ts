import { compareWords, type WordChange } from '../code-block/changed-words.js'

/*
 * A change to a sentence as a person reads it, in a module that registers
 * nothing.
 */

/**
 * What prose is compared in: a word with the marks inside it, so `don't`,
 * `9:30` and `1,200.50` are one each, a run of space, or a single mark.
 *
 * **Chinese and Japanese are compared by the character**, since no space says
 * where one of their words ends, and a whole sentence would otherwise be one
 * word. A page's locale has a say in `Intl.Segmenter`, whose answers differ
 * between a server and a browser, and the two have to draw the same words.
 */
const PROSE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}_])+(?:['’.,:-](?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}_])+)*|\s+|[^\p{L}\p{M}\p{N}_\s]/gu

/** About six hundred words. A longer text is drawn as replaced whole. */
const MOST_TOKENS = 1200

/** A shared word this short between two changes is taken into them. */
const SHORT = 4

/** The least of the longer text the two have to share for the change to read as an edit. */
const SHARED = 0.2

/** How many characters of a text are more than space. */
const inked = (text: string): number => text.replace(/\s+/gu, '').length

/**
 * `from` turned into `to` as one run of pieces in reading order, or
 * `undefined` where so little stays that the text is better read as replaced.
 *
 * **A short word left standing between two changes joins them**, such as the
 * "and" of two phrases that were both rewritten: alone it cuts one change into
 * two, and a reader has to put it back together.
 */
export const textPieces = (from: string, to: string): WordChange[] | undefined => {
  if (from === to) {
    return from === '' ? [] : [{ kind: 'same', text: from }]
  }
  if (from === '') {
    return [{ kind: 'added', text: to }]
  }
  if (to === '') {
    return [{ kind: 'removed', text: from }]
  }
  const compared = compareWords(from, to, PROSE, MOST_TOKENS)
  if (!compared) {
    return undefined
  }
  /* What stays, and between each two of those what went and what came. */
  const runs: { added: string; removed: string; same: string }[] = [
    { added: '', removed: '', same: '' },
  ]
  for (const { kind, text } of compared) {
    let run = runs.at(-1) as (typeof runs)[number]
    if (kind !== 'same' && run.same !== '') {
      run = { added: '', removed: '', same: '' }
      runs.push(run)
    }
    run[kind] += text
  }
  /* Each run is a change and the words that stay after it, so a short one
     folds into the change after it, where there is one. */
  const out: WordChange[] = []
  let kept = 0
  let removed = ''
  let added = ''
  for (const [at, run] of runs.entries()) {
    removed += run.removed
    added += run.added
    const word = run.same.trim()
    const between = (removed !== '' || added !== '') && at < runs.length - 1
    if (between && word.length <= SHORT && !/\s/u.test(word)) {
      removed += run.same
      added += run.same
      continue
    }
    if (removed !== '') {
      out.push({ kind: 'removed', text: removed })
    }
    if (added !== '') {
      out.push({ kind: 'added', text: added })
    }
    if (run.same !== '') {
      out.push({ kind: 'same', text: run.same })
      kept += inked(run.same)
    }
    removed = ''
    added = ''
  }
  return kept < SHARED * Math.max(inked(from), inked(to)) ? undefined : out
}
