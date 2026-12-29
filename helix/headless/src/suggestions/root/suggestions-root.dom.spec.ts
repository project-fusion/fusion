import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { HelixBeforeSelectEvent } from '@fusion.dev/helix-core'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'
import type { HelixHeadlessSuggestions } from './suggestions-root.js'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../option/index.js')
  await import('../../chat/index.js')
})

const PEOPLE = `<helix-headless-option value="@DanaReyes">Dana Reyes</helix-headless-option>
  <helix-headless-option value="@DanielCho">Daniel Cho</helix-headless-option>
  <helix-headless-option value="@Mira">Mira</helix-headless-option>`

const COMMANDS = `<helix-headless-option value="/feedback">/feedback</helix-headless-option>
  <helix-headless-option value="/stop">/stop</helix-headless-option>`

type Composer = HTMLElement & {
  listening: boolean
  updateComplete: Promise<boolean>
  value: string
}

/** Every update a keystroke starts, in this element and in the list inside it. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const field = (composer: HTMLElement): HTMLTextAreaElement =>
  part(composer, 'field') as HTMLTextAreaElement

/** A Chat Composer with one list on it, or several. */
const message = async (attributes = '', options = PEOPLE) => {
  const box = await mount(`<div>
    <helix-headless-chat-composer id="message"></helix-headless-chat-composer>
    <helix-headless-suggestions for="message" label="People" ${attributes}>${options}</helix-headless-suggestions>
  </div>`)
  const composer = box.querySelector('helix-headless-chat-composer') as Composer
  const list = box.querySelector('helix-headless-suggestions') as HelixHeadlessSuggestions
  await settle()
  const sent: string[] = []
  composer.addEventListener('helix-send', (event) => {
    sent.push((event as CustomEvent<{ value: string }>).detail.value)
  })
  return { box, composer, control: field(composer), list, sent }
}

/** Types into the control as a browser reports it: the text, the caret, then `input`. */
const type = async (
  control: HTMLInputElement | HTMLTextAreaElement,
  text: string,
  inputType = 'insertText',
): Promise<void> => {
  control.focus()
  control.value = text.replace('|', '')
  const caret = text.includes('|') ? text.indexOf('|') : text.length
  control.setSelectionRange(caret, caret)
  control.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType }))
  await settle()
}

const press = async (
  control: HTMLElement,
  key: string,
  init: KeyboardEventInit = {},
): Promise<KeyboardEvent> => {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    key,
    ...init,
  })
  control.dispatchEvent(event)
  await settle()
  return event
}

const shown = (list: Element): string[] =>
  [...list.querySelectorAll<HTMLElement>('helix-headless-option')]
    .filter((option) => !option.hidden)
    .map((option) => option.textContent ?? '')

const lit = (list: Element): string | undefined =>
  [...list.querySelectorAll<HTMLElement & { active: boolean }>('helix-headless-option')].find(
    (option) => option.active,
  )?.textContent ?? undefined

describe('opening', () => {
  test('typing the trigger opens the list on its first option', async () => {
    const { control, list } = await message()
    expect(list.open).toBe(false)
    await type(control, 'hi @')
    expect(list.open).toBe(true)
    expect(hasState(list, 'open')).toBe(true)
    expect(lit(list)).toBe('Dana Reyes')
  })

  test('more letters leave fewer options, and none closes the list', async () => {
    const { control, list } = await message()
    await type(control, '@dan')
    expect(shown(list)).toEqual(['Dana Reyes', 'Daniel Cho'])
    await type(control, '@dani')
    expect(shown(list)).toEqual(['Daniel Cho'])
    expect(lit(list)).toBe('Daniel Cho')
    await type(control, '@media')
    expect(list.open).toBe(false)
    await type(control, '@m')
    expect(list.open).toBe(true)
  })

  test('each word starts on the first option, whatever was highlighted before', async () => {
    const { control, list } = await message('trigger="/"', COMMANDS)
    const stop = async (): Promise<void> => {
      await type(control, '/s')
      expect(lit(list)).toBe('/stop')
    }
    await stop()
    await type(control, '/')
    expect(lit(list)).toBe('/feedback')

    await stop()
    await type(control, '')
    expect(list.open).toBe(false)
    await type(control, '/')
    expect(lit(list)).toBe('/feedback')

    await stop()
    await press(control, 'Escape')
    await type(control, '')
    await type(control, '/')
    expect(lit(list)).toBe('/feedback')

    await stop()
    await press(control, 'Enter')
    expect(list.open).toBe(false)
    await type(control, `${control.value} /`)
    expect(lit(list)).toBe('/feedback')
  })

  test('a page that filters for itself has its first option highlighted for each word', async () => {
    const { control, list } = await message()
    list.addEventListener('helix-before-filter', (event) => event.preventDefault())
    await type(control, '@')
    await press(control, 'ArrowDown')
    expect(lit(list)).toBe('Daniel Cho')
    await type(control, '@d')
    expect(lit(list)).toBe('Dana Reyes')
  })

  test('an email address and a pasted or dictated mention open nothing', async () => {
    const { composer, control, list } = await message()
    await type(control, 'dana@')
    expect(list.open).toBe(false)
    await type(control, '@dana', 'insertFromPaste')
    expect(list.open).toBe(false)
    Object.defineProperty(composer, 'listening', { configurable: true, value: true })
    await type(control, '@dan')
    expect(list.open).toBe(false)
  })

  test('moving the caret closes the list and does not open it', async () => {
    const { control, list } = await message()
    await type(control, 'hi @dan')
    expect(list.open).toBe(true)
    control.setSelectionRange(0, 0)
    control.dispatchEvent(
      new KeyboardEvent('keyup', { bubbles: true, composed: true, key: 'Home' }),
    )
    await settle()
    expect(list.open).toBe(false)
    control.setSelectionRange(7, 7)
    control.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, composed: true, key: 'End' }))
    await settle()
    expect(list.open).toBe(false)
  })

  test('trigger-at="start" counts the trigger only at the start of the text', async () => {
    const { control, list } = await message('trigger="/" trigger-at="start"', COMMANDS)
    await type(control, 'now /')
    expect(list.open).toBe(false)
    await type(control, '/st')
    expect(shown(list)).toEqual(['/stop'])
  })

  test('refusing helix-before-open keeps the list closed for that word', async () => {
    const { control, list } = await message()
    let asked = 0
    list.addEventListener('helix-before-open', (event) => {
      asked += 1
      event.preventDefault()
    })
    await type(control, '@d')
    await type(control, '@da')
    expect(list.open).toBe(false)
    expect(asked).toBe(1)
  })

  test('two lists on one field each answer their own trigger', async () => {
    const { box, control, list } = await message()
    box.insertAdjacentHTML(
      'beforeend',
      `<helix-headless-suggestions for="message" trigger="/" trigger-at="start">${COMMANDS}</helix-headless-suggestions>`,
    )
    const commands = box.lastElementChild as HelixHeadlessSuggestions
    await settle()
    await type(control, '/')
    expect([list.open, commands.open]).toEqual([false, true])
    await type(control, '@')
    expect([list.open, commands.open]).toEqual([true, false])
  })

  test('a native textarea drawn after the list works the same', async () => {
    const box = await mount(
      `<div><helix-headless-suggestions for="note">${PEOPLE}</helix-headless-suggestions></div>`,
    )
    box.insertAdjacentHTML('beforeend', '<textarea id="note"></textarea>')
    const control = box.querySelector('textarea') as HTMLTextAreaElement
    await type(control, '@mi')
    await press(control, 'Enter')
    expect(control.value).toBe('@Mira ')
  })
})

describe('keys', () => {
  test('Enter writes the option and sends nothing', async () => {
    const { composer, control, sent } = await message()
    await type(control, 'hi @dan')
    await press(control, 'ArrowDown')
    const event = await press(control, 'Enter')
    expect(event.defaultPrevented).toBe(true)
    expect(composer.value).toBe('hi @DanielCho ')
    expect(sent).toEqual([])
    await press(control, 'Enter')
    expect(sent).toEqual(['hi @DanielCho'])
  })

  test('Tab writes the option, and Shift+Tab leaves', async () => {
    const { composer, control } = await message()
    await type(control, '@mi')
    expect((await press(control, 'Tab', { shiftKey: true })).defaultPrevented).toBe(false)
    expect((await press(control, 'Tab')).defaultPrevented).toBe(true)
    expect(composer.value).toBe('@Mira ')
  })

  test('the arrows go round, and with a modifier they are the field’s', async () => {
    const { control, list } = await message()
    await type(control, '@')
    await press(control, 'ArrowUp')
    expect(lit(list)).toBe('Mira')
    await press(control, 'ArrowDown')
    expect(lit(list)).toBe('Dana Reyes')
    expect((await press(control, 'ArrowDown', { shiftKey: true })).defaultPrevented).toBe(false)
    expect(lit(list)).toBe('Dana Reyes')
  })

  test('Enter on a word typed in full sends it', async () => {
    const { control, list, sent } = await message('trigger="/" trigger-at="start"', COMMANDS)
    await type(control, '/stop')
    expect(list.open).toBe(true)
    await press(control, 'Enter')
    expect(sent).toEqual(['/stop'])
    expect(list.open).toBe(false)
  })

  test('a whole mention typed by hand finds its person, and Enter sends it', async () => {
    const { control, list, sent } = await message()
    await type(control, '@DanaReyes')
    expect(shown(list)).toEqual(['Dana Reyes'])
    await press(control, 'Enter')
    expect(sent).toEqual(['@DanaReyes'])
  })

  test('Escape closes the list alone, and it stays closed for that word', async () => {
    const { box, control, list } = await message()
    const heard: string[] = []
    box.addEventListener('keydown', (event) => heard.push(event.key))
    await type(control, '@d')
    await press(control, 'Escape')
    expect(list.open).toBe(false)
    expect(heard).toEqual([])
    await type(control, '@da')
    expect(list.open).toBe(false)
    await type(control, '@da @')
    expect(list.open).toBe(true)
  })

  test('a key that belongs to an input method is not taken', async () => {
    const { composer, control, list } = await message()
    await type(control, '@d')
    const event = await press(control, 'Enter', { isComposing: true })
    expect(event.defaultPrevented).toBe(false)
    expect(composer.value).toBe('@d')
    expect(list.open).toBe(true)
  })

  test('closed, every key is the field’s', async () => {
    const { control } = await message()
    await type(control, 'hi')
    for (const key of ['ArrowDown', 'Escape', 'Tab']) {
      expect((await press(control, key)).defaultPrevented).toBe(false)
    }
  })
})

describe('choosing', () => {
  test('a press writes the option and leaves focus in the field', async () => {
    const { composer, control, list } = await message()
    await type(control, 'hi @d| there')
    const surface = part(list, 'surface') as HTMLElement
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    surface.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    /* What a press on an option sends, started at the list: the test DOM does
       not carry it there through the slot, as a browser does. */
    part(list, 'listbox')?.dispatchEvent(new HelixBeforeSelectEvent({ value: '@DanielCho' }))
    await settle()
    expect(composer.value).toBe('hi @DanielCho there')
    expect(control.selectionStart).toBe('hi @DanielCho '.length)
    expect(list.open).toBe(false)
  })

  test('the choice is asked about once and then said once', async () => {
    const { control, list } = await message()
    const heard: string[] = []
    for (const name of ['helix-before-select', 'helix-select', 'helix-before-change', 'change']) {
      list.addEventListener(name, (event) => {
        heard.push(`${name} ${(event as CustomEvent<{ value: string }>).detail?.value}`)
      })
    }
    await type(control, '@mi')
    await press(control, 'Enter')
    expect(heard).toEqual(['helix-before-select @Mira', 'helix-select @Mira'])
  })

  test('refused, the text stays as it was typed and the list closes', async () => {
    const { composer, control, list } = await message()
    list.addEventListener('helix-before-select', (event) => event.preventDefault())
    await type(control, '@mi')
    await press(control, 'Enter')
    expect(composer.value).toBe('@mi')
    expect(list.open).toBe(false)
  })

  test('a disabled option is passed over', async () => {
    const { control, list } = await message(
      '',
      PEOPLE.replace('value="@DanaReyes"', 'value="@DanaReyes" disabled'),
    )
    await type(control, '@dan')
    expect(lit(list)).toBe('Daniel Cho')
  })
})

test('the row under the list shows while something is in it', async () => {
  const { list } = await message()
  expect((part(list, 'footer') as HTMLElement).hidden).toBe(true)
  list.insertAdjacentHTML('beforeend', '<span slot="footer">Tab completes the name</span>')
  list.requestUpdate()
  await settle()
  expect((part(list, 'footer') as HTMLElement).hidden).toBe(false)
})

describe('options from a server', () => {
  test('a refused filter leaves the options to the page, and loading holds the list open', async () => {
    const { control, list, sent } = await message('', '')
    const asked: string[] = []
    list.addEventListener('helix-before-filter', (event) => {
      asked.push((event as CustomEvent<{ value: string }>).detail.value)
      event.preventDefault()
      list.loading = true
    })
    await type(control, '@zz')
    expect(asked).toEqual(['zz'])
    expect(list.open).toBe(true)
    /* Nothing to choose yet, so Enter is the field's and sends. */
    await press(control, 'Enter')
    expect(sent).toEqual(['@zz'])
    await type(control, '@da')
    list.innerHTML = PEOPLE
    list.loading = false
    await settle()
    expect(shown(list)).toEqual(['Dana Reyes', 'Daniel Cho', 'Mira'])
    expect(lit(list)).toBe('Dana Reyes')
    list.innerHTML = ''
    await settle()
    expect(list.open).toBe(false)
  })

  test('an answer with a new first option takes the highlight, unless the reader moved it', async () => {
    const { control, list } = await message()
    list.addEventListener('helix-before-filter', (event) => {
      event.preventDefault()
      list.loading = true
    })
    const answer = async (html: string): Promise<void> => {
      list.innerHTML = html
      list.loading = false
      await settle()
    }
    await type(control, '@d')
    await answer(PEOPLE)
    expect(lit(list)).toBe('Dana Reyes')
    await type(control, '@da')
    await answer(`<helix-headless-option value="@Dagny">Dagny</helix-headless-option>${PEOPLE}`)
    expect(lit(list)).toBe('Dagny')
    await press(control, 'ArrowDown')
    list.insertAdjacentHTML(
      'afterbegin',
      '<helix-headless-option value="@Dacia">Dacia</helix-headless-option>',
    )
    await settle()
    expect(lit(list)).toBe('Dana Reyes')
  })

  test('Enter during filter-delay writes the first option of a word cut back to its trigger', async () => {
    const { control, list, sent } = await message('trigger="/" filter-delay="40"', COMMANDS)
    await type(control, '/s')
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(lit(list)).toBe('/stop')
    await type(control, '/')
    await press(control, 'Enter')
    expect(sent).toEqual([])
    expect(control.value.trim()).toBe('/feedback')
  })

  test('filter-delay waits for typing to rest, and Enter does not', async () => {
    const { composer, control, list } = await message('filter-delay="10000"')
    await type(control, '@')
    expect(list.open).toBe(false)
    list.filterDelay = 0
    await type(control, '@d')
    list.filterDelay = 10000
    await type(control, '@mi')
    await press(control, 'Enter')
    expect(composer.value).toBe('@Mira ')
  })
})

describe('options for an earlier word', () => {
  test('are not written while the ones for this word load', async () => {
    const { composer, control, list, sent } = await message()
    await type(control, '@d')
    list.loading = true
    await settle()
    await press(control, 'Enter')
    expect(composer.value).toBe('@d')
    expect(sent).toEqual([])
  })
})

describe('what a screen reader is told', () => {
  type Reflecting = Element & {
    ariaActiveDescendantElement?: Element | null
    ariaControlsElements?: Element[] | null
  }

  test('the field offers a list, and points at it and its highlight while it is open', async () => {
    const { control, list } = await message()
    /* The test DOM has no element reflection, so the two properties are put there. */
    const reflecting = control as Reflecting
    reflecting.ariaActiveDescendantElement = null
    reflecting.ariaControlsElements = null
    await type(control, '@d')
    expect(control.getAttribute('aria-autocomplete')).toBe('list')
    expect(control.getAttribute('aria-haspopup')).toBe('listbox')
    /* Not allowed on a field of several lines. */
    expect(control.hasAttribute('aria-expanded')).toBe(false)
    expect(reflecting.ariaControlsElements as unknown).toEqual([list])
    expect(reflecting.ariaActiveDescendantElement as unknown).toBe(list.children[0])
    await press(control, 'ArrowDown')
    expect(reflecting.ariaActiveDescendantElement as unknown).toBe(list.children[1])
    await press(control, 'Escape')
    expect(reflecting.ariaControlsElements).toBeNull()
    expect(reflecting.ariaActiveDescendantElement).toBeNull()
    list.remove()
    expect(control.hasAttribute('aria-autocomplete')).toBe(false)
  })

  test('the count is said as the list opens', async () => {
    const { control, list } = await message()
    await type(control, '@dan')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(part(list, 'live')?.textContent).toContain('2 results')
  })
})

describe('the next word', () => {
  const COMMAND = 'trigger="/" trigger-at="start"'

  test('opens the list after a send', async () => {
    const { control, list, sent } = await message(COMMAND, COMMANDS)
    await type(control, '/stop')
    await press(control, 'Enter')
    expect(sent).toEqual(['/stop'])
    await type(control, '/')
    expect(list.open).toBe(true)
  })

  test('opens the list after the page cleared a refused choice', async () => {
    const { composer, control, list } = await message(COMMAND, COMMANDS)
    list.addEventListener('helix-before-select', (event) => {
      event.preventDefault()
      composer.value = ''
    })
    await type(control, '/st')
    await press(control, 'Enter')
    await type(control, '/')
    expect(list.open).toBe(true)
  })
})

describe('what the list shares with the page', () => {
  test('two people of one name are told apart by their value', async () => {
    const { composer, control } = await message(
      '',
      `<helix-headless-option value="@alexk">Alex Kim</helix-headless-option>
      <helix-headless-option value="@akim">Alex Kim</helix-headless-option>`,
    )
    await type(control, '@aki')
    await press(control, 'Tab')
    expect(composer.value).toBe('@akim ')
  })

  test('focus on a button in the error slot keeps the list open', async () => {
    const { control, list } = await message(
      'error-text="Failed"',
      '<button slot="error">Retry</button>',
    )
    await type(control, '@a')
    expect(list.open).toBe(true)
    list.querySelector('button')?.focus()
    await settle()
    expect(list.open).toBe(true)
    list.querySelector('button')?.blur()
    await settle()
    expect(list.open).toBe(false)
  })

  test('a removed trigger or field closes it', async () => {
    const { composer, control, list } = await message()
    await type(control, '@da')
    composer.remove()
    list.requestUpdate()
    await settle()
    expect(list.open).toBe(false)
    const other = await message('trigger="@"')
    other.list.removeAttribute('trigger')
    await type(other.control, '@da')
    expect(other.list.open).toBe(false)
  })

  test("the page's own attributes stay on its field", async () => {
    const box = await mount(`<div>
      <textarea id="note" aria-haspopup="dialog"></textarea>
      <helix-headless-suggestions for="note">${PEOPLE}</helix-headless-suggestions>
    </div>`)
    const control = box.querySelector('textarea') as HTMLTextAreaElement
    await type(control, '@da')
    expect(control.getAttribute('aria-autocomplete')).toBe('list')
    box.querySelector('helix-headless-suggestions')?.remove()
    expect(control.getAttribute('aria-haspopup')).toBe('dialog')
    expect(control.hasAttribute('aria-autocomplete')).toBe(false)
  })
})
