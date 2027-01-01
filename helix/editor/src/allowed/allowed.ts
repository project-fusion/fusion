import {
  Fragment,
  type Mark,
  type Node,
  type NodeType,
  type Schema,
  Slice,
} from 'prosemirror-model'
import { Plugin } from 'prosemirror-state'
import { type EditorTool, TOOL_GROUPS } from '../tools/tools.js'

/** The tools a list of groups and single tools allows, or every tool where there is no list. Undo and redo are always allowed. */
export const allowedTools = (groups: string | undefined): ReadonlySet<EditorTool> => {
  const named = groups?.split(/\s+/)
  return new Set(
    Object.entries(TOOL_GROUPS).flatMap(([group, tools]) =>
      !named || group === 'history' || named.includes(group)
        ? tools
        : tools.filter((tool) => named.includes(tool)),
    ),
  )
}

/** The tool that makes a heading. The toolbar has three, and a deeper heading goes with the third. */
export const headingTool = (level: number): EditorTool =>
  level <= 1 ? 'heading-1' : level === 2 ? 'heading-2' : 'heading-3'

/** The tool that makes each mark and block, by its name in the schema. A name not here has no tool, and is always allowed. */
const MARK_TOOLS: Record<string, EditorTool> = {
  code: 'code',
  em: 'italic',
  link: 'link',
  strike: 'strike',
  strong: 'bold',
}
const BLOCK_TOOLS: Record<string, EditorTool> = {
  blockquote: 'quote',
  bullet_list: 'bullet-list',
  code_block: 'code-block',
  ordered_list: 'ordered-list',
}

/** The browser's own formatting, from its menus and a phone's, which no key of the editor's covers. */
const INPUT_TOOLS: Record<string, EditorTool> = {
  formatBold: 'bold',
  formatItalic: 'italic',
  formatStrikeThrough: 'strike',
}

/** Some of a slice's content, and how deep it is open at each end. */
interface Part {
  end: number
  nodes: Node[]
  start: number
}

/**
 * A slice with only what `tools` allows: a mark that is not allowed is taken
 * off, a heading or a code block becomes paragraphs, and a quote or a list is
 * replaced by the blocks inside it. Every word stays.
 */
export const allowedSlice = (
  slice: Slice,
  schema: Schema,
  tools: ReadonlySet<EditorTool>,
): Slice => {
  const has = (tool: EditorTool | undefined): boolean => !tool || tools.has(tool)
  const markAllowed = (mark: Mark): boolean => has(MARK_TOOLS[mark.type.name])
  /** Whether a block stays. A list's item goes with its list. */
  const blockAllowed = (node: Node, listGone: boolean): boolean =>
    node.type.name === 'list_item'
      ? !listGone && (tools.has('bullet-list') || tools.has('ordered-list'))
      : has(
          node.type.name === 'heading'
            ? headingTool(node.attrs.level)
            : BLOCK_TOOLS[node.type.name],
        )

  /** A text block as paragraphs: one for a heading, and one for each line of code. */
  const paragraphs = (node: Node, type: NodeType, content: Fragment): Node[] => {
    if (!node.type.spec.code) {
      return [type.create({ id: node.attrs.id }, content)]
    }
    const lines = node.textContent.split(/\n+/).filter(Boolean)
    return lines.length > 0
      ? lines.map((line, at) =>
          type.create({ id: at === 0 ? node.attrs.id : null }, schema.text(line)),
        )
      : [type.create({ id: node.attrs.id })]
  }

  const part = (content: Fragment, start: number, end: number, listGone = false): Part => {
    const out: Part = { end: 0, nodes: [], start: 0 }
    content.forEach((child, _offset, index) => {
      const node = child.mark(child.marks.filter(markAllowed))
      const openStart = index === 0 ? start : 0
      const openEnd = index === content.childCount - 1 ? end : 0
      let made: Part = { end: openEnd, nodes: [node], start: openStart }
      if (!node.isLeaf) {
        const stays = blockAllowed(node, listGone)
        const inner = part(
          node.content,
          Math.max(0, openStart - 1),
          Math.max(0, openEnd - 1),
          !stays,
        )
        const inside = Fragment.from(inner.nodes)
        const paragraph = schema.nodes.paragraph
        if (stays) {
          /* A block of the page's own may take only what was just replaced in
             it, such as a heading. It gives way to its blocks then. */
          made =
            openStart || openEnd || node.type.validContent(inside)
              ? {
                  end: openEnd && inner.end + 1,
                  nodes: [node.copy(inside)],
                  start: openStart && inner.start + 1,
                }
              : inner
        } else if (!node.isTextblock) {
          made = inner
        } else if (paragraph) {
          made = { ...made, nodes: paragraphs(node, paragraph, inside) }
        }
      }
      if (index === 0) {
        out.start = made.start
      }
      out.end = made.end
      for (const one of made.nodes) {
        out.nodes.push(one)
      }
    })
    return out
  }

  const { end, nodes, start } = part(slice.content, slice.openStart, slice.openEnd)
  return new Slice(Fragment.from(nodes), start, end)
}

/**
 * Keeps what `tools` does not allow out of a paste, out of a drop from
 * elsewhere, and out of the browser's own formatting menus.
 *
 * Text dragged from one place in the document to another keeps what it has:
 * it was stored with it.
 */
export const keepAllowed = (schema: Schema, tools: ReadonlySet<EditorTool>): Plugin =>
  new Plugin({
    props: {
      handleDOMEvents: {
        beforeinput: (_view, event) => {
          const tool = INPUT_TOOLS[event.inputType]
          if (!tool || tools.has(tool)) {
            return false
          }
          event.preventDefault()
          return true
        },
      },
      transformPasted: (slice, view) =>
        view.dragging ? slice : allowedSlice(slice, schema, tools),
    },
  })
