import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/** Where one character of an element's own text is drawn. */
const drawn = (node: Node, at: number): DOMRect => {
  const range = document.createRange()
  range.setStart(node, at)
  range.setEnd(node, at + 1)
  return range.getBoundingClientRect()
}

/** An option in a right-to-left region ten rems wide. */
const option = async (inside: string): Promise<{ label: DOMRect; row: HTMLElement }> => {
  const region = (await mount(
    `<div dir="rtl" style="inline-size: 10rem">${inside}</div>`,
  )) as HTMLElement
  const row = region.querySelector('helix-option') as HTMLElement
  await (row as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete
  return { label: (part(row, 'label') as HTMLElement).getBoundingClientRect(), row }
}

/* The test DOM lays nothing out, so where a letter lands is a browser's to say. */
const laidOut = hasLayout() ? test : test.skip

describe('an option in a right-to-left page', () => {
  laidOut('keeps the slash of a Latin command in front, at the start of the row', async () => {
    const { label, row } = await option('<helix-option value="c">/compact</helix-option>')
    const words = row.firstChild as Text
    const slash = drawn(words, 0)
    const last = drawn(words, words.length - 1)
    expect(slash.left).toBeLessThan(last.left)
    expect(Math.abs(last.right - label.right)).toBeLessThan(1)
  })

  laidOut('keeps the start of a long Latin caption', async () => {
    const { label, row } = await option(
      `<helix-option value="c">/compact<span slot="description">Shortens the conversation and keeps the parts that matter</span></helix-option>`,
    )
    const first = drawn(row.querySelector('span')?.firstChild as Text, 0)
    expect(first.left).toBeGreaterThanOrEqual(label.left - 1)
    expect(first.right).toBeLessThan(label.right)
  })

  laidOut('and draws Arabic words as it did', async () => {
    const { label, row } = await option('<helix-option value="n">محادثة جديدة</helix-option>')
    const words = row.firstChild as Text
    expect(Math.abs(drawn(words, 0).right - label.right)).toBeLessThan(2)
    expect(drawn(words, words.length - 1).left).toBeLessThan(drawn(words, 0).left)
  })
})
