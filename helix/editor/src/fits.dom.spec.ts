import { expect, test } from 'bun:test'
import type {
  EditorFormats as FrameFormats,
  EditorToolGroup as FrameGroup,
  EditorTool as FrameTool,
  HelixHeadlessEditor,
} from '@fusion.dev/helix-headless/editor'
import type { FindQuery, FindResult } from '@fusion.dev/helix-headless/find'
import type { EditorView } from 'prosemirror-view'
import type { EditorFindQuery, EditorFindResult } from './find/find.js'
import type { EditorFormats, EditorTool, TOOL_GROUPS } from './tools/tools.js'

/** The connector, by type only: loading it here would evaluate ProseMirror's view before a spec registers the DOM. */
type Connector = typeof import('./index.js')

/* This package names the frame's tools and what the toolbar shows in types of
   its own, so it depends on no tier. These lines hold them to the headless
   tier's: a tool added on one side and not the other fails the typecheck
   here rather than at a page. */
const tools = (one: EditorTool, other: FrameTool): [FrameTool, EditorTool] => [one, other]
const formats = (one: EditorFormats, other: FrameFormats): [FrameFormats, EditorFormats] => [
  one,
  other,
]

/* The groups `tools` names, on the frame and on `editorPlugins`. The frame's
   `find` is a button and allows nothing in the document. */
type Group = keyof typeof TOOL_GROUPS
const groups = (one: Group, other: Exclude<FrameGroup, 'find'>): [FrameGroup, Group] => [one, other]

/* The find bar's query and result, which the connector names for itself too. */
const queries = (one: EditorFindQuery, other: FindQuery): [FindQuery, EditorFindQuery] => [
  one,
  other,
]
const results = (one: EditorFindResult, other: FindResult): [FindResult, EditorFindResult] => [
  one,
  other,
]

/* And the frame itself is what `connectEditor` takes. */
const fits = (connector: Connector) => (frame: HelixHeadlessEditor, view: EditorView) =>
  connector.connectEditor(frame, view)

test('the connector and the frame name the same tools, formats, and searches', () => {
  expect([
    typeof tools,
    typeof groups,
    typeof formats,
    typeof queries,
    typeof results,
    typeof fits,
  ]).toEqual(['function', 'function', 'function', 'function', 'function', 'function'])
})
