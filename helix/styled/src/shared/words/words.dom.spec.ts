import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../menu/index.js')
  await import('../../option/index.js')
  await import('../../select/index.js')
})

type Updating = HTMLElement & { updateComplete: Promise<unknown> }

/** Where one character of a text is drawn. */
const drawn = (words: Node, at: number): DOMRect => {
  const range = document.createRange()
  range.setStart(words, at)
  range.setEnd(words, at + 1)
  return range.getBoundingClientRect()
}

const settled = async (html: string, tag: string, dir = 'rtl'): Promise<Updating> => {
  const region = await mount(`<div dir="${dir}" style="inline-size: 20rem">${html}</div>`)
  const element = region.querySelector(tag) as Updating
  await element.updateComplete
  await new Promise(requestAnimationFrame)
  await element.updateComplete
  return element
}

/** The text an element draws, whether slotted or its own. */
const wordsOf = (root: Node): Text => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    if (walker.currentNode.textContent?.trim()) {
      return walker.currentNode as Text
    }
  }
  throw new Error('no words')
}

const MENU =
  '<helix-menu label="Commands" open><button slot="trigger">Commands</button><helix-menu-item>/compact<span slot="description">Shortens the conversation.</span></helix-menu-item></helix-menu>'
const SELECT =
  '<helix-select label="Command" value="c"><helix-option value="c">/compact</helix-option></helix-select>'

/* The test DOM lays nothing out, so where a letter lands is a browser's to say. */
const laidOut = hasLayout() ? test : test.skip

describe('Latin words in a right-to-left page', () => {
  laidOut('a menu item keeps the slash in front, at the start of the row', async () => {
    const item = await settled(MENU, 'helix-menu-item')
    const words = item.firstChild as Text
    const label = item.shadowRoot?.querySelector('slot:not([name])') as HTMLElement
    const box = label.getBoundingClientRect()
    expect(drawn(words, 0).left).toBeLessThan(drawn(words, words.length - 1).left)
    expect(Math.abs(drawn(words, words.length - 1).right - box.right)).toBeLessThan(1)
  })

  laidOut('and the line under it keeps its period at the end', async () => {
    const item = await settled(MENU, 'helix-menu-item')
    const words = item.querySelector('span')?.firstChild as Text
    expect(drawn(words, words.length - 1).left).toBeGreaterThan(drawn(words, 0).left)
  })

  laidOut('a select draws its value at the start of the field', async () => {
    const select = await settled(SELECT, 'helix-select')
    const value = part(select, 'value') as HTMLElement
    const words = wordsOf(value)
    expect(drawn(words, 0).left).toBeLessThan(drawn(words, words.length - 1).left)
    const end = drawn(words, words.length - 1).right
    expect(Math.abs(end - value.getBoundingClientRect().right)).toBeLessThan(1)
  })
})

describe('Arabic words in a left-to-right page', () => {
  laidOut('a select draws its value at the start of the field', async () => {
    const select = await settled(SELECT.replace('/compact', 'محادثة'), 'helix-select', 'ltr')
    const value = part(select, 'value') as HTMLElement
    const words = wordsOf(value)
    const start = drawn(words, words.length - 1).left
    expect(Math.abs(start - value.getBoundingClientRect().left)).toBeLessThan(2)
  })
})
