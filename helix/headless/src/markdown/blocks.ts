/**
 * Markdown's blocks, read line by line from text that may still be arriving.
 *
 * **Written for a stream, so it decides nothing it may have to take back.** A
 * block that a later line closed is final, and a reader of the result can keep
 * what it drew for it. Two CommonMark constructs change a block after the
 * fact, and neither is read: a setext heading (`Title` over `===`), which turns
 * a paragraph into a heading when its second line arrives, and an indented code
 * block, which a list's continuation lines are easily mistaken for. `---` under
 * a paragraph is a rule, and four spaces of indent are text. Reference links
 * are not read either, since a definition at the end would relink a paragraph
 * drawn long before it.
 *
 * Raw HTML is text. A model's reply is not trusted markup.
 *
 * **Each line is read once at each level it is nested in.** Whether a line
 * without a `>` continues the quote above it depends on whether that quote ends
 * in a paragraph, at any depth. So a reader keeps what is open at every level
 * and is given one line at a time. Reading the quote again for each such line
 * took 4.9 seconds for 80 of them under `>>>>` (measured December 22, 2026).
 */

/** How a table column aligns its cells. */
export type MarkdownAlign = 'center' | 'end' | 'start' | undefined

/** The five kinds of GitHub alert. */
export type MarkdownAlertKind = 'caution' | 'important' | 'note' | 'tip' | 'warning'

/** One item of a list, and whether it is a task and done. */
export interface MarkdownItem {
  /** Present for a task item: `true` where it is checked. */
  checked?: boolean
  children: MarkdownBlock[]
}

/** A block of a Markdown document. */
export type MarkdownBlock =
  | { kind: 'code'; info: string; open: boolean; text: string }
  | { kind: 'heading'; level: number; text: string }
  | { items: MarkdownItem[]; kind: 'list'; ordered: boolean; start: number }
  | { kind: 'paragraph'; text: string }
  | { alert?: MarkdownAlertKind; children: MarkdownBlock[]; kind: 'quote' }
  | { kind: 'rule' }
  | { align: MarkdownAlign[]; head: string[]; kind: 'table'; rows: string[][] }

/** The blocks of some lines, and the line each top-level block starts on. */
export interface MarkdownBlocks {
  blocks: MarkdownBlock[]
  starts: number[]
}

const BLANK = /^[ \t]*$/
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t](.*))?$/
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const QUOTE = /^ {0,3}> ?/
const MARKER = /^( {0,3})([-+*]|(\d{1,9})([.)]))(?=[ \t]|$)([ \t]*)(.*)$/
const DELIMITER = /^:?-+:?$/
/** What a delimiter row is made of. Most lines fail at their first character. */
const DELIMITER_ROW = /^[\s|:-]+$/
const ALERT = /^\[!(caution|important|note|tip|warning)\][ \t]*$/i
const TASK = /^\[([ xX])\](?:[ \t]+|$)/

/**
 * How many quotes and lists nest. Past it a marker is text, so a line of a
 * thousand `>` cannot run the reader, or whatever draws the result, out of
 * stack, and a line under many of them is not read a thousand times.
 */
const DEEPEST = 30

/**
 * How many empty cells a table's short rows are filled out with, for the table
 * and for each cell that was written. Past it a short row stays short, so a wide
 * header over many one-cell rows cannot turn 12 KB of text into 4 million cells.
 */
const EMPTY_CELLS = 1000
const EMPTY_CELLS_EACH = 10

const blank = (line: string): boolean => BLANK.test(line)

/* A loop, where `/[ \t]+$/` tries again from every space of a long gap. */
const trimBlanks = (text: string): string => {
  let end = text.length
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) {
    end -= 1
  }
  return text.slice(0, end)
}

/** A heading's text, without the run of `#` that may close it. */
const headingText = (rest: string): string => {
  const text = trimBlanks(rest)
  let end = text.length
  while (text[end - 1] === '#') {
    end -= 1
  }
  const closed = end < text.length && end > 0 && blank(text[end - 1] ?? '')
  return (closed && !blank(text.slice(0, end)) ? text.slice(0, end) : text).trim()
}

/** The columns of a line's leading whitespace, a tab reaching the next stop of four. */
export const indentOf = (line: string): number => {
  let columns = 0
  for (const character of line) {
    if (character === ' ') {
      columns += 1
    } else if (character === '\t') {
      columns += 4 - (columns % 4)
    } else {
      break
    }
  }
  return columns
}

/** The line with up to `columns` of its leading whitespace taken off. */
const stripIndent = (line: string, columns: number): string => {
  let taken = 0
  let at = 0
  while (at < line.length && taken < columns) {
    const character = line[at]
    if (character === ' ') {
      taken += 1
    } else if (character === '\t') {
      const width = 4 - (taken % 4)
      if (taken + width > columns) {
        /* A tab wider than what is left keeps the rest of its width as spaces. */
        return ' '.repeat(taken + width - columns) + line.slice(at + 1)
      }
      taken += width
    } else {
      break
    }
    at += 1
  }
  return line.slice(at)
}

/** A list item's marker, and where the item's content starts. */
interface Marker {
  /** The bullet character, or the ordered delimiter. */
  bullet: string
  /** The column the item's content is indented to. */
  content: number
  number: number | undefined
  rest: string
}

const markerOf = (line: string): Marker | undefined => {
  const match = MARKER.exec(line)
  if (!match) {
    return undefined
  }
  const [, lead = '', marker = '', digits, delimiter, gap = '', rest = ''] = match
  const width = lead.length + marker.length
  const spaces = indentOf(`${' '.repeat(width)}${gap}`) - width
  /* An empty item, or one whose text starts five or more spaces out, takes
     one space after the marker as its indent, as CommonMark has it. */
  const content = rest === '' || spaces > 4 ? width + 1 : width + spaces
  return {
    bullet: delimiter ?? marker,
    content,
    number: digits === undefined ? undefined : Number(digits),
    rest: spaces > 4 ? `${' '.repeat(spaces - 1)}${rest}` : rest,
  }
}

/** A table row's cells: split at pipes a backslash does not escape, the outer pipes dropped. */
export const cellsOf = (line: string): string[] => {
  let row = line.trim()
  if (row.startsWith('|')) {
    row = row.slice(1)
  }
  if (row.endsWith('|') && !row.endsWith('\\|')) {
    row = row.slice(0, -1)
  }
  const cells: string[] = []
  let cell = ''
  for (let at = 0; at < row.length; at += 1) {
    const character = row[at]
    if (character === '\\' && row[at + 1] === '|') {
      cell += '|'
      at += 1
    } else if (character === '|') {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += character
    }
  }
  cells.push(cell.trim())
  return cells
}

const mayDelimit = (line: string | undefined): line is string =>
  line !== undefined && DELIMITER_ROW.test(line) && line.includes('-') && indentOf(line) < 4

/** The alignments a delimiter row gives, or nothing where the line is not one for `count` columns. */
const delimiterOf = (line: string | undefined, count: number): MarkdownAlign[] | undefined => {
  if (!mayDelimit(line)) {
    return undefined
  }
  const cells = cellsOf(line)
  if (cells.length !== count || !cells.every((cell) => DELIMITER.test(cell))) {
    return undefined
  }
  return cells.map((cell) => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    return left && right ? 'center' : right ? 'end' : left ? 'start' : undefined
  })
}

/**
 * Whether a line and the one after it start a table. The line after is looked at
 * first, since it rules out every row of a table but its header without
 * splitting any into cells.
 */
const startsTable = (line: string, next: string | undefined): boolean =>
  mayDelimit(next) &&
  line.includes('|') &&
  indentOf(line) < 4 &&
  delimiterOf(next, cellsOf(line).length) !== undefined

/**
 * Whether a line starts a block, and so ends a paragraph above it. A list
 * item interrupts a paragraph only when it has text, and an ordered one only
 * when it counts from 1.
 */
const interrupts = (line: string): boolean => {
  if (indentOf(line) > 3) {
    return false
  }
  if (FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line)) {
    return true
  }
  const marker = markerOf(line)
  return marker !== undefined && marker.rest.trim() !== '' && (marker.number ?? 1) === 1
}

/** Values in the order they came, the last one first to hand, so an older chain still holds. */
interface Chain<Value> {
  before: Chain<Value> | undefined
  value: Value
}

const listOf = <Value>(chain: Chain<Value> | undefined): Value[] => {
  const values: Value[] = []
  for (let link = chain; link; link = link.before) {
    values.push(link.value)
  }
  return values.reverse()
}

/** A list being read: the items that have ended, and the one still open. */
interface OpenList {
  /** The blank lines after the item, which are its own only if it goes on. */
  blanks: number
  checked: boolean | undefined
  inner: Reader
  items: Chain<MarkdownItem> | undefined
  kind: 'list'
  /**
   * The last line of the paragraph a task's `[ ]` starts, box included, while
   * the task is still in it. A lazy line continues that paragraph whatever the
   * text after the box would be on its own.
   */
  lead: string | undefined
  marker: Marker
  start: number | undefined
}

/** A block that the next line may still add to. */
type Open =
  | {
      body: Chain<string> | undefined
      closing: RegExp
      indent: number
      info: string
      kind: 'code'
    }
  | OpenList
  | { kind: 'paragraph'; lines: Chain<string> }
  | { inner: Reader; kind: 'quote' }
  | {
      align: MarkdownAlign[] | undefined
      /** How many more empty cells short rows may be filled out with. */
      empty: number
      head: string[]
      kind: 'table'
      rows: Chain<string[]> | undefined
    }

/** What some lines come to. Never changed, so the one before a line can be gone back to. */
interface Read {
  /** Whether it is one paragraph and that is only an alert's `[!NOTE]`, which draws no text. */
  alert: boolean
  closed: Chain<{ block: MarkdownBlock; start: number }> | undefined
  open: Open | undefined
  /** Whether the deepest last block is a paragraph, which a lazy line continues. */
  paragraph: boolean
  /** The line the open block starts on. */
  start: number
}

/** The lines of one level, read so far. */
interface Reader {
  /** What the lines before the last one come to. */
  before: Read
  /** How many quotes and lists these lines are inside. */
  depth: number
  last: string | undefined
  now: Read
  size: number
}

const NOTHING: Read = {
  alert: false,
  closed: undefined,
  open: undefined,
  paragraph: false,
  start: 0,
}

const readerAt = (depth: number): Reader => ({
  before: NOTHING,
  depth,
  last: undefined,
  now: NOTHING,
  size: 0,
})

/** A quote's block. One that starts with `[!NOTE]` is an alert, and the rest is its text. */
const quoteOf = (children: MarkdownBlock[]): MarkdownBlock => {
  const first = children[0]
  if (first?.kind !== 'paragraph') {
    return { children, kind: 'quote' }
  }
  const [firstLine = '', ...others] = first.text.split('\n')
  const alert = ALERT.exec(firstLine.trim())
  if (!alert) {
    return { children, kind: 'quote' }
  }
  const text = others.join('\n')
  return {
    alert: (alert[1] ?? 'note').toLowerCase() as MarkdownAlertKind,
    children:
      text.trim() === '' ? children.slice(1) : [{ kind: 'paragraph', text }, ...children.slice(1)],
    kind: 'quote',
  }
}

const itemOf = (list: OpenList): MarkdownItem => {
  const item: MarkdownItem = { children: blocksOf(list.inner.now).blocks }
  if (list.checked !== undefined) {
    item.checked = list.checked
  }
  return item
}

/** An open block as it is if no more lines come. */
const blockOf = (open: Open): MarkdownBlock => {
  switch (open.kind) {
    case 'code':
      return { info: open.info, kind: 'code', open: true, text: listOf(open.body).join('\n') }
    case 'list':
      return {
        items: [...listOf(open.items), itemOf(open)],
        kind: 'list',
        ordered: open.start !== undefined,
        start: open.start ?? 1,
      }
    case 'paragraph':
      return { kind: 'paragraph', text: trimBlanks(listOf(open.lines).join('\n')) }
    case 'quote':
      return quoteOf(blocksOf(open.inner.now).blocks)
    case 'table':
      return { align: open.align ?? [], head: open.head, kind: 'table', rows: listOf(open.rows) }
  }
}

const blocksOf = (read: Read): MarkdownBlocks => {
  const { closed } = read.open ? close(read, blockOf(read.open)) : read
  const placed = listOf(closed)
  return { blocks: placed.map(({ block }) => block), starts: placed.map(({ start }) => start) }
}

/** The open block ended as `block`. */
const close = (read: Read, block: MarkdownBlock): Read => ({
  ...read,
  closed: { before: read.closed, value: { block, start: read.start } },
  open: undefined,
})

/** The same read with its last block now `open`. */
const withOpen = (read: Read, open: Open): Read => {
  let { alert } = read
  let paragraph = false
  if (open.kind === 'paragraph') {
    const text = open.lines.value.trim()
    alert = open.lines.before ? alert && text === '' : !read.closed && ALERT.test(text)
    paragraph = true
  } else {
    alert = false
    if (open.kind === 'quote') {
      paragraph = open.inner.now.paragraph && !open.inner.now.alert
    } else if (open.kind === 'list') {
      paragraph = open.inner.now.paragraph
    }
  }
  return { ...read, alert, open, paragraph }
}

/** Whether a line that starts no block of its own continues the paragraph some lines end in. */
const endsInText = (inner: Reader): boolean => inner.now.paragraph && !blank(inner.last ?? '')

/** A list whose open item starts with `marker`. */
const startItem = (
  marker: Marker,
  depth: number,
  list?: { items: Chain<MarkdownItem>; start: number | undefined },
): OpenList => {
  const task = TASK.exec(marker.rest)
  return {
    blanks: 0,
    checked: task ? task[1] !== ' ' : undefined,
    inner: addLine(readerAt(depth + 1), task ? marker.rest.slice(task[0].length) : marker.rest),
    items: list?.items,
    kind: 'list',
    lead: task ? marker.rest : undefined,
    marker,
    start: list ? list.start : marker.number,
  }
}

/** The list with one more line in its open item. */
const addToItem = (list: OpenList, line: string): OpenList => ({
  ...list,
  blanks: 0,
  inner: addLine(list.inner, line),
  lead:
    list.lead === undefined || blank(line) || interrupts(line) || startsTable(list.lead, line)
      ? undefined
      : line,
})

/** Starts the block that `text` starts, everything before it closed. */
const begin = (read: Read, text: string, at: number, depth: number, table: boolean): Read => {
  const from: Read = { ...read, start: at }
  const paragraph = (): Read =>
    withOpen(from, {
      kind: 'paragraph',
      lines: { before: undefined, value: text.replace(/^[ \t]+/, '') },
    })
  if (indentOf(text) > 3) {
    return paragraph()
  }
  const fence = FENCE.exec(text)
  if (fence) {
    const [, lead = '', run = '```', info = ''] = fence
    if (run[0] === '~' || !info.includes('`')) {
      return withOpen(from, {
        body: undefined,
        closing: new RegExp(`^ {0,3}${run[0]}{${run.length},}[ \\t]*$`),
        indent: lead.length,
        info: info.trim(),
        kind: 'code',
      })
    }
  }
  const heading = HEADING.exec(text)
  if (heading) {
    const [, run = '#', rest = ''] = heading
    return close(
      { ...from, alert: false, paragraph: false },
      { kind: 'heading', level: run.length, text: headingText(rest) },
    )
  }
  if (RULE.test(text)) {
    return close({ ...from, alert: false, paragraph: false }, { kind: 'rule' })
  }
  if (depth < DEEPEST) {
    const quote = QUOTE.exec(text)
    if (quote) {
      const inner = addLine(readerAt(depth + 1), text.slice(quote[0].length))
      return withOpen(from, { inner, kind: 'quote' })
    }
    const marker = markerOf(text)
    if (marker) {
      return withOpen(from, startItem(marker, depth))
    }
  }
  if (table) {
    const head = cellsOf(text)
    return withOpen(from, {
      align: undefined,
      empty: EMPTY_CELLS + EMPTY_CELLS_EACH * head.length,
      head,
      kind: 'table',
      rows: undefined,
    })
  }
  return paragraph()
}

/**
 * What some lines come to with one more. `untabled` is given where the line
 * after `text` makes it a table's header: it is what `text` came to before that
 * was known, and still does where the block it is in takes it either way.
 */
const advance = (read: Read, text: string, at: number, depth: number, untabled?: Read): Read => {
  const { open } = read
  const table = untabled !== undefined
  switch (open?.kind) {
    case 'code':
      if (open.closing.test(text)) {
        return close(read, { ...blockOf(open), open: false } as MarkdownBlock)
      }
      return withOpen(read, {
        ...open,
        body: { before: open.body, value: stripIndent(text, open.indent) },
      })
    case 'list': {
      if (blank(text)) {
        return withOpen(read, { ...open, blanks: open.blanks + 1 })
      }
      if (indentOf(text) >= open.marker.content) {
        if (untabled) {
          return untabled
        }
        let list = open
        for (let blanks = open.blanks; blanks > 0; blanks -= 1) {
          list = addToItem(list, '')
        }
        return withOpen(read, addToItem(list, stripIndent(text, open.marker.content)))
      }
      const marker = markerOf(text)
      if (marker?.bullet === open.marker.bullet) {
        return (
          untabled ??
          withOpen(
            read,
            startItem(marker, depth, {
              items: { before: open.items, value: itemOf(open) },
              start: open.start,
            }),
          )
        )
      }
      if (
        !marker &&
        !table &&
        open.blanks === 0 &&
        (open.lead !== undefined || endsInText(open.inner)) &&
        !interrupts(text)
      ) {
        return withOpen(read, addToItem(open, text))
      }
      break
    }
    case 'paragraph':
      if (!blank(text) && !table && !interrupts(text)) {
        const value = text.replace(/^[ \t]+/, '')
        return withOpen(read, { ...open, lines: { before: open.lines, value } })
      }
      break
    case 'quote': {
      const marker = QUOTE.exec(text)
      if (marker) {
        return (
          untabled ??
          withOpen(read, { ...open, inner: addLine(open.inner, text.slice(marker[0].length)) })
        )
      }
      if (!blank(text) && !table && endsInText(open.inner) && !interrupts(text)) {
        return withOpen(read, { ...open, inner: addLine(open.inner, text) })
      }
      break
    }
    case 'table':
      if (open.align === undefined) {
        return withOpen(read, { ...open, align: delimiterOf(text, open.head.length) ?? [] })
      }
      if (!blank(text) && !interrupts(text)) {
        const value = cellsOf(text).slice(0, open.head.length)
        let empty = open.empty + EMPTY_CELLS_EACH * value.length
        const missing = open.head.length - value.length
        if (missing <= empty) {
          empty -= missing
          /* One at a time: spread as arguments, 125,000 cells overflowed the
             stack in V8. */
          for (let at = 0; at < missing; at += 1) {
            value.push('')
          }
        }
        return withOpen(read, { ...open, empty, rows: { before: open.rows, value } })
      }
      break
  }
  const closed = open ? close(read, blockOf(open)) : read
  return blank(text) ? closed : begin(closed, text, at, depth, table)
}

/**
 * The reader with one more line. A table shows only in the line under its
 * header, so the header is read again, from what came before it, once that
 * line is here.
 */
const addLine = ({ before, depth, last, now, size }: Reader, text: string): Reader => {
  const from =
    last !== undefined && startsTable(last, text)
      ? advance(before, last, size - 1, depth, now)
      : now
  return { before: from, depth, last: text, now: advance(from, text, size, depth), size: size + 1 }
}

/** Every block of some lines, in order, and the line each starts on. */
export const parseBlocks = (lines: string[]): MarkdownBlocks => {
  let reader = readerAt(0)
  for (const line of lines) {
    reader = addLine(reader, line)
  }
  return blocksOf(reader.now)
}
