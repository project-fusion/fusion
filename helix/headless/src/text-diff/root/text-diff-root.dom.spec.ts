import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type TextDiff = Updatable & { addedLabel: string; from: string; to: string }

const FROM = 'We are open on weekdays.'
const TO = 'We are open every day.'

const mounted = async (attributes: string): Promise<TextDiff> =>
  (await mount(`<helix-headless-text-diff ${attributes}></helix-headless-text-diff>`)) as TextDiff

/** The words of the run as they are drawn, without what only a screen reader hears. */
const drawn = (element: HTMLElement): string => {
  const text = part(element, 'text')?.cloneNode(true) as HTMLElement
  for (const spoken of text.querySelectorAll('[data-spoken]')) {
    spoken.remove()
  }
  return text.textContent ?? ''
}

describe('text diff', () => {
  test('strikes what went in a del and marks what came in an ins, each named to a screen reader', async () => {
    const diff = await mounted(`from="${FROM}" to="${TO}"`)
    expect(part(diff, 'removed')?.localName).toBe('del')
    expect(part(diff, 'removed')?.textContent).toBe('Removed: on weekdays')
    expect(part(diff, 'added')?.localName).toBe('ins')
    expect(part(diff, 'added')?.textContent).toBe('Added: every day')
  })

  test('writes no space of its own into the text', async () => {
    const diff = await mounted(`from="${FROM}" to="${TO}"`)
    expect(drawn(diff)).toBe('We are open on weekdaysevery day.')
  })

  test('draws the old text whole before the new one where nothing stays', async () => {
    const diff = await mounted('from="Monday" to="Tuesday"')
    const text = part(diff, 'text') as HTMLElement
    expect(text.getAttribute('part')).toBe('text replaced')
    expect([...text.children].map((one) => one.localName)).toEqual(['del', 'ins'])
  })

  test('draws only what came from nothing, and only what went to nothing', async () => {
    const came = await mounted('to="Now booking."')
    expect(part(came, 'removed')).toBeNull()
    expect(drawn(came)).toBe('Now booking.')
    const went = await mounted('from="Now booking."')
    expect(part(went, 'added')).toBeNull()
    expect(drawn(went)).toBe('Now booking.')
  })

  test('follows a change to either text, and to its words', async () => {
    const diff = await mounted(`from="${FROM}" to="${FROM}"`)
    expect(part(diff, 'added')).toBeNull()
    diff.to = TO
    diff.addedLabel = 'New:'
    await diff.updateComplete
    expect(part(diff, 'added')?.textContent).toBe('New: every day')
  })
})
