import { addLine, blocksOf, type MarkdownBlock, readerAt } from './blocks.js'

/**
 * The part of a reply that can be drawn now, and the part held back until the
 * next characters decide what it is.
 *
 * Only the end of the text is held, and only for as long as it is ambiguous:
 *
 * - a last line that is only a marker so far (`#`, `-`, `1.`, three backticks,
 *   `>` or `> [!NO`), until it is clear what block it starts. A fence's opening line
 *   is held whole, since its language arrives with it, and a rule until its line
 *   ends, since `--- and more` is text that goes on with the paragraph above;
 * - a line starting with a pipe after a line that did not, with whatever has
 *   arrived of the next line, until that next line shows whether the first was
 *   a table's header;
 * - a line of only dashes, colons and pipes after a line with a pipe in it,
 *   which may be the row under a table's header.
 *
 * Holding costs a few characters of latency and nothing else, so it is safe
 * anywhere, a code block included: what is held is drawn, unchanged, a moment
 * later.
 */
export const visibleText = (text: string): string => {
  const breakAt = text.lastIndexOf('\n')
  const partial = text.slice(breakAt + 1)
  const complete = breakAt < 0 ? '' : text.slice(0, breakAt)
  const bare = partial.replace(/^[ \t>]*/, '')
  /* A marker so far, or the opening line of a fence. */
  if (
    /^(?:#{1,6}|[-*_+](?:[ \t]*[-*_])*|\d{1,9}[.)]?|`+|~+)$/.test(bare) ||
    /^(?:`{3,}|~{3,})/.test(bare) ||
    /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(bare) ||
    (/^[ \t]*>/.test(partial) && /^(?:\[(?:!(?:[A-Za-z]{0,9}\]?)?)?)?$/.test(bare))
  ) {
    return breakAt < 0 ? '' : `${complete}\n`
  }
  /* The two lines before it, and where the last starts. Splitting the whole text
     for them cost every read its length. */
  const lastAt = complete.lastIndexOf('\n') + 1
  const last = breakAt < 0 ? undefined : complete.slice(lastAt)
  const above =
    lastAt === 0
      ? undefined
      : complete.slice(complete.lastIndexOf('\n', lastAt - 2) + 1, lastAt - 1)
  const piped = (line: string | undefined): boolean => line !== undefined && /^[ \t>]*\|/.test(line)
  /* The first pipe line, which may be a table's header. */
  if (piped(partial) && !piped(last)) {
    return breakAt < 0 ? '' : `${complete}\n`
  }
  /* That line complete, and the next arriving as what may be a delimiter row. */
  if (piped(last) && !piped(above) && /^[|:\- \t]*$/.test(bare)) {
    return complete.slice(0, lastAt)
  }
  /* The same under a header with no outer pipes, which is drawn as text until then. */
  if (last?.includes('|') && /^[:-][|:\- \t]*$/.test(bare)) {
    return `${complete}\n`
  }
  return text
}

/** What one read of a stream gives: its blocks, and how many of them are final. */
export interface MarkdownRead {
  blocks: MarkdownBlock[]
  /**
   * How many leading blocks have ended. More text rarely changes one: a line
   * read as a rule so far, `***`, can go on as `***bold***` with the paragraph
   * above it.
   */
  closed: number
}

/** The breaks CommonMark reads: a line feed, a carriage return, or both. */
const BREAK = /\r\n?|\n/

/**
 * Where the last whole line of `text` ends. A carriage return at the very end
 * is not a break yet, since the line feed that belongs to it may follow.
 */
const wholeLines = (text: string): number => {
  const returned = text.length > 1 ? text.lastIndexOf('\r', text.length - 2) : -1
  return Math.max(text.lastIndexOf('\n'), returned) + 1
}

/**
 * Reads a growing text into blocks, each whole line once.
 *
 * **The line still arriving is read apart, each time, over the whole lines
 * before it**, so every read gives what the text says, however it arrived, and
 * parses only what is new in it. Reading the open block again for each addition took
 * 11.6 seconds for a list of 1,000 items arriving 40 characters at a time, in
 * Bun, and 0.1 this way (measured December 22, 2026). A text that does not go on
 * from the lines read starts over.
 */
export class MarkdownStream {
  /** The text of the whole lines read. */
  private text = ''
  private reader = readerAt(0)

  /**
   * Reads the text so far. With `final`, the whole text is read, the held end
   * included, as the finished reply.
   */
  read(text: string, final: boolean): MarkdownRead {
    const drawn = final ? text : visibleText(text)
    /* Also where a carriage return already read as a break turns out to be half
       of one, in a text replaced by another. */
    if (
      !drawn.startsWith(this.text) ||
      (this.text.endsWith('\r') && drawn[this.text.length] === '\n')
    ) {
      this.reset()
    }
    const from = this.text.length
    const to = from + wholeLines(drawn.slice(from))
    if (to > from) {
      /* **Copied out of the text they came in.** V8 keeps a piece of a string as a
         view into the whole, so each line held every character that had arrived
         by then: 48 MB for a list of 1,500 lines (December 22, 2026). Joined to
         another string and cut from that, it is a view into these lines alone. */
      const lines = ` ${drawn.slice(from, to)}`.slice(1).split(BREAK)
      /* What follows the last break, which is nothing. */
      lines.pop()
      for (const line of lines) {
        this.reader = addLine(this.reader, line)
      }
      this.text = drawn.slice(0, to)
    }
    const partial = drawn.slice(to)
    const reader = partial === '' ? this.reader : addLine(this.reader, partial.replace(/\r$/, ''))
    const blocks = blocksOf(reader.now)
    return { blocks, closed: final ? blocks.length : Math.max(0, blocks.length - 1) }
  }

  /** Forgets everything read, as a new reply does. */
  reset(): void {
    this.text = ''
    this.reader = readerAt(0)
  }
}
