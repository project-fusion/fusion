import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import { containTab } from './contain-tab.js'

const SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'

let own: PropertyDescriptor | undefined

beforeAll(() => {
  registerDom()
  own = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
})

afterEach(() => {
  if (own) {
    Object.defineProperty(navigator, 'userAgent', own)
  } else {
    delete (navigator as unknown as Record<string, unknown>).userAgent
  }
})

/** Presses Tab on `from`, and says where focus went, or that the browser was left to move it. */
const press = (agent: string, markup: string, from: string, shiftKey = false): string => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: agent })
  document.body.innerHTML = `<div id="surface" tabindex="-1">${markup}</div>`
  const surface = document.getElementById('surface') as HTMLElement
  ;(document.getElementById(from) as HTMLElement).focus()
  const event = new KeyboardEvent('keydown', { cancelable: true, key: 'Tab', shiftKey })
  containTab(event, surface)
  return event.defaultPrevented ? (document.activeElement?.id ?? '') : 'browser'
}

const FORM = '<input id="name"><button id="cancel">Cancel</button><button id="save">Save</button>'

describe('containTab in every browser', () => {
  for (const agent of [CHROME, SAFARI]) {
    const name = agent === CHROME ? 'Chrome' : 'Safari'

    test(`${name}: wraps at both ends`, () => {
      expect(press(agent, FORM, 'save')).toBe('name')
      expect(press(agent, FORM, 'name', true)).toBe('save')
      expect(press(agent, FORM, 'surface', true)).toBe('save')
    })

    test(`${name}: keeps focus where it is with nowhere to go`, () => {
      expect(press(agent, '<p>Words</p>', 'surface')).toBe('surface')
      expect(press(agent, '<button id="only">OK</button>', 'only')).toBe('only')
    })

    test(`${name}: leaves the move to the browser while a field is ahead`, () => {
      expect(press(agent, `<input id="first">${FORM}`, 'first')).toBe('browser')
    })
  }
})

describe('containTab where Safari may pass over what is left', () => {
  test('goes to the next control, where Tab would have left the dialog', () => {
    expect(press(SAFARI, FORM, 'name')).toBe('cancel')
    expect(press(SAFARI, FORM, 'cancel')).toBe('save')
  })

  test('and back the same way', () => {
    const markup = '<button id="a">A</button><button id="b">B</button><input id="c">'
    expect(press(SAFARI, markup, 'c', true)).toBe('b')
  })

  test('from the dialog itself, to a switch that is its only control', () => {
    expect(press(SAFARI, '<button id="sw" role="switch">On</button>', 'surface')).toBe('sw')
  })

  test('but not from a native date, whose parts Tab goes through', () => {
    expect(press(SAFARI, '<input id="d" type="date"><button id="b">B</button>', 'd')).toBe(
      'browser',
    )
  })

  test('and never in another browser', () => {
    expect(press(CHROME, FORM, 'name')).toBe('browser')
  })
})
