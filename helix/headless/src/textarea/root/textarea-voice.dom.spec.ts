import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { onApple, type SpeechEngine, type SpeechListener } from '@fusion.dev/helix-core'
import { hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../input/index.js')
  await import('../../chat/index.js')
})

/** An engine the spec speaks through: each `listen` hands the spec its listener. */
const fakeEngine = (
  available = true,
): SpeechEngine & { heard: SpeechListener[]; stopped: number } => {
  const engine = {
    available: () => available,
    heard: [] as SpeechListener[],
    listen: ({ listener }: { lang: string; listener: SpeechListener }) => {
      engine.heard.push(listener)
      return {
        stop: () => {
          engine.stopped += 1
          listener.end('stopped')
        },
      }
    },
    stopped: 0,
  }
  return engine
}

type Field = HTMLElement & {
  listening: boolean
  speechEngine: SpeechEngine | undefined
  updateComplete: Promise<boolean>
  value: string
}

const field = async (markup: string, engine = fakeEngine()): Promise<Field> => {
  const element = (await mount(markup)) as Field
  element.speechEngine = engine
  await element.updateComplete
  await element.updateComplete
  return element
}

describe('a textarea with voice', () => {
  test('types each guess at the caret, replaced by the next, and settles on the phrase', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    const inputs: string[] = []
    const settled: string[] = []
    element.addEventListener('input', () => inputs.push(element.value))
    element.addEventListener('helix-listen', (event) =>
      settled.push((event as CustomEvent).detail.text),
    )
    ;(part(element, 'voice') as HTMLElement).click()
    await element.updateComplete
    expect(element.listening).toBe(true)
    const [listener] = engine.heard
    listener?.partial('hel')
    listener?.partial('hello')
    listener?.final('Hello there.')
    listener?.partial('and')
    await element.updateComplete
    expect(element.value).toBe('Hello there. and')
    expect(inputs).toEqual(['hel', 'hello', 'Hello there.', 'Hello there. and'])
    expect(settled).toEqual(['Hello there.'])
  })

  test('joins a phrase to the text before the caret with a space, and punctuation with none', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note" value="Note"></helix-headless-textarea>',
      engine,
    )
    const control = part(element, 'control') as HTMLTextAreaElement
    control.setSelectionRange(4, 4)
    ;(element as unknown as { startListening(): boolean }).startListening()
    engine.heard[0]?.final('to self')
    engine.heard[0]?.final(', later')
    await element.updateComplete
    expect(element.value).toBe('Note to self, later')
  })

  test('stops on a second press, and says so', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    const button = part(element, 'voice') as HTMLElement
    button.click()
    await element.updateComplete
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(button.getAttribute('aria-label')).toBe('Stop dictation')
    button.click()
    await element.updateComplete
    expect(element.listening).toBe(false)
    expect(part(element, 'voice-status')?.textContent).toBe('Stopped listening')
  })

  test('an engine that ends as it starts leaves the field quiet', async () => {
    const engine = fakeEngine()
    const listen = engine.listen
    engine.listen = (request) => {
      const session = listen(request)
      request.listener.end('error', 'not-allowed')
      return session
    }
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    expect((element as unknown as { startListening(): boolean }).startListening()).toBe(false)
    await element.updateComplete
    expect(element.listening).toBe(false)
    expect(part(element, 'voice-status')?.textContent).toBe('Dictation needs the microphone')
  })

  test('says why listening failed', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    const status = () => part(element, 'voice-status')?.textContent
    ;(element as unknown as { startListening(): boolean }).startListening()
    engine.heard[0]?.end('error', 'network')
    await element.updateComplete
    expect(element.listening).toBe(false)
    expect(status()).toBe('Dictation could not reach the speech service')

    ;(element as unknown as { startListening(): boolean }).startListening()
    engine.heard[1]?.end('error', 'bad-grammar')
    await element.updateComplete
    expect(status()).toBe('Dictation stopped with an error')
  })

  test('listens to nothing when a listener refuses, and draws no button without an engine', async () => {
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
    )
    element.addEventListener('helix-before-listen', (event) => event.preventDefault())
    ;(part(element, 'voice') as HTMLElement).click()
    expect(element.listening).toBe(false)
    const none = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      fakeEngine(false),
    )
    ;(none as unknown as { speechEngine: SpeechEngine }).speechEngine = fakeEngine(false)
    await none.updateComplete
    await none.updateComplete
    expect(part(none, 'voice')).toBeNull()
  })

  test('stops when the reader types or presses in the field, keeping what was heard', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    const control = part(element, 'control') as HTMLElement
    const press = (key: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key })
      control.dispatchEvent(event)
      return event
    }
    ;(part(element, 'voice') as HTMLElement).click()
    engine.heard[0]?.partial('draft')
    press('Shift')
    expect(element.listening).toBe(true)
    expect(press('a').defaultPrevented).toBe(false)
    expect(element.listening).toBe(false)
    engine.heard[0]?.partial('lost')
    await element.updateComplete
    expect(element.value).toBe('draft')
    ;(part(element, 'voice') as HTMLElement).click()
    control.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(element.listening).toBe(false)
  })
})

/** Sends a key to the field, and returns the event to read `defaultPrevented` from. */
const key = (
  element: HTMLElement,
  type: 'keydown' | 'keyup',
  code: string,
  extra: KeyboardEventInit = {},
): KeyboardEvent => {
  const keys: Record<string, string> = { AltLeft: 'Alt', Escape: 'Escape', KeyH: 'h', Space: ' ' }
  const event = new KeyboardEvent(type, {
    bubbles: true,
    cancelable: true,
    code,
    composed: true,
    key: keys[code] ?? code,
    ...extra,
  })
  ;(part(element, 'control') as HTMLElement).dispatchEvent(event)
  return event
}

/** Waits past the shortest hold delay, which the specs set. */
const held = () => new Promise((done) => setTimeout(done, 200))

/** What Space types in an empty field before the hold takes it out again. */
const typeSpace = (element: Field): void => {
  const control = part(element, 'control') as HTMLTextAreaElement
  control.value = ' '
  control.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: ' ' }))
}

describe('a value written while listening', () => {
  test('starts the guess again at the caret, leaving no earlier guess behind', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-chat-composer voice label="Message"></helix-headless-chat-composer>',
      engine,
    )
    ;(part(element, 'voice') as HTMLElement).click()
    engine.heard[0]?.final('Draft one.')
    engine.heard[0]?.partial('Move')
    engine.heard[0]?.partial('Move the')
    await element.updateComplete
    expect(element.value).toBe('Draft one. Move the')
    element.value = ''
    await element.updateComplete
    engine.heard[0]?.partial('Move the gym')
    engine.heard[0]?.partial('Move the gym class')
    await element.updateComplete
    expect(element.value).toBe('Move the gym class')
    engine.heard[0]?.final('Move the gym class to Friday')
    await element.updateComplete
    expect(element.value).toBe('Move the gym class to Friday')
  })
})

describe('Escape while listening', () => {
  test('drops the guess under way, keeps the settled phrases, and says so', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    ;(part(element, 'voice') as HTMLElement).click()
    engine.heard[0]?.final('Buy milk')
    engine.heard[0]?.partial('and eggs')
    await element.updateComplete
    expect(element.value).toBe('Buy milk and eggs')
    const dropped = key(element, 'keydown', 'Escape')
    await element.updateComplete
    expect(dropped.defaultPrevented).toBe(true)
    expect(element.listening).toBe(false)
    expect(element.value).toBe('Buy milk')
    expect(engine.stopped).toBe(1)
    expect(part(element, 'voice-status')?.textContent).toBe('Dropped what was being heard')
    engine.heard[0]?.final('and eggs')
    expect(element.value).toBe('Buy milk')
  })

  test('is left alone while nothing listens', async () => {
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
    )
    expect(key(element, 'keydown', 'Escape').defaultPrevented).toBe(false)
  })
})

describe('holding a key to dictate', () => {
  test('Space held in an empty field listens, and letting it go keeps the words', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice voice-hold-delay="150" label="Note"></helix-headless-textarea>',
      engine,
    )
    const inputs: string[] = []
    element.addEventListener('input', () => inputs.push(element.value))
    expect(key(element, 'keydown', 'Space').defaultPrevented).toBe(false)
    typeSpace(element)
    await held()
    expect(element.listening).toBe(true)
    expect(element.value).toBe('')
    expect(key(element, 'keydown', 'Space', { repeat: true }).defaultPrevented).toBe(true)
    expect(element.listening).toBe(true)
    engine.heard[0]?.partial('Call the venue')
    expect(key(element, 'keyup', 'Space').defaultPrevented).toBe(true)
    await element.updateComplete
    expect(element.listening).toBe(false)
    expect(engine.stopped).toBe(1)
    expect(element.value).toBe('Call the venue')
    expect(inputs).toEqual([' ', '', 'Call the venue'])
  })

  test('a tap is a space, and Space with text in the field types as ever', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice voice-hold-delay="150" label="Note"></helix-headless-textarea>',
      engine,
    )
    key(element, 'keydown', 'Space')
    typeSpace(element)
    key(element, 'keyup', 'Space')
    await held()
    expect(element.listening).toBe(false)
    expect(element.value).toBe(' ')
    element.value = 'Rename'
    await element.updateComplete
    expect(key(element, 'keydown', 'Space').defaultPrevented).toBe(false)
    await held()
    expect(element.listening).toBe(false)
    expect(engine.heard).toHaveLength(0)
  })

  test('a key typed during the hold drops the guess under way', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice voice-hold="alt" voice-hold-delay="150" label="Note"></helix-headless-textarea>',
      engine,
    )
    element.value = 'Agenda:'
    await element.updateComplete
    key(element, 'keydown', 'AltLeft', { altKey: true })
    await held()
    expect(element.listening).toBe(true)
    engine.heard[0]?.partial('budget')
    expect(element.value).toBe('Agenda: budget')
    key(element, 'keydown', 'KeyH', { altKey: true })
    await element.updateComplete
    expect(element.listening).toBe(false)
    expect(element.value).toBe('Agenda:')
    expect(part(element, 'voice-status')?.textContent).toBe('Dropped what was being heard')
  })

  test('Alt held listens with text in the field, and its release stops', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice voice-hold="alt" voice-hold-delay="150" label="Note"></helix-headless-textarea>',
      engine,
    )
    element.value = 'Notes'
    await element.updateComplete
    key(element, 'keydown', 'AltLeft', { altKey: true })
    await held()
    engine.heard[0]?.final('from Monday')
    key(element, 'keyup', 'AltLeft')
    expect(element.listening).toBe(false)
    expect(element.value).toBe('Notes from Monday')
  })

  test('focus leaving the field ends the hold, keeping the words', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice voice-hold-delay="150" label="Note"></helix-headless-textarea>',
      engine,
    )
    key(element, 'keydown', 'Space')
    typeSpace(element)
    await held()
    engine.heard[0]?.final('Kept')
    ;(part(element, 'control') as HTMLElement).dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, composed: true }),
    )
    expect(element.listening).toBe(false)
    expect(element.value).toBe('Kept')
  })

  test('nothing holds with voice-hold="off", or without voice', async () => {
    for (const markup of [
      '<helix-headless-textarea voice voice-hold="off" voice-hold-delay="150" label="Note"></helix-headless-textarea>',
      '<helix-headless-textarea voice-hold-delay="150" label="Note"></helix-headless-textarea>',
    ]) {
      const engine = fakeEngine()
      const element = await field(markup, engine)
      key(element, 'keydown', 'Space')
      typeSpace(element)
      await held()
      expect(element.listening).toBe(false)
      expect(element.value).toBe(' ')
    }
  })
})

describe('the dictation shortcut', () => {
  const chord = (): KeyboardEventInit => (onApple() ? { metaKey: true } : { ctrlKey: true })

  test('starts and stops listening from the field, and the button names it', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    expect(part(element, 'voice')?.getAttribute('aria-keyshortcuts')).toBe(
      onApple() ? 'Meta+D' : 'Control+D',
    )
    const start = key(element, 'keydown', 'KeyD', { key: 'd', ...chord() })
    expect(start.defaultPrevented).toBe(true)
    expect(element.listening).toBe(true)
    key(element, 'keydown', 'KeyD', { key: 'd', ...chord() })
    expect(element.listening).toBe(false)
  })

  test('takes another chord, or none', async () => {
    const element = await field(
      '<helix-headless-textarea voice voice-shortcut="" label="Note"></helix-headless-textarea>',
    )
    await element.updateComplete
    expect(part(element, 'voice')?.hasAttribute('aria-keyshortcuts')).toBe(false)
    expect(key(element, 'keydown', 'KeyD', { key: 'd', ...chord() }).defaultPrevented).toBe(false)
    expect(element.listening).toBe(false)
    const other = await field(
      '<helix-headless-textarea voice voice-shortcut="alt+m" label="Note"></helix-headless-textarea>',
    )
    key(other, 'keydown', 'KeyM', { altKey: true, key: 'm' })
    expect(other.listening).toBe(true)
  })
})

describe('where the voice goes', () => {
  test('says the company while an engine with hosts listens, and nothing after', async () => {
    const engine = Object.assign(fakeEngine(), {
      company: 'Deepgram',
      hosts: ['api.deepgram.com'],
    })
    const element = await field(
      '<helix-headless-textarea voice label="Note"></helix-headless-textarea>',
      engine,
    )
    expect(part(element, 'voice-where')).toBeNull()
    ;(part(element, 'voice') as HTMLElement).click()
    await element.updateComplete
    const where = part(element, 'voice-where')
    expect(where?.textContent?.trim()).toBe('Your voice is sent to Deepgram while you speak.')
    expect(hasState(element, 'voice-sent')).toBe(true)
    expect(part(element, 'voice-status')?.textContent).toBe(
      'Your voice is sent to Deepgram while you speak.',
    )
    ;(part(element, 'voice') as HTMLElement).click()
    await element.updateComplete
    expect(part(element, 'voice-where')).toBeNull()
    expect(hasState(element, 'voice-sent')).toBe(false)
  })

  test('follows what the engine reports as it listens, and says nothing on the device', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-textarea voice voice-sent-label="Sent to {company}" label="Note"></helix-headless-textarea>',
      engine,
    )
    ;(part(element, 'voice') as HTMLElement).click()
    await element.updateComplete
    expect(part(element, 'voice-where')).toBeNull()
    engine.heard[0]?.where?.(undefined, [])
    await element.updateComplete
    expect(part(element, 'voice-where')).toBeNull()
    engine.heard[0]?.where?.('Google', ['www.google.com'])
    await element.updateComplete
    expect(part(element, 'voice-where')?.textContent?.trim()).toBe('Sent to Google')
    expect(hasState(element, 'voice-sent')).toBe(true)
  })
})

describe('an input with voice', () => {
  test('types what it hears into the value', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-input voice label="Search"></helix-headless-input>',
      engine,
    )
    ;(part(element, 'voice') as HTMLElement).click()
    engine.heard[0]?.final('blue shoes')
    await element.updateComplete
    expect(element.value).toBe('blue shoes')
  })

  test('draws no button on a password, an email or a number', async () => {
    for (const type of ['password', 'email', 'number']) {
      const element = await field(
        `<helix-headless-input voice type="${type}" label="Field"></helix-headless-input>`,
      )
      expect(part(element, 'voice')).toBeNull()
      expect((element as unknown as { startListening(): boolean }).startListening()).toBe(false)
    }
  })
})

describe('a composer with voice', () => {
  test('stops listening when the draft is sent, and sends what was heard', async () => {
    const engine = fakeEngine()
    const element = await field(
      '<helix-headless-chat-composer voice label="Message"></helix-headless-chat-composer>',
      engine,
    )
    const sent: string[] = []
    element.addEventListener('helix-send', (event) =>
      sent.push((event as CustomEvent).detail.value),
    )
    ;(part(element, 'voice') as HTMLElement).click()
    engine.heard[0]?.partial('ship it')
    await element.updateComplete
    ;(element as unknown as { send(): boolean }).send()
    expect(element.listening).toBe(false)
    expect(sent).toEqual(['ship it'])
  })
})
