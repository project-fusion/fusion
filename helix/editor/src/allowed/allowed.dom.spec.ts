import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { mostArguments } from '@fusion.dev/helix-testing/most-arguments'
import type { Node } from 'prosemirror-model'
import type { Plugin } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'

let api: typeof import('../index.js')
let model: typeof import('prosemirror-model')
let pm: typeof import('prosemirror-state')
let View: typeof import('prosemirror-view').EditorView

beforeAll(async () => {
  registerDom()
  api = await import('../index.js')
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

const editor = (html: string, tools?: string, more: Plugin[] = []): EditorView => {
  const place = document.createElement('div')
  place.innerHTML = html
  document.body.append(place)
  const schema = api.editorSchema()
  const view = new View(
    { mount: place },
    {
      state: pm.EditorState.create({
        doc: model.DOMParser.fromSchema(schema).parse(place),
        plugins: [...api.editorPlugins(schema, { tools }), ...more],
      }),
    },
  )
  views.push(view)
  return view
}

/** The document's HTML, without ids and directions. */
const html = (view: EditorView): string => {
  const out = document.createElement('div')
  out.append(
    model.DOMSerializer.fromSchema(view.state.schema).serializeFragment(view.state.doc.content),
  )
  return out.innerHTML.replace(/ (?:data-block-id|dir)="[^"]*"/g, '')
}

/* The keymap's Mod is Command on a Mac and Ctrl elsewhere, by the platform it reads. */
const MAC = () => /Mac|iP(hone|[oa]d)/.test(navigator.platform)

const press = (view: EditorView, key: string, more: KeyboardEventInit = {}): boolean => {
  const event = new KeyboardEvent('keydown', {
    ctrlKey: !MAC(),
    key,
    metaKey: MAC(),
    ...more,
  })
  return view.someProp('handleKeyDown', (handle) => handle(view, event)) ?? false
}

/** Types one letter as the browser reports it, which is what runs the Markdown rules. */
const type = (view: EditorView, text: string): void => {
  const { from, to } = view.state.selection
  if (
    !view.someProp('handleTextInput', (handle) => handle(view, from, to, text, () => view.state.tr))
  ) {
    view.dispatch(view.state.tr.insertText(text, from, to))
  }
}

const all = (view: EditorView): void =>
  view.dispatch(view.state.tr.setSelection(new pm.AllSelection(view.state.doc)))

const EVERYTHING =
  '<h2>Head <strong>bold</strong></h2><p><em>a</em> <s>b</s> <code>c</code> <a href="https://fusion.dev">d</a></p>' +
  '<ul><li><p>one</p><ol><li><p>two</p></li></ol></li></ul><blockquote><p>said</p></blockquote><pre><code>x\n\ny</code></pre><hr><p>end</p>'

describe('tools on editorPlugins', () => {
  test('with none given, allows everything', () => {
    const view = editor('<p></p>')
    all(view)
    view.pasteHTML(EVERYTHING)
    for (const tag of ['h2', 'strong', 'em', 's', 'code', 'a', 'ul', 'ol', 'blockquote', 'pre']) {
      expect(html(view)).toContain(`<${tag}`)
    }
  })

  test('a paste keeps the words and loses what is not allowed', () => {
    const view = editor('<p></p>', 'none')
    all(view)
    view.pasteHTML(EVERYTHING)
    expect(html(view)).toBe(
      '<p>Head bold</p><p>a b c d</p><p>one</p><p>two</p><p>said</p><p>x</p><p>y</p><hr><p>end</p>',
    )
    expect(() => view.state.doc.check()).not.toThrow()
  })

  test('a paste keeps each group that is named', () => {
    for (const [tools, has, lacks] of [
      ['marks', ['<strong', '<em', '<s>', '<code'], ['<h2', '<a ', '<ul', '<blockquote', '<pre']],
      ['link', ['<a '], ['<strong', '<h2', '<ul']],
      ['lists', ['<ul', '<ol'], ['<strong', '<h2', '<blockquote']],
      ['bold link', ['<strong', '<a '], ['<em', '<s>', '<code', '<h2', '<ul']],
      ['italic', ['<em'], ['<strong', '<a ']],
      ['heading-2', ['<h2'], ['<pre', '<ul']],
      ['heading-1', [], ['<h2', '<li']],
      ['ordered-list', ['<ol><li><p>two'], ['<ul']],
      ['bullet-list', ['<ul><li><p>one</p><p>two'], ['<ol']],
      ['block quote', ['<h2', '<pre', '<blockquote'], ['<strong', '<ul', '<a ']],
    ] as const) {
      const view = editor('<p></p>', tools)
      all(view)
      view.pasteHTML(EVERYTHING)
      for (const one of has) {
        expect(html(view)).toContain(one)
      }
      for (const one of lacks) {
        expect(html(view)).not.toContain(one)
      }
      expect(() => view.state.doc.check()).not.toThrow()
    }
  })

  test('a pasted phrase joins the line it is pasted in', () => {
    const view = editor('<p>ab</p>', 'none')
    view.dispatch(view.state.tr.setSelection(pm.TextSelection.create(view.state.doc, 2)))
    view.pasteHTML('<ul><li><strong>X</strong></li></ul>')
    expect(html(view)).toBe('<p>aXb</p>')
  })

  test('a key and Markdown of a group not named do nothing, and undo stays', () => {
    const view = editor('<p>word</p>', 'none')
    all(view)
    for (const key of ['b', 'i', 'e']) {
      press(view, key)
    }
    press(view, '2', { altKey: true })
    expect(html(view)).toBe('<p>word</p>')

    view.dispatch(view.state.tr.setSelection(pm.TextSelection.create(view.state.doc, 1)))
    for (const letter of '# - ') {
      type(view, letter)
    }
    expect(html(view)).toBe('<p># - word</p>')
    expect(press(view, 'z')).toBe(true)
    expect(html(view)).toBe('<p>word</p>')
  })

  test('a key of a group that is named works', () => {
    const view = editor('<p>word</p>', 'marks')
    all(view)
    expect(press(view, 'b')).toBe(true)
    expect(html(view)).toBe('<p><strong>word</strong></p>')
  })

  test('a single tool is allowed without the rest of its group', () => {
    const view = editor('<p>word</p>', 'bold heading-2')
    all(view)
    press(view, 'i')
    expect(html(view)).toBe('<p>word</p>')
    press(view, 'b')
    expect(html(view)).toBe('<p><strong>word</strong></p>')

    for (const [typed, made] of [
      ['# ', '<p># word</p>'],
      ['## ', '<h2>word</h2>'],
      ['#### ', '<p>#### word</p>'],
    ] as const) {
      const one = editor('<p>word</p>', 'bold heading-2')
      one.dispatch(one.state.tr.setSelection(pm.TextSelection.create(one.state.doc, 1)))
      for (const letter of typed) {
        type(one, letter)
      }
      expect(html(one)).toBe(made)
    }
  })

  test("the browser's own Bold is refused, and allowed where marks are", () => {
    for (const [tools, refused] of [
      ['none', true],
      ['marks', false],
    ] as const) {
      const view = editor('<p>word</p>', tools)
      const event = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'formatBold',
      })
      view.dom.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(refused)
    }
  })

  test('stored text keeps what is not allowed, and so does what is typed in it', () => {
    const view = editor('<h2>A <strong>bold</strong> head</h2>', 'none')
    view.dispatch(view.state.tr.setSelection(pm.TextSelection.create(view.state.doc, 5)))
    type(view, 'X')
    expect(html(view)).toBe('<h2>A <strong>boXld</strong> head</h2>')
  })

  test('text dragged within the document keeps what it was stored with', () => {
    const view = editor('<p><strong>bold</strong></p>', 'none')
    const slice = view.state.doc.slice(1, 5)
    view.dragging = { move: true, slice }
    let moved = slice
    view.someProp('transformPasted', (change) => {
      moved = change(moved, view, false)
    })
    expect(moved.eq(slice)).toBe(true)
  })

  test("a plugin placed after these is given the paste after Helix's rule", () => {
    let seen = ''
    const view = editor('<p></p>', 'link', [
      new pm.Plugin({
        props: {
          transformPasted: (slice) => {
            seen = slice.content.toString()
            return slice
          },
        },
      }),
    ])
    view.pasteHTML('<p><strong>a</strong><a href="/b">b</a></p>')
    expect(seen).toContain('link("b")')
    expect(seen).not.toContain('strong')
  })
})

/* A list spread into one call throws past an engine's limit. */
test('a long quote is taken apart without passing its blocks as arguments', async () => {
  const { allowedSlice } = await import('./allowed.js')
  const schema = api.editorSchema()
  const { blockquote, paragraph } = schema.nodes
  const quote = blockquote?.create(
    null,
    Array.from({ length: 400 }, () => paragraph?.create(null, schema.text('a')) as Node),
  ) as Node
  let kept = 0
  const most = await mostArguments(() => {
    const slice = new model.Slice(model.Fragment.from(quote), 0, 0)
    kept = allowedSlice(slice, schema, new Set()).content.childCount
  })
  expect(kept).toBe(400)
  expect(most).toBeLessThan(100)
})
