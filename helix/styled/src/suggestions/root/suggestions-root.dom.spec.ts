import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  example,
  hasLayout,
  idle,
  logged,
  mount,
  part,
  registerDom,
} from '@fusion.dev/helix-testing/dom'
import commands from '../.examples/commands.html' with { type: 'text' }
import events from '../.examples/events.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../chat/index.js')
  await import('../../flex/index.js')
  await import('../../list/index.js')
  await import('../../option/index.js')
  await import('../../select/index.js')
})

/* Browser only: happy-dom lays nothing out and runs no script it is given. */
const run = hasLayout() ? test : (): void => {}

const type = (control: HTMLTextAreaElement, text: string): void => {
  control.focus()
  control.value = text
  control.setSelectionRange(text.length, text.length)
  control.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }),
  )
}

describe('the styled suggestions', () => {
  test('draws the styled list', async () => {
    const element = await mount('<helix-suggestions label="People"></helix-suggestions>')
    expect(part(element, 'listbox')?.localName).toBe('helix-listbox')
  })

  run('has the rows of a Select, and is as wide as its field', async () => {
    await example(commands)
    /* Narrower than the window, whose margins the list keeps to. */
    ;(document.querySelector('.message') as HTMLElement).style.inlineSize = '30rem'
    await idle()
    const list = document.querySelector('helix-suggestions') as HTMLElement
    const field = document.querySelector('helix-chat-composer') as HTMLElement
    const surface = part(list, 'surface') as HTMLElement
    expect(surface.offsetWidth).toBe(field.offsetWidth)
    const row = (host: Element): string[] => {
      const item = part(host.querySelector('helix-option') as HTMLElement, 'item') as HTMLElement
      const style = getComputedStyle(item)
      return [style.paddingBlock, style.paddingInline, style.marginInline, style.minBlockSize]
    }
    const drawn = row(list)
    const select = await mount(
      '<helix-select label="Plan"><helix-option value="a" description="b">A</helix-option></helix-select>',
    )
    expect(drawn).toEqual(row(select))
  })

  run('cuts a long description at one line', async () => {
    await example(commands)
    const option = document.querySelector('helix-option') as HTMLElement
    ;(document.querySelector('.message') as HTMLElement).style.inlineSize = '20rem'
    await idle()
    const words = part(option, 'description')?.firstElementChild as HTMLElement
    expect(words.scrollWidth).toBeGreaterThan(words.clientWidth)
    expect(getComputedStyle(words).textOverflow).toBe('ellipsis')
  })

  run('says each event of a choice, in order', async () => {
    await example(events)
    const field = document.getElementById('mentions-message') as HTMLElement
    const control = part(field, 'field') as HTMLTextAreaElement
    type(control, '@da')
    await idle()
    control.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        key: 'Enter',
      }),
    )
    await idle()
    expect(control.value).toBe('@DanaReyes ')
    expect(logged()).toEqual([
      'helix-before-filter',
      'helix-filter',
      'helix-before-open',
      'toggle',
      'helix-before-select',
      'helix-before-close',
      'toggle',
      'helix-select',
    ])
  })
})
