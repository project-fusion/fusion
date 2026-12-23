import '@fusion.dev/helix-testing/dom/register'
import { afterEach, describe, expect, test } from 'bun:test'
import './button-root.js'
import '../../filter-input/chip/filter-chip.js'
import '../../tabs/tab/tab.js'
import '../../tag/root/tag-root.js'

/* Chrome 160 ends the page when an element is removed whose `<slot dir="auto">`
   holds a slot with words, so none of these leaves `auto` on such a slot. */

const passing = async (tag: string, words: string) => {
  const box = document.createElement('div')
  box.innerHTML = `<span slot="passed">${words}</span>`
  document.body.append(box)
  const root = box.attachShadow({ mode: 'open' })
  root.innerHTML = `<${tag}><slot name="passed"></slot></${tag}>`
  const element = root.querySelector(tag) as HTMLElement & { updateComplete: Promise<unknown> }
  await element.updateComplete
  const slot = [...(element.shadowRoot?.querySelectorAll<HTMLSlotElement>('slot[dir]') ?? [])].find(
    (one) => !one.name,
  ) as HTMLSlotElement
  return { element, slot }
}

const settled = () => new Promise((done) => setTimeout(done, 0))

afterEach(() => {
  document.body.replaceChildren()
})

describe('the direction of words passed through a slot', () => {
  for (const tag of [
    'helix-headless-button',
    'helix-headless-tag',
    'helix-headless-tab',
    'helix-headless-filter-chip',
  ]) {
    test(`${tag} writes the direction of the words`, async () => {
      expect((await passing(tag, 'Save')).slot.getAttribute('dir')).toBe('ltr')
      expect((await passing(tag, '12 שמירה')).slot.getAttribute('dir')).toBe('rtl')
    })
  }

  test('words written directly keep auto', async () => {
    const button = document.createElement('helix-headless-button')
    button.textContent = 'Save'
    document.body.append(button)
    await button.updateComplete
    expect(button.shadowRoot?.querySelector('slot[part="text"]')?.getAttribute('dir')).toBe('auto')
  })

  test('auto returns once the passed slot is gone', async () => {
    const { element, slot } = await passing('helix-headless-button', 'Save')
    element.textContent = 'Save'
    await settled()
    expect(slot.getAttribute('dir')).toBe('auto')
  })
})
