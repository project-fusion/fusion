import '@fusion.dev/helix-testing/dom/register'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

/* **One held key is one press, for every family there is.** Each family's
   preview is mounted, each control a reader can reach in it is pressed with
   Enter and then with Space, and the key is held. Nothing a page can hear may
   come from the hold: no click, no submit, no Helix event.

   The browser's own half is acted out here, because a key a script makes
   clicks nothing: a native button is clicked for each Enter nothing prevented,
   repeats included. What a script cannot act out is not walked, and repeats by
   design: characters and line breaks typed in a field, and a link followed. */

const SOURCE = join(import.meta.dir, '..')

/** The families whose held key repeats on purpose, and why. */
const REPEATS: Record<string, string> = {
  'device-screen': 'the device hears each repeat, as it would from its own keyboard',
  find: 'a held Enter goes from match to match, as in a browser’s own find',
}

const families = readdirSync(SOURCE).filter((family) =>
  existsSync(join(SOURCE, family, '.examples/preview.html')),
)

const FOCUSABLE = 'button, input, select, textarea, summary, [tabindex]'

/** Every control in the page and in the shadow roots in it, the first of each kind. */
const controls = (): HTMLElement[] => {
  const found = new Map<string, HTMLElement>()
  const walk = (root: Document | ShadowRoot): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.matches(FOCUSABLE) && element.tabIndex >= 0 && !element.matches(':disabled')) {
        const host = (element.getRootNode() as ShadowRoot).host?.localName ?? ''
        const kind = `${host} ${element.localName} ${element.getAttribute('part') ?? ''}`
        if (!found.has(kind)) {
          found.set(kind, element)
        }
      }
      if (element.shadowRoot) {
        walk(element.shadowRoot)
      }
    }
  }
  walk(document)
  return [...found.values()]
}

/** Waits for elements inside elements to draw, each of which draws after the one around it. */
const rendered = async (): Promise<void> => {
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((done) => setTimeout(done))
  }
}

/** What holds focus, inside whatever shadow root it is in. */
const focused = (): Element => {
  let at = document.activeElement ?? document.body
  while (at.shadowRoot?.activeElement) {
    at = at.shadowRoot.activeElement
  }
  return at
}

/**
 * One key event as a browser sends it, with the click it makes of a button, and
 * whether the control left the key's own work, such as a line break, to happen.
 */
const send = (key: string, repeat = false, init: KeyboardEventInit = {}): boolean => {
  const control = focused() as HTMLElement
  const made = (type: string): KeyboardEvent =>
    new KeyboardEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      key,
      repeat,
      ...init,
    })
  if (!control.dispatchEvent(made('keydown'))) {
    return false
  }
  if (key === 'Enter' && !init.isComposing) {
    if (control.dispatchEvent(made('keypress')) && control.localName === 'button') {
      control.click()
    }
  }
  return true
}

/** A press of a key, and then the same key held. */
const hold = (key: string): void => {
  for (const repeat of [false, true, true, true]) {
    send(key, repeat)
  }
}

let heard: string[] | undefined

/** What every element dispatches through, which is not always the global `EventTarget`. */
let target: EventTarget
let dispatch: EventTarget['dispatchEvent']

beforeAll(async () => {
  registerDom()
  await Promise.all(families.map((family) => import(join(SOURCE, family, 'index.ts'))))
  /* happy-dom follows a custom property that names itself until the stack runs
     out, and no style decides what a key does. */
  const computed = globalThis.getComputedStyle
  const orNothing = (read: () => unknown): unknown => {
    try {
      return read()
    } catch {
      return ''
    }
  }
  globalThis.getComputedStyle = (...asked) =>
    new Proxy(computed.apply(globalThis, asked), {
      get: (style, name) => {
        const value = orNothing(() => Reflect.get(style, name, style))
        return typeof value === 'function'
          ? (...given: unknown[]) => orNothing(() => value.apply(style, given))
          : value
      },
    })
  target = document.body
  while (!Object.hasOwn(target, 'dispatchEvent')) {
    target = Object.getPrototypeOf(target)
  }
  dispatch = target.dispatchEvent
  target.dispatchEvent = function (event: Event): boolean {
    if (heard && /^(click|submit|helix-)/.test(event.type)) {
      heard.push(event.type)
    }
    return dispatch.call(this, event)
  }
})

afterAll(() => {
  target.dispatchEvent = dispatch
})

/** What the hold did after the press, for each control and key that did anything. */
const held = async (family: string): Promise<string[]> => {
  const html = readFileSync(join(SOURCE, family, '.examples/preview.html'), 'utf8')
  const again: string[] = []
  for (let at = 0, total = 1; at < total; at++) {
    for (const key of ['Enter', ' ']) {
      await mount(html)
      await rendered()
      const reached = controls()
      total = reached.length
      const control = reached[at]
      if (!control) {
        break
      }
      control.focus()
      send(key, false)
      await rendered()
      heard = []
      for (let repeat = 0; repeat < 3; repeat++) {
        send(key, true)
      }
      if (heard.length > 0) {
        const part = control.getAttribute('part') ?? control.localName
        again.push(`${part}, ${key === ' ' ? 'Space' : key}: ${[...new Set(heard)].join(', ')}`)
      }
      heard = undefined
    }
  }
  return again
}

describe('a key held down', () => {
  test.each(families.filter((family) => !(family in REPEATS)))(
    'presses once in %s',
    async (family) => {
      expect(await held(family)).toEqual([])
    },
  )

  test.each([
    '<helix-menu label="L" open><helix-menu-item href="#a">A</helix-menu-item></helix-menu>',
    '<helix-drilldown label="L"><helix-drilldown-item href="#a">A</helix-drilldown-item></helix-drilldown>',
    '<helix-speed-dial label="L" open><helix-speed-dial-item href="#a">A</helix-speed-dial-item></helix-speed-dial>',
  ])('follows a link once in %s', async (html) => {
    let count = 0
    const host = await mount(html)
    await rendered()
    const row = host.querySelector('[href]')?.shadowRoot?.querySelector('a') as HTMLElement
    row.addEventListener('click', (event) => {
      event.preventDefault()
      count += 1
    })
    row.focus()
    for (const repeat of [false, true, true]) {
      row.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          key: ' ',
          repeat,
        }),
      )
    }
    expect(count).toBe(1)
  })

  /* A browser clicks a button as Space comes up, if the last `keydown` it got
     was left alone. So the press is left alone and the repeats are not. */
  test('of Space reaches a button as one press, and never as a repeat', async () => {
    await mount('<helix-button>Save</helix-button>')
    await rendered()
    controls()[0]?.focus()
    expect([send(' '), send(' ', true)]).toEqual([true, false])
  })

  test.each([
    '<helix-tag-group label="L"><helix-tag>A</helix-tag></helix-tag-group>',
    '<helix-table label="L" grid><helix-table-column>N</helix-table-column><helix-table-row><helix-table-cell>1</helix-table-cell></helix-table-row></helix-table>',
  ])('keeps scrolling the page with Space where Space presses nothing, in %s', async (html) => {
    await mount(html)
    await rendered()
    const stop = controls().at(-1) as HTMLElement
    stop.focus()
    expect([send(' '), send(' ', true)]).toEqual([true, true])
  })

  test.each(Object.keys(REPEATS))('repeats in %s, by design', async (family) => {
    expect(await held(family)).not.toEqual([])
  })
})

const FORM_FIELDS = [
  'helix-input',
  'helix-number-input',
  'helix-pin-input',
  'helix-combobox',
  'helix-date-input',
  'helix-time-input',
  'helix-color-input',
]

describe('a held Enter in a form', () => {
  const submits = async (field: string): Promise<number> => {
    let count = 0
    const form = await mount(`<form>${field}<helix-button type="submit">Send</helix-button></form>`)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      count += 1
    })
    await rendered()
    controls()[0]?.focus()
    hold('Enter')
    return count
  }

  test.each(FORM_FIELDS)('submits once from %s', async (tag) => {
    expect(await submits(`<${tag} label="L" name="n"></${tag}>`)).toBe(1)
  })
})

describe('what a held key still does', () => {
  test.each(['helix-textarea', 'helix-code-input'])('types line breaks in %s', async (tag) => {
    await mount(`<${tag} label="L"></${tag}>`)
    await rendered()
    controls()[0]?.focus()
    expect([send('Enter'), send('Enter', true), send(' ', true)]).toEqual([true, true, true])
  })

  test('reaches a page that listens for it, every time', async () => {
    let count = 0
    const host = await mount('<helix-button>Save</helix-button>')
    host.addEventListener('keydown', () => {
      count += 1
    })
    await rendered()
    controls()[0]?.focus()
    hold('Enter')
    expect(count).toBe(4)
  })

  test("clicks a page's own button in a Helix element each time", async () => {
    let count = 0
    await mount('<helix-card><button>Mine</button></helix-card>')
    await rendered()
    const own = document.querySelector('button') as HTMLButtonElement
    own.addEventListener('click', () => {
      count += 1
    })
    own.focus()
    hold('Enter')
    expect(count).toBe(4)
  })
})

describe('the press after a hold', () => {
  test('counts, wherever the key came up', async () => {
    let count = 0
    const host = await mount('<div><helix-button>Save</helix-button><input></div>')
    host.addEventListener('helix-press', () => {
      count += 1
    })
    await rendered()
    const [button, elsewhere] = controls() as [HTMLElement, HTMLElement]
    button.focus()
    hold('Enter')
    /* No key comes up here: it did in the field, or in another window. */
    elsewhere.focus()
    button.focus()
    send('Enter')
    expect(count).toBe(2)
  })

  test('counts after an Enter that ended a composed word', async () => {
    const host = (await mount(
      '<helix-combobox label="L"><helix-option value="x">Xylo</helix-option></helix-combobox>',
    )) as HTMLElement & { value: string }
    await rendered()
    const control = part(host, 'control') as HTMLInputElement
    control.focus()
    control.value = 'x'
    control.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    await rendered()
    send('Enter', false, { isComposing: true })
    send('Enter', true)
    await rendered()
    expect(host.value).toBe('')
    send('Enter')
    await rendered()
    expect(host.value).toBe('x')
  })
})
