import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

let autofocusTarget: (root: HTMLElement) => Promise<HTMLElement | null>
let deepContains: (root: Node, node: Node | null) => boolean

beforeAll(async () => {
  registerDom()
  ;({ autofocusTarget, deepContains } = await import('./focusable-elements.js'))
})

/** A host with a shadow root holding one button, the shape every control has. */
const control = (): { host: HTMLElement; inner: HTMLElement } => {
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  const inner = document.createElement('button')
  root.append(inner)
  return { host, inner }
}

describe('deepContains', () => {
  test('finds a node in the light DOM, the way `contains` already did', () => {
    const box = document.createElement('div')
    const child = document.createElement('span')
    box.append(child)
    expect(deepContains(box, child)).toBe(true)
  })

  test('finds a node inside a shadow root, which is the whole reason it exists', () => {
    /* `contains` walks `parentNode`, which is null at a shadow boundary, so
       `container.contains(deepActiveElement())` answers false for every focused
       control in every dialog. */
    const box = document.createElement('div')
    const { host, inner } = control()
    box.append(host)
    expect(box.contains(inner)).toBe(false)
    expect(deepContains(box, inner)).toBe(true)
  })

  test('crosses more than one boundary, since components nest', () => {
    const box = document.createElement('div')
    const outer = control()
    const inner = control()
    outer.inner.append(inner.host)
    box.append(outer.host)
    expect(deepContains(box, inner.inner)).toBe(true)
  })

  test('is the element itself, so an item that is focused counts as holding it', () => {
    const box = document.createElement('div')
    expect(deepContains(box, box)).toBe(true)
  })

  test('says no to a sibling, rather than yes to everything', () => {
    const box = document.createElement('div')
    const other = document.createElement('div')
    const { host, inner } = control()
    other.append(host)
    expect(deepContains(box, inner)).toBe(false)
  })

  test('says no to null, which is what an unfocused document reports', () => {
    expect(deepContains(document.createElement('div'), null)).toBe(false)
  })
})

describe('a press on a control of the item its own', () => {
  /** A row holding a link and some text, clicked on the given node. */
  const pressOn = async (pick: (row: HTMLElement) => Element) => {
    const { pressedOwnControl } = await import('./focusable-elements.js')
    const row = document.createElement('div')
    row.tabIndex = 0
    row.innerHTML =
      '<span>Plain <b>text</b></span><a href="#x"><em>Link</em></a><summary>More</summary>'
    document.body.replaceChildren(row)
    let answer: boolean | undefined
    row.addEventListener('click', (event) => {
      answer = pressedOwnControl(event, row)
    })
    pick(row).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    return answer
  }

  test('inside a link, a summary or a control, the press belongs to that control', async () => {
    expect(await pressOn((row) => row.querySelector('em') as Element)).toBe(true)
    expect(await pressOn((row) => row.querySelector('summary') as Element)).toBe(true)
  })

  test('on plain content, or on the row itself though it is a tabindex stop, the press belongs to the row', async () => {
    expect(await pressOn((row) => row.querySelector('b') as Element)).toBe(false)
    expect(await pressOn((row) => row)).toBe(false)
  })

  test('a control inside a component counts through the composed path', async () => {
    const { pressedOwnControl } = await import('./focusable-elements.js')
    const row = document.createElement('div')
    const host = document.createElement('span')
    row.append(host)
    document.body.replaceChildren(row)
    const button = document.createElement('button')
    host.attachShadow({ mode: 'open' }).append(button)
    let answer: boolean | undefined
    row.addEventListener('click', (event) => {
      answer = pressedOwnControl(event, row)
    })
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(answer).toBe(true)
  })

  test('a narrower selector from the caller is read in place of the default', async () => {
    const { pressedOwnControl } = await import('./focusable-elements.js')
    const row = document.createElement('div')
    row.innerHTML = '<span tabindex="0">Stop</span>'
    document.body.replaceChildren(row)
    const answers: boolean[] = []
    row.addEventListener('click', (event) => {
      answers.push(pressedOwnControl(event, row), pressedOwnControl(event, row, 'a[href], button'))
    })
    row.querySelector('span')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(answers).toEqual([true, false])
  })
})

describe('autofocusTarget', () => {
  test('is the element marked `autofocus`, however deep, once it has rendered', async () => {
    const root = document.createElement('div')
    const group = document.createElement('div')
    let rendered = false
    const marked = Object.assign(document.createElement('div'), {
      updateComplete: Promise.resolve().then(() => {
        rendered = true
      }),
    })
    marked.setAttribute('autofocus', '')
    group.append(document.createElement('button'), marked)
    root.append(group)
    expect(await autofocusTarget(root)).toBe(marked)
    expect(rendered).toBe(true)
  })

  test("is null where nothing is marked, so the browser's own choice stands", async () => {
    const root = document.createElement('div')
    root.append(document.createElement('button'))
    expect(await autofocusTarget(root)).toBeNull()
  })
})
