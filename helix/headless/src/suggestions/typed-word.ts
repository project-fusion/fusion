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

/** The rest of a word the caret is inside, up to a script where no space says where a word ends. */
const REST =
  /^(?:(?![\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}])[\p{L}\p{N}\p{M}_-])*/u

/** How much of `after` is the end of `value`, already in the text. */
const shared = (value: string, after: string): number => {
  for (let length = Math.min(value.length, after.length); length > 0; length -= 1) {
    if (value.endsWith(after.slice(0, length))) {
      return length
    }
  }
  return 0
}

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
  if (!trigger) {
    return undefined
  }
  const before = text.slice(0, caret)
  /* Back from the caret to the space before the word, because a pattern that
     looks for the end costs the square of a long run without spaces. */
  let from = at === 'start' ? 0 : caret
  while (at === 'word' && from > 0 && !/\s/u.test(before.charAt(from - 1))) {
    from -= 1
  }
  const last = at === 'start' ? Math.min(0, caret - trigger.length) : caret - trigger.length
  for (let start = last; start >= from; start -= 1) {
    if (before.slice(start, start + trigger.length).normalize('NFKC') !== trigger) {
      continue
    }
    const query = before.slice(start + trigger.length)
    const lead = before.slice(Math.max(0, start - 2), start)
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
 * The letters after the caret that finish the word go with it, and so does
 * what already ends `value`, such as `.reyes` after `@dana`. In a script
 * without spaces only that goes, because the next word starts there. A space
 * follows the value, unless a space or a mark is there already.
 */
export const wordEdit = (
  text: string,
  start: number,
  caret: number,
  value: string,
): { end: number; past: number; written: string } => {
  const following = text.slice(caret)
  const rest =
    start < caret ? Math.max(REST.exec(following)?.[0].length ?? 0, shared(value, following)) : 0
  const end = caret + rest
  const after = text.slice(end)
  return {
    end,
    past: after.startsWith(' ') ? 1 : 0,
    written: /^[\s\p{P}]/u.test(after) ? value : `${value} `,
  }
}
