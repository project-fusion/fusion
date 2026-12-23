import type { MarkdownAlertKind, MarkdownAlign, MarkdownBlock, MarkdownItem } from './blocks.js'
import { type MarkdownInline, parseInline } from './inline.js'
import { MarkdownStream } from './stream.js'

/** A node of what a document draws: an element, or the text of a text node. */
export type MarkdownNode = string | MarkdownElement

/** An element of what a document draws. */
export interface MarkdownElement {
  attributes: Record<string, string>
  children: MarkdownNode[]
  tag: string
}

/** How a document is drawn. */
export interface MarkdownOptions {
  /** Each alert's heading by its kind. English by default. */
  headings?: Partial<Record<MarkdownAlertKind, string>> | undefined
  /**
   * The tags for a fence, an alert and a task's box, which name the tier they
   * are drawn in. `helix-code-block`, `helix-callout` and `helix-checkbox` by
   * default.
   */
  tags?: Partial<MarkdownTags> | undefined
}

/** The options with every default filled in. */
export interface MarkdownFilled {
  headings: Record<MarkdownAlertKind, string>
  /**
   * What each block, item and row that has ended was drawn as. A stream hands
   * back the same object for one, so a long list or table is drawn once, and
   * finding the same node tells a writer there is nothing to compare.
   */
  nodes: WeakMap<object, MarkdownElement>
  tags: MarkdownTags
}

/** The elements a document draws from another family. */
export interface MarkdownTags {
  callout: string
  checkbox: string
  codeBlock: string
}

const HEADINGS: Record<MarkdownAlertKind, string> = {
  caution: 'Caution',
  important: 'Important',
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
}

/** Each alert's tone, where one of the four says it, as `rehypeHelix` gives it. */
const TONES: Record<MarkdownAlertKind, string | undefined> = {
  caution: 'danger',
  important: undefined,
  note: 'info',
  tip: 'success',
  warning: 'warning',
}

const element = (
  tag: string,
  children: MarkdownNode[] = [],
  attributes: Record<string, string> = {},
): MarkdownElement => ({ attributes, children, tag })

/**
 * The address without what a browser ignores in one: a tab or a line break
 * anywhere, and a control character or a space at either end. Browsers read
 * `java<tab>script:` as `javascript:`, so the scheme is tested, and the
 * address written, as they read it.
 */
const cleanUrl = (url: string): string => {
  const joined = url.replace(/[\t\n\r]/g, '')
  const ignored = (at: number): boolean =>
    (joined.charCodeAt(at) || 0) <= 0x20 || /\s/.test(joined[at] ?? '')
  let from = 0
  let to = joined.length
  while (from < to && ignored(from)) {
    from += 1
  }
  while (to > from && ignored(to - 1)) {
    to -= 1
  }
  return joined.slice(from, to)
}

/**
 * The address, where it is one a link may follow: a relative address, or one
 * on `http`, `https`, `mailto` or `tel`. Anything else, `javascript:` and
 * `data:` among them, is dropped, and the link is drawn as its text. The
 * characters a browser ignores in an address are taken out of it.
 */
export const safeUrl = (url: string): string | undefined => {
  const trimmed = cleanUrl(url)
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(trimmed)?.[1]?.toLowerCase()
  return scheme === undefined || ['http', 'https', 'mailto', 'tel'].includes(scheme)
    ? trimmed
    : undefined
}

const inlineNodes = (nodes: MarkdownInline[]): MarkdownNode[] =>
  nodes.flatMap((node): MarkdownNode[] => {
    switch (node.kind) {
      case 'break':
        return [element('br')]
      case 'code':
        return [element('code', [node.text])]
      case 'del':
      case 'em':
      case 'strong':
        return [element(node.kind, inlineNodes(node.children))]
      case 'image': {
        /* As a link to the picture: an image that loads moves every line
           under it, and a reply's picture is a request to an address the
           page did not choose. */
        const href = safeUrl(node.src)
        const words = node.alt || node.src
        return href === undefined
          ? [words]
          : [
              element(
                'a',
                [words],
                node.title === undefined ? { href } : { href, title: node.title },
              ),
            ]
      }
      case 'link': {
        const children = inlineNodes(node.children)
        if (node.href === undefined) {
          /* A link still arriving, drawn as one so it does not change when
             its address does. */
          return [element('a', children)]
        }
        const href = safeUrl(node.href)
        if (href === undefined) {
          return children
        }
        return [
          element('a', children, node.title === undefined ? { href } : { href, title: node.title }),
        ]
      }
      default:
        return node.text === '' ? [] : [node.text]
    }
  })

const inline = (text: string, open: boolean): MarkdownNode[] =>
  inlineNodes(parseInline(text, { open }))

/* An attribute the prose recipe aligns by, and never a `style`: a page whose
   content security policy refuses inline styles would drop it. */
const aligned = (align: MarkdownAlign): Record<string, string> =>
  align === undefined ? {} : { 'data-align': align }

/**
 * Each column's share of a table's width, from its heading's length, between
 * 10 and 24 characters. Set once, from the rows that arrive first, so the
 * columns never move as the rest arrives.
 *
 * **Ten at the least, because a short heading says nothing about its cells.**
 * From a floor of four, "Step" over "Backfill" and "Constraint" took 16% of a
 * 336 pixel table at 390, a 50 pixel column, and both words broke inside
 * themselves. At ten the column is 86 and both fit.
 */
export const columnShares = (head: string[]): number[] => {
  const weights = head.map((cell) => Math.min(24, Math.max(10, cell.length)))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return weights.map((weight) => Math.round((weight / total) * 10000) / 100)
}

/** How long a task's name may be. A longer one is cut at a word. */
const LONGEST_NAME = 200

/** The words some nodes draw. */
export const wordsOf = (nodes: MarkdownNode[]): string =>
  nodes
    .map((node) =>
      typeof node === 'string' ? node : node.tag === 'br' ? ' ' : wordsOf(node.children),
    )
    .join('')

/**
 * What a task's box is called: the words of the paragraph or heading the task
 * starts with. A task that starts with a list, a quote or a fence has no words
 * of its own.
 */
const nameOf = (first: MarkdownBlock | undefined, lead: MarkdownNode[]): string => {
  if (first?.kind !== 'paragraph' && first?.kind !== 'heading') {
    return ''
  }
  const words = wordsOf(lead).replace(/\s+/g, ' ').trim()
  if (words.length <= LONGEST_NAME) {
    return words
  }
  const cut = words.slice(0, LONGEST_NAME)
  const space = cut.lastIndexOf(' ')
  /* One long word is cut between characters, never inside a surrogate pair. */
  return `${space > 0 ? cut.slice(0, space) : cut.replace(/[\ud800-\udbff]$/, '')}…`
}

/** The node of a part of the document, kept once the part has ended. */
const kept = (
  part: object,
  open: boolean,
  { nodes }: MarkdownFilled,
  draw: () => MarkdownElement,
): MarkdownElement => {
  if (open) {
    return draw()
  }
  const before = nodes.get(part)
  if (before) {
    return before
  }
  const node = draw()
  nodes.set(part, node)
  return node
}

const itemNode = (item: MarkdownItem, open: boolean, options: MarkdownFilled): MarkdownElement => {
  const [first, ...rest] = item.children
  /* The item's first paragraph is its text, without a `p`, whether the list is
     tight or loose, so a blank line arriving between two items changes no
     spacing above it. */
  const lead =
    first?.kind === 'paragraph'
      ? inline(first.text, open && rest.length === 0)
      : first
        ? [blockNode(first, open && rest.length === 0, options)]
        : []
  const tail = rest.map((block, index) =>
    blockNode(block, open && index === rest.length - 1, options),
  )
  if (item.checked === undefined) {
    return element('li', [...lead, ...tail])
  }
  /* The library's `Checkbox`, read-only: a task's box says whether it is done
     and takes no press, which is what read-only means, where a disabled
     native box drew the browser's own grayed square, unlike every other box
     on the page. The text beside it is not its label, so it is named too. */
  const name = nameOf(first, lead)
  const box = element(options.tags.checkbox, [], {
    ...(item.checked ? { checked: '' } : {}),
    readonly: '',
    /* Last, since it arrives last in a stream, and a server's markup is matched
       to what the element drew attribute by attribute. */
    ...(name === '' ? {} : { 'aria-label': name }),
  })
  return element('li', [box, ' ', ...lead, ...tail], { 'data-task': '' })
}

/** A block as the node it draws. `open` reads its end as still arriving. */
export const blockNode = (
  block: MarkdownBlock,
  open: boolean,
  options: MarkdownFilled,
): MarkdownElement => kept(block, open, options, () => drawBlock(block, open, options))

const drawBlock = (
  block: MarkdownBlock,
  open: boolean,
  options: MarkdownFilled,
): MarkdownElement => {
  switch (block.kind) {
    case 'code': {
      const language = block.info.split(/\s+/)[0] ?? ''
      return element(
        options.tags.codeBlock,
        [block.text],
        language === '' ? {} : { label: language, language },
      )
    }
    case 'heading':
      return element(`h${block.level}`, inline(block.text, open))
    case 'list':
      return element(
        block.ordered ? 'ol' : 'ul',
        block.items.map((item, index) => {
          const last = open && index === block.items.length - 1
          return kept(item, last, options, () => itemNode(item, last, options))
        }),
        block.ordered && block.start !== 1 ? { start: String(block.start) } : {},
      )
    case 'paragraph':
      return element('p', inline(block.text, open))
    case 'quote': {
      const children = block.children.map((child, index) =>
        blockNode(child, open && index === block.children.length - 1, options),
      )
      if (block.alert === undefined) {
        return element('blockquote', children)
      }
      const tone = TONES[block.alert]
      return element(
        options.tags.callout,
        [element('span', [options.headings[block.alert]], { slot: 'heading' }), ...children],
        tone === undefined ? {} : { tone },
      )
    }
    case 'rule':
      return element('hr')
    case 'table': {
      const shares = columnShares(block.head)
      /* In a box of its own that scrolls, so the table can keep a table's
         fixed layout, which a scrolling table drawn as a block cannot. */
      const table = element(
        'table',
        [
          element(
            'colgroup',
            shares.map((share) => element('col', [], { width: `${share}%` })),
          ),
          kept(block.head, false, options, () =>
            element('thead', [
              element(
                'tr',
                block.head.map((cell, column) =>
                  element('th', inline(cell, false), aligned(block.align[column])),
                ),
              ),
            ]),
          ),
          element(
            'tbody',
            block.rows.map((row, at) => {
              const last = open && at === block.rows.length - 1
              return kept(row, last, options, () =>
                element(
                  'tr',
                  row.map((cell, column) =>
                    element(
                      'td',
                      inline(cell, last && column === row.length - 1),
                      aligned(block.align[column]),
                    ),
                  ),
                ),
              )
            }),
          ),
        ],
        { 'data-columns': String(block.head.length) },
      )
      return element('div', [table], { 'data-table': '' })
    }
  }
}

/** The options with every default filled in. */
export const withDefaults = (options: MarkdownOptions = {}): MarkdownFilled => ({
  headings: { ...HEADINGS, ...options.headings },
  nodes: new WeakMap(),
  tags: {
    callout: 'helix-callout',
    checkbox: 'helix-checkbox',
    codeBlock: 'helix-code-block',
    ...options.tags,
  },
})

/** A finished document's nodes. */
export const markdownNodes = (text: string, options: MarkdownOptions = {}): MarkdownElement[] => {
  const filled = withDefaults(options)
  return new MarkdownStream()
    .read(text, true)
    .blocks.map((block) => blockNode(block, false, filled))
}

const VOID = new Set(['br', 'col', 'hr', 'input'])

const escapeText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, '&quot;')

/** A node as HTML, the way a browser serializes the element it draws. */
export const nodeHtml = (node: MarkdownNode): string => {
  if (typeof node === 'string') {
    return escapeText(node)
  }
  const attributes = Object.entries(node.attributes)
    .map(([name, value]) => (value === '' ? ` ${name}=""` : ` ${name}="${escapeAttribute(value)}"`))
    .join('')
  if (VOID.has(node.tag)) {
    return `<${node.tag}${attributes}>`
  }
  return `<${node.tag}${attributes}>${node.children.map(nodeHtml).join('')}</${node.tag}>`
}

/**
 * A finished document as HTML, for a server to send inside `helix-markdown`.
 *
 * The element takes over what it is sent where the markup is exactly what it
 * would draw for its `text`, so a page served this way draws the reply before
 * any script runs and does not draw it again.
 */
export const markdownToHtml = (text: string, options: MarkdownOptions = {}): string =>
  markdownNodes(text, options).map(nodeHtml).join('')
