/**
 * What a Markdown document is read into: its blocks, their inline marks, and
 * the elements it draws, for the web element and a phone to draw from.
 */
export type { MarkdownAlertKind, MarkdownAlign, MarkdownBlock, MarkdownItem } from './blocks.js'
export { type InlineOptions, type MarkdownInline, parseInline } from './inline.js'
export { type MarkdownRead, MarkdownStream, visibleText } from './stream.js'
export {
  blockNode,
  type MarkdownElement,
  type MarkdownFilled,
  type MarkdownNode,
  type MarkdownOptions,
  type MarkdownTags,
  markdownNodes,
  markdownToHtml,
  nodeHtml,
  safeUrl,
  withDefaults,
  wordsOf as markdownWords,
} from './tree.js'
