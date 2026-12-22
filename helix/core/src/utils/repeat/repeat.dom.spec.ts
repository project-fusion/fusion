import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

/* Imported after `registerDom()`, so Lit reads happy-dom's document. */
let html: typeof import('lit').html
let nothing: typeof import('lit').nothing
let render: typeof import('lit').render
let repeat: typeof import('./repeat.js').repeat

beforeAll(async () => {
  registerDom()
  ;({ html, nothing, render } = await import('lit'))
  ;({ repeat } = await import('./repeat.js'))
})

/** A list drawn in a box, which `draw` draws again with other items. */
const list = (): { box: HTMLElement; draw: (items: readonly string[]) => string } => {
  const box = document.createElement('div')
  return {
    box,
    draw: (items) => {
      render(
        html`${repeat(
          items,
          (item) => item,
          (item, index) => html`<i data-at=${index}>${item}</i>`,
        )}`,
        box,
      )
      return box.textContent ?? ''
    },
  }
}

/** Every comment in a tree, which is where Lit marks its parts. */
const comments = (root: Node): number =>
  [...root.childNodes].reduce(
    (count, node) => count + (node.nodeType === Node.COMMENT_NODE ? 1 : comments(node)),
    0,
  )

describe('repeat', () => {
  test('an item taken out leaves no marker behind', () => {
    const { box, draw } = list()
    draw([])
    const empty = comments(box)
    draw(['a', 'b', 'c'])
    const full = comments(box)
    for (let time = 0; time < 3; time += 1) {
      draw([])
      expect(comments(box)).toBe(empty)
      draw(['a', 'b', 'c'])
      expect(comments(box)).toBe(full)
    }
  })

  test('a window that moves down a list holds as many markers as when it began', () => {
    const { box, draw } = list()
    draw(['a', 'b', 'c'])
    const before = comments(box)
    draw(['b', 'c', 'd'])
    draw(['x', 'y', 'z'])
    draw(['z', 'q', 'x'])
    expect(comments(box)).toBe(before)
  })

  test('draws every order asked for, and an item keeps its element wherever it goes', () => {
    const { box, draw } = list()
    const orders = ['abcdef', 'fedcba', 'bdf', 'xbydzf', 'fzx', 'abcxyz', '', 'cab', 'bca', 'dcbae']
    let held = new Map<string, Element>()
    for (const order of orders) {
      expect(draw([...order])).toBe(order)
      const next = new Map([...box.children].map((item) => [item.textContent ?? '', item]))
      for (const [item, element] of next) {
        if (held.has(item)) {
          expect(element).toBe(held.get(item) as Element)
        }
      }
      expect([...box.children].map((item) => item.getAttribute('data-at'))).toEqual(
        [...order].map((_item, index) => String(index)),
      )
      held = next
    }
  })

  test('an item that drew nothing, or a list, goes and comes back whole', () => {
    const box = document.createElement('div')
    const draw = (items: readonly number[]): void => {
      render(
        html`${repeat(
          items,
          (item) => item,
          (item) => (item === 0 ? nothing : [item, html`<b>${item}</b>`]),
        )}`,
        box,
      )
    }
    draw([0, 1, 2])
    const before = comments(box)
    draw([2])
    expect(box.textContent).toBe('22')
    draw([0, 1, 2])
    expect(box.textContent).toBe('1122')
    expect(comments(box)).toBe(before)
  })

  test('refuses a place that is not between tags', () => {
    expect(() =>
      render(
        html`<p title=${repeat(['a'], (item) => item, String)}></p>`,
        document.createElement('div'),
      ),
    ).toThrow('text expressions')
  })
})
