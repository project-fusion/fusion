import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await Promise.all([
    import('../combobox/index.js'),
    import('../date-input/index.js'),
    import('../listbox/index.js'),
    import('../menu/index.js'),
    import('../menu/filter/index.js'),
    import('../number-input/index.js'),
    import('../option/index.js'),
    import('../time-input/index.js'),
  ])
})

type Field = HTMLElement & { open?: boolean; updateComplete: Promise<unknown>; value: string }

const OPTIONS =
  '<helix-headless-option value="x">Xylo</helix-headless-option><helix-headless-option value="y">Yak</helix-headless-option>'

/** The key an input method takes, as Chromium sends it and as Safari does once the word has ended. */
const COMPOSING: Array<[string, KeyboardEventInit]> = [
  ['while composing', { isComposing: true, keyCode: 229 }],
  ['as Safari ends the word', { isComposing: false, keyCode: 229 }],
]

const press = (control: Element, key: string, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key,
    ...init,
  })
  /* The double keeps `isComposing` and drops the legacy `keyCode`. */
  Object.defineProperty(event, 'keyCode', { value: init.keyCode ?? 0 })
  control.dispatchEvent(event)
  return event
}

const type = async (host: Field, control: HTMLInputElement, text: string): Promise<void> => {
  control.focus()
  control.value = text
  control.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  await settle(host)
}

const field = async (markup: string): Promise<Field> => {
  const host = (await mount(markup)) as Field
  await settle(host)
  return host
}

/* The Enter that accepts a Japanese, Chinese or Korean word reaches the page as
   a key like any other, and the Combobox chose the active option with it. */
describe.each(COMPOSING)('a key an input method takes, %s', (_name, init) => {
  test.each(['', 'multiple'])('chooses no option in a combobox %s', async (attributes) => {
    const host = await field(
      `<helix-headless-combobox label="L" ${attributes}>${OPTIONS}</helix-headless-combobox>`,
    )
    const control = part(host, 'control') as HTMLInputElement
    await type(host, control, 'x')
    expect(press(control, 'Enter', init).defaultPrevented).toBe(false)
    await settle(host)
    expect(host.value).toBe('')
    press(control, 'Enter', {})
    await settle(host)
    expect(host.value).toBe('x')
  })

  test('takes no tag out of a combobox', async () => {
    const host = await field(
      `<helix-headless-combobox label="L" multiple value="x,y">${OPTIONS}</helix-headless-combobox>`,
    )
    press(part(host, 'control') as HTMLInputElement, 'Backspace', init)
    await settle(host)
    expect(host.value).toBe('x,y')
  })

  test('chooses nothing from the filter of a listbox', async () => {
    const host = await field(
      `<helix-headless-listbox label="L" filterable>${OPTIONS}</helix-headless-listbox>`,
    )
    const control = part(host, 'search-field') as HTMLInputElement
    await type(host, control, 'x')
    press(control, 'ArrowDown', {})
    await settle(host)
    press(control, 'Enter', init)
    await settle(host)
    expect(host.value).toBe('')
    press(control, 'Enter', {})
    await settle(host)
    expect(host.value).toBe('x')
  })

  test.each([
    ['date-input', '2026-08-04'],
    ['time-input', '10:30'],
  ])('adds nothing in a %s that holds several, and opens no panel', async (tag, text) => {
    const host = await field(
      `<helix-headless-${tag} label="L" mode="multiple"></helix-headless-${tag}>`,
    )
    const control = part(host, 'control') as HTMLInputElement
    await type(host, control, text)
    press(control, 'Enter', init)
    press(control, 'ArrowDown', init)
    await settle(host)
    expect(host.value).toBe('')
    expect(host.open).toBe(false)
    press(control, 'Enter', {})
    expect(host.value).toBe(text)
  })

  test('steps no number', async () => {
    const host = await field(
      '<helix-headless-number-input label="L" value="3"></helix-headless-number-input>',
    )
    const control = part(host, 'control') as HTMLInputElement
    press(control, 'ArrowUp', init)
    expect(host.value).toBe('3')
    press(control, 'ArrowUp', {})
    expect(host.value).toBe('4')
  })

  test('chooses nothing from the filter of a menu', async () => {
    const host = await field(
      '<helix-headless-menu filterable label="Edit"><button slot="trigger">Edit</button><helix-headless-menu-item value="cut">Cut</helix-headless-menu-item></helix-headless-menu>',
    )
    ;(host as unknown as { show: () => void }).show()
    await settle(host)
    const chosen: string[] = []
    host.addEventListener('helix-select', () => chosen.push('cut'))
    const control = part(host, 'search-field') as HTMLInputElement
    press(control, 'ArrowDown', {})
    expect(press(control, 'Enter', init).defaultPrevented).toBe(false)
    expect(chosen).toEqual([])
    press(control, 'Enter', {})
    expect(chosen).toEqual(['cut'])
  })
})
