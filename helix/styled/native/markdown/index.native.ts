/* `@fusion.dev/helix/markdown` on React Native, written by hand: what it draws
   is read from its text, which no intermediate form describes yet.

   Core reads the text into the elements the web draws. Each is drawn here by
   the components shared code draws its HTML with, a fence by `HelixCodeBlock`,
   an alert by `HelixCallout`, and a task's box by `HelixCheckbox`. */
import {
  blockNode,
  type MarkdownElement,
  type MarkdownFilled,
  type MarkdownNode,
  MarkdownStream,
  markdownNodes,
  markdownWords,
  withDefaults,
} from '@fusion.dev/helix-core/markdown'
import { lookupWord } from '@fusion.dev/helix-core/words'
import {
  type ComponentProps,
  createContext,
  createElement,
  type ElementType,
  type ReactElement,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
} from 'react'
import { Text, View } from 'react-native'
import { HelixCallout } from '../callout/index.native'
import { HelixCheckbox } from '../checkbox/index.native'
import { HelixCode } from '../code/index.native'
import { HelixCodeBlock } from '../code-block/index.native'
import {
  followLink,
  useInheritedText,
  useInMessage,
  useLocale,
  useTarget,
  useTokens,
} from '../helix-native'
import {
  BulletList,
  DataCell,
  Flow,
  HEADINGS,
  HeadCell,
  HeadingSize,
  ListItem,
  OrderedList,
  Paragraph,
  Prose,
  Quote,
  Row,
  Rule,
  Table,
  TableBody,
  TableHead,
} from '../jsx-runtime/prose.native'
import { proseInk } from '../jsx-runtime/words.native'

/** What `HelixMarkdown` takes. */
export type HelixMarkdownProps = {
  /** The heading of a `> [!CAUTION]` alert, "Caution" by default. */
  readonly cautionHeading?: string
  /** The name a link to `#id` finds the document by. */
  readonly id?: string
  /** The heading of a `> [!IMPORTANT]` alert, "Important" by default. */
  readonly importantHeading?: string
  /** The heading of a `> [!NOTE]` alert, "Note" by default. */
  readonly noteHeading?: string
  /**
   * Whether more text is coming. While it is set, the end of `text` is read
   * as a block still arriving, and the document is busy to assistive
   * technology. Clear it when the reply ends, and the last block is read as
   * finished.
   *
   * @default false
   */
  readonly streaming?: boolean
  /**
   * The Markdown. Set it to the whole reply so far each time more arrives: a
   * text that starts with the one before is drawn by its new end alone.
   *
   * @default ''
   */
  readonly text?: string
  /** The heading of a `> [!TIP]` alert, "Tip" by default. */
  readonly tipHeading?: string
  /** The heading of a `> [!WARNING]` alert, "Warning" by default. */
  readonly warningHeading?: string
}

/** Whether the words stand in a link, which draws code in its own color. */
const InLink = createContext(false)

/** Words drawn inside a line of words, which take all but `style` from it. */
const Mark = ({ children, style }: { readonly children?: ReactNode; readonly style: object }) =>
  createElement(Text, { allowFontScaling: false, style }, children)

/** Code in a line, a step smaller than the words around it, and in a chat message a `Code`. */
const InlineCode = ({ children }: { readonly children?: ReactNode }) => {
  const tokens = useTokens()
  const text = useInheritedText()
  const heading = useContext(HeadingSize)
  const linked = useContext(InLink)
  const boxed = useInMessage()
  const around = heading ?? Number(text.fontSize ?? tokens['text-md'])
  const size = (around * Number(tokens['text-sm'])) / Number(tokens['text-md'])
  return boxed && !linked
    ? createElement(HelixCode, { hooks: { size } }, children)
    : createElement(
        Mark,
        { style: { fontFamily: String(tokens['font-mono']), fontSize: size } },
        children,
      )
}

/** A link, which is drawn as one before its address arrives and opens nothing until then. */
const Link = ({ children, href }: { readonly children?: ReactNode; readonly href?: string }) => {
  const tokens = useTokens()
  return createElement(
    Text,
    {
      accessibilityRole: 'link' as const,
      allowFontScaling: false,
      ...(href === undefined ? {} : { onPress: () => followLink(href) }),
      style: { color: String(tokens['color-primary']), textDecorationLine: 'underline' as const },
    },
    createElement(InLink.Provider, { value: true }, children),
  )
}

/** A fence, on the ground a table beside it has in a chat message. */
const Fence = (props: ComponentProps<typeof HelixCodeBlock>) => {
  const tokens = useTokens()
  return createElement(
    HelixCodeBlock,
    useInMessage()
      ? { ...props, hooks: { backgroundColor: String(tokens['color-surface-sunken']) } }
      : props,
  )
}

/** The marks drawn inside a line of words. */
const INLINE = new Set(['a', 'br', 'code', 'del', 'em', 'strong'])

const flows = (node: MarkdownNode): boolean => typeof node === 'string' || INLINE.has(node.tag)

/** The components drawn for the tags that take nothing but their children. */
const PLAIN: Readonly<Record<string, unknown>> = {
  ...HEADINGS,
  blockquote: Quote,
  code: InlineCode,
  p: Paragraph,
  tbody: TableBody,
  thead: TableHead,
  tr: Row,
  ul: BulletList,
}

const make = (type: unknown, props: object, children: readonly ReactNode[]): ReactElement =>
  createElement(type as ElementType, props, ...children)

/** What a passage inside an item, a quote, or an alert holds, each run of words one paragraph. */
const passage = (nodes: readonly MarkdownNode[], draw: Draw): ReactNode[] => {
  const out: ReactNode[] = []
  let run: MarkdownNode[] = []
  const close = () => {
    if (run.length > 0) {
      out.push(make(Words, {}, run.map(draw)))
      run = []
    }
  }
  for (const node of nodes) {
    if (flows(node)) {
      run.push(node)
    } else {
      close()
      out.push(draw(node))
    }
  }
  close()
  return out
}

/** The words an item starts with, which keep no gap from what follows, as a `p` would. */
const Words = ({ children }: { readonly children?: ReactNode }) =>
  createElement(Paragraph, null, children)

type Draw = (node: MarkdownNode) => ReactNode

const drawn = (node: MarkdownElement, draw: Draw): ReactElement => {
  const { attributes, children, tag } = node
  const all = () => children.map(draw)
  switch (tag) {
    case 'a':
      return make(Link, { href: attributes.href }, all())
    case 'del':
      return make(Mark, { style: { textDecorationLine: 'line-through' } }, all())
    case 'div': {
      /* A table in the box it scrolls in, whose columns take the share each
         `col` was given from the header row. */
      const [table] = children as MarkdownElement[]
      const [columns, ...groups] = (table?.children ?? []) as MarkdownElement[]
      const shares = (columns?.children ?? []).map((column) =>
        Number.parseFloat((column as MarkdownElement).attributes.width ?? ''),
      )
      return make(Table, { shares }, groups.map(draw))
    }
    case 'em':
      return make(Mark, { style: { fontStyle: 'italic' } }, all())
    case 'helix-callout': {
      const [heading, ...rest] = children as MarkdownElement[]
      return createElement(
        HelixCallout,
        {
          heading: markdownWords(heading === undefined ? [] : [heading]),
          ...(attributes.tone === undefined ? {} : { tone: attributes.tone }),
        } as ComponentProps<typeof HelixCallout>,
        make(Flow, {}, passage(rest, draw)),
      )
    }
    case 'helix-checkbox':
      return createElement(HelixCheckbox, {
        ariaLabel: attributes['aria-label'] ?? '',
        checked: attributes.checked !== undefined,
        readonly: true,
      })
    case 'helix-code-block':
      return createElement(Fence, attributes, markdownWords(children))
    case 'hr':
      return createElement(Rule)
    case 'li': {
      const task = attributes['data-task'] !== undefined
      /* The space after a task's box is the room its place gives it. */
      const [box, , ...rest] = task ? children : [undefined, undefined, ...children]
      return make(
        ListItem,
        box === undefined ? {} : { box: draw(box) },
        passage(rest as MarkdownNode[], draw),
      )
    }
    case 'ol':
      return make(OrderedList, { start: attributes.start }, all())
    case 'strong':
      return make(Mark, { style: { fontWeight: '700' } }, all())
    case 'td':
    case 'th':
      return make(
        tag === 'th' ? HeadCell : DataCell,
        { 'data-align': attributes['data-align'] },
        passage(children, draw),
      )
    default:
      return make(
        PLAIN[tag] ?? Paragraph,
        {},
        tag === 'blockquote' ? passage(children, draw) : all(),
      )
  }
}

/**
 * Draws each node once. Core hands back the same node for a block, an item, or
 * a row that has ended, so React finds the same element and leaves it as it is.
 */
const drawing = (): Draw => {
  const made = new WeakMap<MarkdownElement, ReactElement>()
  const draw: Draw = (node) => {
    if (typeof node === 'string') {
      return node
    }
    if (node.tag === 'br') {
      return '\n'
    }
    const before = made.get(node)
    if (before !== undefined) {
      return before
    }
    const element = drawn(node, draw)
    made.set(node, element)
    return element
  }
  return draw
}

const SPACED: ReadonlySet<unknown> = new Set([Fence, HelixCallout])

const ALERTS = ['caution', 'important', 'note', 'tip', 'warning'] as const

/** Each alert's heading: the prop, the words registered for the language, or English. */
const useHeadings = (props: HelixMarkdownProps): MarkdownFilled => {
  const locale = useLocale()
  const headings: Record<string, string> = {}
  for (const alert of ALERTS) {
    const name = `${alert}Heading` as const
    const word = props[name] ?? lookupWord(locale, 'helix-markdown', name)?.[0]
    if (typeof word === 'string') {
      headings[alert] = word
    }
  }
  const key = JSON.stringify(headings)
  return useMemo(() => withDefaults({ headings: JSON.parse(key) }), [key])
}

/**
 * Markdown drawn as a document, which streams in place as a reply arrives.
 *
 * `helix-markdown` drawn natively. It reads what the web reads, by the same
 * code, and draws it by the page's prose recipe, with a turn's sizes inside a
 * `HelixChatMessage`.
 */
export const HelixMarkdown = (props: HelixMarkdownProps): ReactElement => {
  const { id, streaming = false, text = '' } = props
  const ref = useTarget(id)
  const filled = useHeadings(props)
  const tokens = useTokens()
  const around = useInheritedText()
  const stream = useRef<MarkdownStream>(undefined)
  stream.current ??= new MarkdownStream()
  /* Drawn again whole where a heading's words change, as the nodes are. */
  const draw = useMemo(drawing, [filled])
  const { blocks } = stream.current.read(text, !streaming)
  const size = Number(around.fontSize ?? tokens['text-md'])
  const lineHeight = Number(around.lineHeight ?? size * Number(tokens['leading-normal']))
  const ink = useMemo(() => ({ lineHeight }), [lineHeight])
  return createElement(
    View,
    { accessibilityState: { busy: streaming }, ref },
    createElement(
      proseInk.Provider,
      { value: ink },
      make(
        Prose,
        { headed: true, spaced: SPACED },
        blocks.map((block, index) =>
          draw(blockNode(block, streaming && index === blocks.length - 1, filled)),
        ),
      ),
    ),
  )
}

/* What it says to the chat message around it, which copies and announces its
   words. A reply still arriving is said as it was written, since it is read
   again with every word. */
const said = new WeakMap<object, string>()
HelixMarkdown.textContent = (props: HelixMarkdownProps): string => {
  const text = props.text ?? ''
  if (props.streaming === true) {
    return text
  }
  const before = said.get(props)
  const words =
    before ??
    markdownNodes(text)
      .map((node) => markdownWords([node]))
      .join('\n')
  said.set(props, words)
  return words
}
