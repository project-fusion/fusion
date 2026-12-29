import { Fragment, type Node, Slice } from 'prosemirror-model'
import { PluginKey, type Transaction } from 'prosemirror-state'
import { ReplaceStep } from 'prosemirror-transform'
import type { EditorView } from 'prosemirror-view'

/**
 * The key `replaceDocument` marks its transaction with, so a
 * `dispatchTransaction` tells it from the person's own edit:
 * `tr.getMeta(replaceDocumentKey)` is `true`.
 */
export const replaceDocumentKey = new PluginKey('helix-replace-document')

/** What a block says, without the ids, which a document read from Markdown does not have. */
const words = (node: Node): string =>
  JSON.stringify(node.toJSON(), (key, value) => (key === 'id' ? undefined : value))

const childrenOf = (node: Node): Node[] => Array.from(node.children)

/** The longest run of blocks both have, in order, as pairs of places. */
const kept = (before: readonly string[], after: readonly string[]): Array<[number, number]> => {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) {
    head += 1
  }
  let tail = 0
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1
  }
  const rows = before.length - head - tail
  const columns = after.length - head - tail
  const width = columns + 1
  const longest = new Uint32Array((rows + 1) * width)
  const at = (row: number, column: number): number => longest[row * width + column] ?? 0
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      longest[row * width + column] =
        before[head + row] === after[head + column]
          ? at(row + 1, column + 1) + 1
          : Math.max(at(row + 1, column), at(row, column + 1))
    }
  }
  const pairs: Array<[number, number]> = []
  for (let one = 0; one < head; one += 1) {
    pairs.push([one, one])
  }
  let row = 0
  let column = 0
  while (row < rows && column < columns) {
    if (before[head + row] === after[head + column]) {
      pairs.push([head + row, head + column])
      row += 1
      column += 1
    } else if (at(row + 1, column) >= at(row, column + 1)) {
      row += 1
    } else {
      column += 1
    }
  }
  for (let one = tail; one > 0; one -= 1) {
    pairs.push([before.length - one, after.length - one])
  }
  return pairs
}

const put = (tr: Transaction, from: number, to: number, content: Fragment): void => {
  if (from !== to || content.size > 0) {
    tr.step(new ReplaceStep(from, to, new Slice(content, 0, 0)))
  }
}

/** Changes the one stretch of a text block that differs. `start` is where its content starts. */
const changeText = (tr: Transaction, before: Node, after: Node, start: number): void => {
  const from = before.content.findDiffStart(after.content)
  const ends = before.content.findDiffEnd(after.content)
  if (from === null || !ends) {
    return
  }
  /* The same letter on both sides of the change is counted from each end. */
  const overlap = Math.max(0, from - Math.min(ends.a, ends.b))
  put(tr, start + from, start + ends.a + overlap, after.content.cut(from, ends.b + overlap))
}

/** Makes one block into another, at `pos`, by the smallest change that does. */
const changeBlock = (tr: Transaction, before: Node, after: Node, pos: number): void => {
  if (before.eq(after)) {
    return
  }
  const fits =
    before.type === after.type ||
    (before.isTextblock && after.isTextblock && after.type.validContent(before.content))
  if (!fits) {
    put(tr, pos, pos + before.nodeSize, Fragment.from(after))
    return
  }
  /* A block read from Markdown has no id, so it keeps the one it had. */
  const attrs =
    'id' in after.attrs && after.attrs.id === null
      ? { ...after.attrs, id: before.attrs.id ?? null }
      : after.attrs
  if (!before.hasMarkup(after.type, attrs, after.marks)) {
    tr.setNodeMarkup(pos, after.type, attrs, after.marks)
  }
  if (after.isTextblock) {
    changeText(tr, before, after, pos + 1)
  } else if (!after.isLeaf) {
    changeBlocks(tr, before, after, pos + 1)
  }
}

/**
 * Makes one node's blocks into another's, `start` being where they start.
 * Worked from the last block to the first, so a change never moves a block
 * still to be changed.
 */
const changeBlocks = (tr: Transaction, before: Node, after: Node, start: number): void => {
  const old = childrenOf(before)
  const next = childrenOf(after)
  const places = [start]
  for (const child of old) {
    places.push((places.at(-1) ?? start) + child.nodeSize)
  }
  const change = (from: number, to: number): void => {
    const [one, other] = [old[from], next[to]]
    if (one && other) {
      changeBlock(tr, one, other, places[from] ?? start)
    }
  }
  let [oldEnd, nextEnd] = [old.length, next.length]
  for (const [from, to] of [
    [-1, -1] as const,
    ...kept(old.map(words), next.map(words)),
  ].reverse()) {
    /* Between two blocks both have, each block becomes the one in its place,
       and what is left over is added or taken away in one step. */
    const shared = Math.min(oldEnd - from, nextEnd - to) - 1
    const rest = next.slice(to + 1 + shared, nextEnd)
    put(tr, places[from + 1 + shared] ?? start, places[oldEnd] ?? start, Fragment.from(rest))
    for (let one = shared; one > 0; one -= 1) {
      change(from + one, to + one)
    }
    change(from, to)
    oldEnd = from
    nextEnd = to
  }
}

/**
 * Gives the view a new document, such as a value changed somewhere else,
 * without losing the reader's place.
 *
 * **Only what differs is changed**, so a selection in a block that did not
 * change stays where it is, and one in a block that did moves with the text
 * around it. A block of `doc` that has no id keeps the id of the block it
 * takes the place of.
 *
 * **It is not the person's edit.** It stays out of the undo history, where
 * their own edits can still be undone, and its transaction carries
 * `replaceDocumentKey`.
 *
 * Returns whether the view now shows `doc`. **It does nothing and returns
 * `false` while an input method is composing a word**, which a change to the
 * document would break off, and once the view is destroyed. Call it again
 * after `compositionend`, with the newest document.
 *
 * `doc` has to be of the view's own schema.
 */
export const replaceDocument = (view: EditorView, doc: Node): boolean => {
  if (view.isDestroyed || view.composing) {
    return false
  }
  const { state } = view
  if (doc.type !== state.doc.type) {
    throw new Error(
      'replaceDocument: the document is of another schema. Make it with view.state.schema.',
    )
  }
  let tr = state.tr
  try {
    changeBlocks(tr, state.doc, doc, 0)
  } catch {
    /* A schema of the page's own can ask for blocks in an order that no
       single change keeps, so all of them are changed at once. */
    tr = state.tr
    put(tr, 0, state.doc.content.size, doc.content)
  }
  if (tr.docChanged) {
    /* Bold turned on for the next letter, which a change would turn off. */
    if (state.storedMarks) {
      tr.setStoredMarks(state.storedMarks)
    }
    view.dispatch(tr.setMeta('addToHistory', false).setMeta(replaceDocumentKey, true))
  }
  return true
}
