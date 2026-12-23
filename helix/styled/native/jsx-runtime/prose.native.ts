/* The HTML a Markdown library writes, as shared code draws it on a phone:
   headings, paragraphs, lists, quotes, code, rules, and tables. `data-prose` on
   the element around gives them the recipe of Helix's base layer, and a chat
   message gives them the values its turns take there. Outside `data-prose`
   they stay plain, as the base layer resets them on the web. */
import type { Row as ChartRow, RowCell } from '@fusion.dev/helix-core/chart'
import * as React from 'react'
import { ScrollView, Text, View } from 'react-native'
import {
  publishChartSource,
  type Tokens,
  useInheritedText,
  useInMessage,
  useTokens,
} from '../helix-native'
import { type Props, proseInk, Span } from './words.native'

type Kind = 'document' | 'plain' | 'turn'

interface Scope {
  /** Whether a heading has room above it, as one in a Markdown document has. */
  readonly headed: boolean
  readonly kind: Kind
  /** The components a passage spaces as it spaces a `pre`, a `table`, or a `blockquote`. */
  readonly spaced: ReadonlySet<unknown>
}

const ScopeContext = React.createContext<Scope>({
  headed: false,
  kind: 'plain',
  spaced: new Set(),
})

/** The size of the heading the words stand in, which code and a link in it follow. */
export const HeadingSize = React.createContext<number | undefined>(undefined)

const points = (tokens: Tokens, name: string): number => {
  const value = tokens[name]
  return typeof value === 'number' ? value : 0
}

const color = (tokens: Tokens, name: string): string => String(tokens[name] ?? '')

/** Each string in `children` as words, and each block as it is. */
const flowed = (children: React.ReactNode): React.ReactNode[] =>
  React.Children.toArray(children).map((child, index) =>
    typeof child === 'string' || typeof child === 'number'
      ? React.createElement(Span, { key: `words-${index}` }, child)
      : child,
  )

/** The headings, which the turn's rules give room above and below. */
const LEVELS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
type Level = (typeof LEVELS)[number]

/** A browser's size for a heading no recipe sizes, as a share of the text around. */
const PLAIN_SIZE: Readonly<Record<Level, number>> = {
  h1: 2,
  h2: 1.5,
  h3: 1.17,
  h4: 1,
  h5: 0.83,
  h6: 0.67,
}

const DOCUMENT_SIZE: Readonly<Record<Level, string>> = {
  h1: 'text-3xl',
  h2: 'text-2xl',
  h3: 'text-xl',
  h4: 'text-lg',
  h5: 'text-md',
  h6: 'text-sm',
}

const TURN_SIZE: Readonly<Record<Level, string>> = {
  h1: 'text-xl',
  h2: 'text-lg',
  h3: 'text-md',
  h4: 'text-sm',
  h5: 'text-sm',
  h6: 'text-sm',
}

const headingSize = (tokens: Tokens, kind: Kind, level: Level, around: number): number =>
  kind === 'plain'
    ? PLAIN_SIZE[level] * around
    : points(tokens, (kind === 'turn' ? TURN_SIZE : DOCUMENT_SIZE)[level])

const WEIGHT: Readonly<Record<Kind, string>> = {
  document: 'weight-semibold',
  plain: 'weight-bold',
  turn: 'weight-medium',
}

/** A heading in its recipe's size, weight, and line height. */
const heading = (level: Level) => {
  const Heading = ({ children }: Props) => {
    const tokens = useTokens()
    const text = useInheritedText()
    const { kind } = React.useContext(ScopeContext)
    const rem = points(tokens, 'text-md')
    const size = headingSize(tokens, kind, level, Number(text.fontSize ?? rem))
    return React.createElement(
      Text,
      {
        accessibilityRole: 'header' as const,
        allowFontScaling: false,
        style: {
          color: text.color ?? color(tokens, 'color-foreground'),
          fontSize: size,
          fontWeight: String(tokens[WEIGHT[kind]] ?? '700'),
          ...(kind === 'plain'
            ? {}
            : { letterSpacing: -0.01 * size, lineHeight: 0.99 * size + 0.5 * rem }),
        } as never,
      },
      React.createElement(HeadingSize.Provider, { value: size }, children),
    )
  }
  Heading.displayName = level
  return Heading
}

export const HEADINGS: Readonly<Record<Level, ReturnType<typeof heading>>> = {
  h1: heading('h1'),
  h2: heading('h2'),
  h3: heading('h3'),
  h4: heading('h4'),
  h5: heading('h5'),
  h6: heading('h6'),
}

const HEADING_TYPES = new Set<unknown>(Object.values(HEADINGS))

/** A paragraph, which is a block in a passage and words anywhere else. */
export const Paragraph = (props: Props) => React.createElement(Span, props)

/** A rule across the passage. */
export const Rule = () => {
  const tokens = useTokens()
  return React.createElement(View, {
    style: {
      backgroundColor: color(tokens, 'color-border'),
      height: points(tokens, 'border-thin'),
      marginVertical: points(tokens, 'space-md'),
    },
  })
}

/** The room a block keeps from the blocks beside it. */
const gapsOf = (
  type: unknown,
  scope: Scope,
  tokens: Tokens,
  at: { first: boolean; last: boolean },
): Record<string, number> => {
  if (scope.kind === 'turn' && HEADING_TYPES.has(type)) {
    return {
      marginBottom: points(tokens, 'space-sm'),
      marginTop: at.first ? 0 : points(tokens, 'space-md'),
    }
  }
  if (scope.headed && HEADING_TYPES.has(type)) {
    return {
      marginBottom: at.last ? 0 : points(tokens, 'space-xs'),
      marginTop: at.first ? 0 : points(tokens, 'space-md'),
    }
  }
  const keeps = scope.spaced.has(type) || BLOCKS.has(type)
  return keeps && !at.last && scope.kind !== 'plain'
    ? { marginBottom: points(tokens, 'space-sm') }
    : {}
}

/**
 * **What a passage holds, each block a set distance from the next**, with
 * nothing hanging off either end, as the recipe's `:last-child` rule says.
 */
export const Flow = ({ children }: Props) => {
  const tokens = useTokens()
  const scope = React.useContext(ScopeContext)
  const held = flowed(children)
  return React.createElement(
    React.Fragment,
    null,
    ...held.map((child, index) => {
      const type = React.isValidElement(child) ? child.type : undefined
      const gaps = gapsOf(type, scope, tokens, {
        first: index === 0,
        last: index === held.length - 1,
      })
      return Object.keys(gaps).length === 0
        ? child
        : React.createElement(View, { key: `block-${index}`, style: gaps }, child)
    }),
  )
}

/** A passage under `data-prose`, as the element that says so draws what it holds. */
export const Prose = ({ children, headed, spaced }: Props) => {
  const turn = useInMessage()
  const value = React.useMemo<Scope>(
    () => ({
      headed: headed === true,
      kind: turn ? 'turn' : 'document',
      spaced: spaced as ReadonlySet<unknown>,
    }),
    [headed, spaced, turn],
  )
  return React.createElement(
    ScopeContext.Provider,
    { value },
    React.createElement(Flow, null, children),
  )
}

/* Lists. */

interface ListAbout {
  readonly depth: number
  readonly marker: string
}

const ListContext = React.createContext<ListAbout | undefined>(undefined)

const BULLETS = ['•', '◦', '▪']

const listPadding = (tokens: Tokens, kind: Kind): number =>
  kind === 'plain' ? 0 : points(tokens, kind === 'turn' ? 'space-md' : 'space-lg')

const list = (ordered: boolean) => {
  const List = ({ children, start }: Props) => {
    const tokens = useTokens()
    const { kind } = React.useContext(ScopeContext)
    const around = React.useContext(ListContext)
    const depth = (around?.depth ?? -1) + 1
    const first = Number(start ?? 1)
    const items = React.Children.toArray(children).filter((child) => React.isValidElement(child))
    return React.createElement(
      View,
      {
        style: {
          /* A list in an item is in that item's rhythm. */
          marginTop: depth > 0 && kind !== 'plain' ? points(tokens, 'space-2xs') : 0,
          paddingLeft: listPadding(tokens, kind),
        },
      },
      ...items.map((item, index) =>
        React.createElement(
          ListContext.Provider,
          {
            key: `item-${index}`,
            value: {
              depth,
              marker: ordered
                ? `${first + index}.`
                : (BULLETS[Math.min(depth, BULLETS.length - 1)] as string),
            },
          },
          item,
        ),
      ),
    )
  }
  return List
}

export const OrderedList = list(true)
export const BulletList = list(false)

const itemSpace = (tokens: Tokens, kind: Kind): Record<string, number> => {
  if (kind === 'turn') {
    return { paddingVertical: points(tokens, 'space-2xs') }
  }
  return kind === 'document' ? { marginVertical: points(tokens, 'space-2xs') } : {}
}

/**
 * An item, with its marker in the padding of its list, as a browser hangs one.
 * `box` stands where the marker would, as a task's box does.
 */
export const ListItem = ({ box, children }: Props) => {
  const tokens = useTokens()
  const text = useInheritedText()
  const ink = React.useContext(proseInk)
  const { kind } = React.useContext(ScopeContext)
  const about = React.useContext(ListContext)
  const place = {
    marginRight: points(tokens, 'space-2xs'),
    position: 'absolute',
    right: '100%',
    top: kind === 'turn' ? points(tokens, 'space-2xs') : 0,
  } as const
  const size = Number(text.fontSize ?? points(tokens, 'text-md'))
  const line = Number(ink.lineHeight ?? text.lineHeight ?? size)
  const marker =
    box !== undefined
      ? React.createElement(
          View,
          { style: { ...place, height: line, justifyContent: 'center' } },
          box as React.ReactNode,
        )
      : about === undefined
        ? null
        : React.createElement(
            Text,
            {
              accessibilityElementsHidden: true,
              allowFontScaling: false,
              importantForAccessibility: 'no' as const,
              style: [
                { color: color(tokens, 'color-foreground'), fontSize: points(tokens, 'text-md') },
                text,
                ink,
                place,
              ] as never,
            },
            about.marker,
          )
  return React.createElement(
    View,
    { style: itemSpace(tokens, kind) },
    marker,
    React.createElement(Flow, null, children),
  )
}

/* Quotes and code. */

/** A quote: a rule on its edge, and in a turn a note in Callout's shape. */
export const Quote = ({ children }: Props) => {
  const around = React.useContext(proseInk)
  const tokens = useTokens()
  const { kind } = React.useContext(ScopeContext)
  const thick = points(tokens, 'border-thick')
  if (kind === 'plain') {
    return React.createElement(View, null, React.createElement(Flow, null, children))
  }
  if (kind === 'document') {
    return React.createElement(
      View,
      {
        style: {
          borderLeftColor: color(tokens, 'color-border'),
          borderLeftWidth: thick,
          paddingLeft: points(tokens, 'space-sm'),
        },
      },
      React.createElement(
        proseInk.Provider,
        { value: { ...around, color: color(tokens, 'color-foreground-muted') } },
        React.createElement(Flow, null, children),
      ),
    )
  }
  const inset = points(tokens, 'space-md')
  return React.createElement(
    View,
    {
      style: {
        backgroundColor: color(tokens, 'color-surface-sunken'),
        borderRadius: points(tokens, 'radii-sm'),
        overflow: 'hidden',
        padding: inset,
        paddingLeft: inset + thick,
      },
    },
    React.createElement(View, {
      style: {
        backgroundColor: color(tokens, 'color-foreground-subtle'),
        bottom: 0,
        left: 0,
        position: 'absolute',
        top: 0,
        width: thick,
      },
    }),
    React.createElement(Flow, null, children),
  )
}

/** The words a node holds, in order. */
export const wordsIn = (node: React.ReactNode): string =>
  React.Children.toArray(node)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number') {
        return String(child)
      }
      return React.isValidElement<Props>(child) ? wordsIn(child.props.children) : ''
    })
    .join('')

/** A block of code, which scrolls across inside its own box. */
export const Pre = ({ children }: Props) => {
  const tokens = useTokens()
  const text = useInheritedText()
  const { kind } = React.useContext(ScopeContext)
  const boxed =
    kind === 'turn'
      ? {
          borderColor: color(tokens, 'color-border'),
          borderRadius: points(tokens, 'radii-lg'),
          borderWidth: points(tokens, 'border-thin'),
        }
      : { borderRadius: points(tokens, 'radii-sm') }
  return React.createElement(
    ScrollView,
    {
      contentContainerStyle: { padding: points(tokens, 'space-sm') },
      horizontal: true,
      style: {
        ...(kind === 'plain' ? {} : boxed),
        backgroundColor: kind === 'plain' ? undefined : color(tokens, 'color-surface-sunken'),
      },
    },
    React.createElement(
      Text,
      {
        allowFontScaling: false,
        style: [
          { color: color(tokens, 'color-foreground'), fontSize: points(tokens, 'text-md') },
          text,
          { fontFamily: String(tokens['font-mono'] ?? 'monospace') },
        ] as never,
      },
      wordsIn(children),
    ),
  )
}

/* Tables. */

/** How much of the width each column takes, from the most words it holds. */
const SharesContext = React.createContext<readonly number[]>([])
const InHead = React.createContext(false)
const LastRow = React.createContext(false)
const CellAt = React.createContext<{ readonly at: number; readonly last: boolean } | undefined>(
  undefined,
)

/** A row of a table, its cells side by side at their columns' shares. */
export function Row({ children }: Props) {
  const last = React.useContext(LastRow)
  const cells = React.Children.toArray(children)
  return React.createElement(
    View,
    { style: { flexDirection: 'row' } },
    ...cells.map((cell, at) =>
      React.createElement(CellAt.Provider, { key: `cell-${at}`, value: { at, last } }, cell),
    ),
  )
}

/** Each row an element holds, through its `thead` and `tbody`. */
const rowsIn = (node: React.ReactNode): React.ReactElement<Props>[] =>
  React.Children.toArray(node).flatMap((child) => {
    if (!React.isValidElement<Props>(child)) {
      return []
    }
    return child.type === Row ? [child] : rowsIn(child.props.children)
  })

/**
 * **A column takes a share for the longest words in it**, the nearest a phone
 * comes to a browser's automatic table layout, which measures each cell: a
 * column of long cells is wider than a column of short ones.
 */
const sharesOf = (children: React.ReactNode): number[] => {
  const shares: number[] = []
  for (const row of rowsIn(children)) {
    React.Children.toArray(row.props.children).forEach((cell, at) => {
      shares[at] = Math.max(shares[at] ?? 1, wordsIn(cell).length)
    })
  }
  return shares
}

/** A cell as a chart reads it: its words, and the number its `data-value` or its words hold. */
const cellOf = (name: string, cell: React.ReactNode): RowCell => {
  const text = wordsIn(cell).trim()
  const given = React.isValidElement<Props>(cell) ? cell.props['data-value'] : undefined
  const raw = (typeof given === 'string' || typeof given === 'number' ? String(given) : text).trim()
  const value = Number(raw)
  const tone = React.isValidElement<Props>(cell) ? cell.props['data-tone'] : undefined
  return {
    name,
    text,
    ...(raw !== '' && Number.isFinite(value) ? { value } : {}),
    ...(typeof tone === 'string' && tone !== '' ? { tone } : {}),
  }
}

/** The instant a row's heading holds in a `<time dateTime>`, where it holds one. */
const whenIn = (node: React.ReactNode): string | undefined => {
  for (const child of React.Children.toArray(node)) {
    if (React.isValidElement<Props>(child)) {
      const when =
        typeof child.props.dateTime === 'string'
          ? child.props.dateTime
          : whenIn(child.props.children)
      if (when !== undefined) {
        return when
      }
    }
  }
  return undefined
}

/** The words of the table's caption, which names a single series. */
const captionIn = (node: React.ReactNode): string =>
  React.Children.toArray(node)
    .filter(
      (child): child is React.ReactElement<Props> =>
        React.isValidElement<Props>(child) && child.type === Caption,
    )
    .map((child) => wordsIn(child.props.children).trim())
    .join(' ')

/**
 * A table's rows as a chart reads them, as the web's `readRows` reads a
 * table: the names of the head row's cells after the first, then each row of
 * the body headed by its first cell.
 */
export const rowsOfTable = (children: React.ReactNode): ChartRow[] => {
  const all = rowsIn(children)
  const headed = (row: React.ReactElement<Props>) =>
    React.Children.toArray(row.props.children).every(
      (cell) => React.isValidElement(cell) && cell.type === HeadCell,
    )
  const head = all.find((row) => headed(row))
  const names =
    head === undefined
      ? []
      : React.Children.toArray(head.props.children)
          .slice(1)
          .map((cell) => wordsIn(cell).trim())
  return all
    .filter((row) => row !== head)
    .map((row) => {
      const [first, ...rest] = React.Children.toArray(row.props.children)
      const when = whenIn(first)
      return {
        cells: rest.map((cell, at) => cellOf(names[at] ?? '', cell)),
        label: wordsIn(first).trim(),
        ...(when === undefined ? {} : { when }),
      }
    })
}

/** A table's caption, which a chart reads as its single series' name. */
export const Caption = ({ children }: Props) => React.createElement(Paragraph, null, children)

/** Hidden from sight and still read, as the web's `data-hidden-visually` hides a table a chart reads. */
const UNSEEN = {
  height: 1,
  opacity: 0,
  overflow: 'hidden',
  position: 'absolute',
  width: 1,
} as const

/** How wide each column of a table with set shares is at the least, on average, in rems. */
const COLUMN_REMS = 7

/**
 * A table. **With `shares`, each column keeps the part of the width it is
 * given**, so a row that arrives moves no column, and a table wider than the
 * passage scrolls across inside it.
 */
export const Table = ({ children, ...props }: Props) => {
  const tokens = useTokens()
  const { kind } = React.useContext(ScopeContext)
  const [width, setWidth] = React.useState(0)
  const fixed = props.shares as readonly number[] | undefined
  const shares = React.useMemo(() => fixed ?? sharesOf(children), [children, fixed])
  const id = typeof props.id === 'string' ? props.id : ''
  /* A table with an id is a source a chart's `for` reads, as on the web. */
  React.useEffect(
    () =>
      id === ''
        ? undefined
        : publishChartSource(id, { caption: captionIn(children), rows: rowsOfTable(children) }),
    [children, id],
  )
  if (props['data-hidden-visually'] !== undefined) {
    return React.createElement(View, { style: UNSEEN }, React.Children.toArray(children))
  }
  const box =
    kind === 'turn'
      ? {
          backgroundColor: color(tokens, 'color-surface-sunken'),
          borderColor: color(tokens, 'color-border'),
          borderRadius: points(tokens, 'radii-lg'),
          borderWidth: points(tokens, 'border-thin'),
          paddingHorizontal: points(tokens, 'space-sm'),
        }
      : {}
  const rows = React.createElement(
    SharesContext.Provider,
    { value: shares },
    React.Children.toArray(children),
  )
  if (fixed === undefined) {
    return React.createElement(View, { style: box }, rows)
  }
  /* **Its width is measured**, since a view that scrolls across lays out what
     it holds with no width to share between the columns. */
  const least = fixed.length * COLUMN_REMS * points(tokens, 'space-md')
  return React.createElement(
    View,
    { style: box },
    React.createElement(
      ScrollView,
      {
        horizontal: true,
        onLayout: (event) => setWidth(event.nativeEvent.layout.width),
        scrollEnabled: width === 0 || least > width,
      },
      React.createElement(View, { style: { width: Math.max(least, width) } }, rows),
    ),
  )
}

/** A `thead`, whose cells are headings of their columns. */
export const TableHead = ({ children }: Props) =>
  React.createElement(InHead.Provider, { value: true }, children)

/** A `tbody`, whose last row has no rule under it. */
export const TableBody = ({ children }: Props) => {
  const rows = React.Children.toArray(children)
  return React.createElement(
    React.Fragment,
    null,
    ...rows.map((row, index) =>
      React.createElement(
        LastRow.Provider,
        { key: `row-${index}`, value: index === rows.length - 1 },
        row,
      ),
    ),
  )
}

const cellSpace = (tokens: Tokens, kind: Kind): Record<string, number> =>
  kind === 'turn'
    ? {
        paddingLeft: 0,
        paddingRight: points(tokens, 'space-md'),
        paddingVertical: points(tokens, 'space-xs'),
      }
    : {
        paddingHorizontal: points(tokens, 'space-xs'),
        paddingVertical: points(tokens, 'space-2xs'),
      }

/* React Native draws `right` at the end of the line in a right-to-left app. */
const ALIGNED: Readonly<Record<string, string>> = { center: 'center', end: 'right', start: 'left' }

const cell = (heads: boolean) => {
  const Cell = ({ children, ...props }: Props) => {
    const around = React.useContext(proseInk)
    const align = ALIGNED[String(props['data-align'])]
    const tokens = useTokens()
    const { kind } = React.useContext(ScopeContext)
    const shares = React.useContext(SharesContext)
    const place = React.useContext(CellAt)
    const inHead = React.useContext(InHead)
    const head = inHead || heads
    const ink = head
      ? {
          color: color(tokens, 'color-foreground-muted'),
          fontWeight: String(tokens['weight-medium'] ?? '500'),
        }
      : {}
    return React.createElement(
      View,
      {
        accessibilityRole: head ? ('header' as const) : undefined,
        style: {
          borderBottomColor: place?.last ? 'transparent' : color(tokens, 'color-border'),
          borderBottomWidth: points(tokens, 'border-thin'),
          flexBasis: 0,
          flexGrow: shares[place?.at ?? 0] ?? 1,
          flexShrink: 1,
          ...cellSpace(tokens, kind),
        },
      },
      React.createElement(
        proseInk.Provider,
        {
          value: {
            ...around,
            ...ink,
            ...(align === undefined ? {} : { textAlign: align }),
          },
        },
        React.createElement(Flow, null, children),
      ),
    )
  }
  return Cell
}

export const HeadCell = cell(true)
export const DataCell = cell(false)

/** The blocks of a passage that keep its gap after them. */
const BLOCKS = new Set<unknown>([Paragraph, OrderedList, BulletList, Pre, Table, Quote])

/** Words in italics, as a browser sets `em` and `i`. */
export const Emphasis = ({ children }: Props) =>
  React.createElement(
    proseInk.Provider,
    { value: { fontStyle: 'italic' } },
    React.createElement(Span, null, children),
  )
