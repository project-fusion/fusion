/** The word being typed after a trigger: where the trigger is, and what follows it up to the caret. */
export interface TypedWord {
  query: string
  start: number
}

/** What a trigger inside a word follows, as in an email address, a path, or a web address. */
const INSIDE = /[\p{L}\p{N}\p{M}_.@/\\:#-]$/u

/** The scripts written without spaces between words, where a trigger after a letter starts a word. */
const UNSPACED =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]$/u

/** The rest of a word the caret is inside. */
const REST = /^[\p{L}\p{N}\p{M}_-]*/u

/**
 * The word at `caret` that `trigger` starts, or nothing where the caret is in
 * no such word. The word runs from the trigger to the caret and holds no space.
 *
 * **A trigger inside a word starts nothing**, so an email address, a web
 * address, and `and/or` list no suggestions. Japanese, Chinese, Thai, Lao,
 * Khmer, and Burmese are written without spaces, so there a trigger straight
 * after a letter counts.
 *
 * **A full-width trigger is the same trigger**: a Japanese keyboard types `＠`
 * and `／` for `@` and `/`.
 */
export const typedWord = (
  text: string,
  caret: number,
  trigger: string,
  at: 'start' | 'word',
): TypedWord | undefined => {
  if (trigger === '') {
    return undefined
  }
  const before = text.slice(0, caret)
  const from = at === 'start' ? 0 : before.search(/\S*$/u)
  for (let start = caret - trigger.length; start >= from; start -= 1) {
    if (before.slice(start, start + trigger.length).normalize('NFKC') !== trigger) {
      continue
    }
    const query = before.slice(start + trigger.length)
    const lead = before.slice(0, start)
    if (/\s/u.test(query)) {
      return undefined
    }
    if (at === 'start' ? lead === '' : !INSIDE.test(lead) || UNSPACED.test(lead)) {
      return { query, start }
    }
  }
  return undefined
}

/**
 * The edit that puts `value` in place of the word from `start` to the caret:
 * the range it replaces, the text written, and how far past that text the
 * caret goes.
 *
 * The letters after the caret that finish the word go with it. A space
 * follows the value, unless a space or a mark is there already.
 */
export const wordEdit = (
  text: string,
  start: number,
  caret: number,
  value: string,
): { end: number; past: number; written: string } => {
  const rest = start < caret ? (REST.exec(text.slice(caret))?.[0].length ?? 0) : 0
  const end = caret + rest
  const after = text.slice(end)
  return {
    end,
    past: after.startsWith(' ') ? 1 : 0,
    written: /^[\s\p{P}]/u.test(after) ? value : `${value} `,
  }
}
