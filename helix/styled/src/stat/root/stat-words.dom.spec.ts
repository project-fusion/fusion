import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, hasState, mount, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* Only a browser lays out. */
const run = hasLayout() ? test : (): void => {}

const stat = async (figure: string): Promise<HTMLElement> => {
  const host = await mount(
    `<helix-stat style="inline-size: 12rem">${figure}<span slot="label">Median warning lead</span></helix-stat>`,
  )
  await settle(host)
  return host
}

describe('a figure in words', () => {
  test('is told from a number and from a figure that holds an element', async () => {
    expect(hasState(await stat('19 min'), 'words')).toBe(true)
    expect(hasState(await stat('98.6%'), 'words')).toBe(false)
    expect(hasState(await stat('<b>19</b> min'), 'words')).toBe(false)
  })

  /* WebKit set it on a line as tall as the text around the stat, where it stood
     over its own label. */
  run('stands on a line as tall as a number does, clear of its label', async () => {
    const number = (await stat('98.6%')).getBoundingClientRect().height
    const words = await stat('19 min')
    expect(words.getBoundingClientRect().height).toBeCloseTo(number, 0)

    const text = document.createRange()
    text.selectNode(words.firstChild as Node)
    const label = words.querySelector('[slot="label"]') as HTMLElement
    expect(text.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      label.getBoundingClientRect().bottom,
    )
  })
})
