import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { Node, Schema } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'

let api: typeof import('../index.js')
let history: typeof import('prosemirror-history')
let model: typeof import('prosemirror-model')
let pm: typeof import('prosemirror-state')
let View: typeof import('prosemirror-view').EditorView

beforeAll(async () => {
  registerDom()
  api = await import('../index.js')
  history = await import('prosemirror-history')
  model = await import('prosemirror-model')
  pm = await import('prosemirror-state')
  ;({ EditorView: View } = await import('prosemirror-view'))
})

const views: EditorView[] = []
afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy()
  }
  document.body.innerHTML = ''
})

const read = (schema: Schema, html: string): Node => {
  const place = document.createElement('div')
  place.innerHTML = html
  return model.DOMParser.fromSchema(schema).parse(place)
}

const editor = async (html: string): Promise<{ seen: Transaction[]; view: EditorView }> => {
  const place = document.createElement('div')
  document.body.append(place)
  const schema = api.editorSchema()
  const seen: Transaction[] = []
  const view: EditorView = new View(
    { mount: place },
    {
      dispatchTransaction: (tr) => {
        seen.push(tr)
        view.updateState(view.state.apply(tr))
      },
      state: pm.EditorState.create({ doc: read(schema, html), plugins: api.editorPlugins(schema) }),
    },
  )
  views.push(view)
  /* The first ids are given a microtask after the view is made. */
  await Promise.resolve()
  seen.length = 0
  return { seen, view }
}

/** Where a piece of text starts in the document. */
const find = (doc: Node, text: string): number => {
  let at = -1
  doc.descendants((node, pos) => {
    const index = node.isText ? (node.text ?? '').indexOf(text) : -1
    if (at < 0 && index >= 0) {
      at = pos + index
    }
  })
  return at
}

const caret = (view: EditorView, before: string): void =>
  view.dispatch(
    view.state.tr.setSelection(
      pm.TextSelection.create(view.state.doc, find(view.state.doc, before)),
    ),
  )

/** The text after the caret, in its own block. */
const after = (view: EditorView): string => {
  const { $from } = view.state.selection
  return $from.parent.textBetween($from.parentOffset, $from.parent.content.size)
}

const plain = (doc: Node): string =>
  JSON.stringify(doc.toJSON(), (key, value) => (key === 'id' ? undefined : value))

const ids = (doc: Node): unknown[] => Array.from(doc.children, (child) => child.attrs.id)

describe('replaceDocument', () => {
  test('keeps the selection in a block that did not change, with others changed on both sides', async () => {
    const { view } = await editor('<p>one</p><p>two</p><p>three</p><p>four</p>')
    caret(view, 'ree')
    const before = ids(view.state.doc)
    const next = read(view.state.schema, '<h2>new</h2><p>1</p><p>2</p><p>three</p><p>4</p><p>5</p>')
    expect(api.replaceDocument(view, next)).toBe(true)
    expect(plain(view.state.doc)).toBe(plain(next))
    expect(after(view)).toBe('ree')
    expect(ids(view.state.doc)[3]).toBe(before[2])
    expect(new Set(ids(view.state.doc)).size).toBe(6)
  })

  test('moves the selection with the text around it in a block that did change', async () => {
    const { view } = await editor('<p>The cat sat</p>')
    caret(view, 'sat')
    api.replaceDocument(view, read(view.state.schema, '<p>The big cat sat</p>'))
    expect(after(view)).toBe('sat')
    api.replaceDocument(view, read(view.state.schema, '<h2>The big cat sat</h2>'))
    expect(after(view)).toBe('sat')
    expect(view.state.doc.firstChild?.type.name).toBe('heading')
  })

  test('keeps the selection in a list item with the items around it changed', async () => {
    const { view } = await editor('<ul><li><p>a</p></li><li><p>keep</p></li><li><p>c</p></li></ul>')
    caret(view, 'ep')
    const next = read(
      view.state.schema,
      '<ul><li><p>A1</p></li><li><p>A2</p></li><li><p>keep</p></li><li><p>C</p></li></ul>',
    )
    api.replaceDocument(view, next)
    expect(plain(view.state.doc)).toBe(plain(next))
    expect(after(view)).toBe('ep')
  })

  test('is not an edit of the person: marked, and out of undo, where their own stays', async () => {
    const { seen, view } = await editor('<p>one</p><p>two</p>')
    caret(view, 'two')
    view.dispatch(view.state.tr.insertText('X'))
    seen.length = 0
    api.replaceDocument(view, read(view.state.schema, '<p>ONE</p><p>Xtwo</p><p>new</p>'))
    expect(seen.map((tr) => tr.getMeta(api.replaceDocumentKey))).toEqual([true])
    history.undo(view.state, view.dispatch)
    expect(view.state.doc.textBetween(0, view.state.doc.content.size, '|')).toBe('ONE|two|new')
    expect(history.undo(view.state)).toBe(false)
    expect(seen.at(-1)?.getMeta(api.replaceDocumentKey)).toBeUndefined()
  })

  test('changes nothing where the document is the same, and says it is shown', async () => {
    const { seen, view } = await editor('<h2>a</h2><p>b</p><hr>')
    expect(api.replaceDocument(view, read(view.state.schema, '<h2>a</h2><p>b</p><hr>'))).toBe(true)
    expect(seen).toEqual([])
  })

  test('does nothing while a word is composed, says so, and works after', async () => {
    const { seen, view } = await editor('<p>one</p>')
    let composing = true
    Object.defineProperty(view, 'composing', { get: () => composing })
    const next = read(view.state.schema, '<p>two</p>')
    expect(api.replaceDocument(view, next)).toBe(false)
    expect(seen).toEqual([])
    composing = false
    expect(api.replaceDocument(view, next)).toBe(true)
    expect(view.state.doc.textContent).toBe('two')
  })

  test('keeps Bold turned on for the next letter', async () => {
    const { view } = await editor('<p>one</p><p>two</p>')
    const strong = view.state.schema.marks.strong
    if (strong) {
      view.dispatch(view.state.tr.addStoredMark(strong.create()))
    }
    api.replaceDocument(view, read(view.state.schema, '<p>one</p><p>2</p>'))
    expect(view.state.storedMarks?.map((mark) => mark.type.name)).toEqual(['strong'])
  })

  test('refuses a document of another schema', async () => {
    const { view } = await editor('<p>one</p>')
    expect(() => api.replaceDocument(view, read(api.editorSchema(), '<p>two</p>'))).toThrow(
      'another schema',
    )
  })

  test('gives any document for any other, and one the schema allows', async () => {
    let seed = 7
    const pick = (count: number): number => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed % count
    }
    const text = (): string =>
      ['a', 'ab', 'aa b', '<strong>a</strong>b', '', 'a<br>b', '<em>b</em>'][pick(7)] ?? ''
    const block = (depth: number): string => {
      const kind = pick(depth > 1 ? 4 : 7)
      const inside = (): string =>
        Array.from({ length: 1 + pick(3) }, () => block(depth + 1)).join('')
      const items = (): string =>
        Array.from(
          { length: 1 + pick(3) },
          () => `<li><p>${text()}</p>${pick(2) ? block(depth + 1) : ''}</li>`,
        ).join('')
      const kinds: Array<() => string> = [
        () => `<p>${text()}</p>`,
        () => `<h${1 + pick(3)}>${text()}</h2>`,
        () => '<pre><code>a\nb</code></pre>',
        () => '<hr>',
        () => `<blockquote>${inside()}</blockquote>`,
        () => `<ul>${items()}</ul>`,
        () => `<ol>${items()}</ol>`,
      ]
      return kinds[kind]?.() ?? ''
    }
    const { view } = await editor('<p>start</p>')
    for (let round = 0; round < 300; round += 1) {
      const next = read(
        view.state.schema,
        Array.from({ length: 1 + pick(6) }, () => block(0)).join(''),
      )
      api.replaceDocument(view, next)
      expect(plain(view.state.doc)).toBe(plain(next))
      view.state.doc.check()
    }
  })
})
