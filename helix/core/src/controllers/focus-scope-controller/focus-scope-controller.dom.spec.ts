import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { ReactiveController, ReactiveControllerHost } from 'lit'
import { FocusScopeController } from './focus-scope-controller.js'

beforeAll(() => {
  registerDom()
})

const made: HTMLElement[] = []
afterEach(() => {
  for (const one of made.splice(0)) {
    one.remove()
  }
})

/* A host holding an opener and a surface with three buttons, driven by hand. */
const setup = (options: { contain?: boolean; start?: 'first' | 'surface' } = {}) => {
  const host = document.createElement('div') as unknown as HTMLElement & ReactiveControllerHost
  host.innerHTML = `<button id="opener">Open</button>
    <div id="surface" tabindex="-1"><button id="a">A</button><button id="b">B</button></div>`
  document.body.append(host)
  made.push(host)
  let controller: ReactiveController | undefined
  ;(host as unknown as { addController: (one: ReactiveController) => void }).addController = (
    one,
  ) => {
    controller = one
  }
  const surface = host.querySelector('#surface') as HTMLElement
  const scope = new FocusScopeController(host, {
    contain: () => options.contain ?? false,
    contents: () => [...surface.children],
    ...(options.start ? { start: options.start } : {}),
    surface: () => surface,
  })
  controller?.hostConnected?.()
  const opener = host.querySelector('#opener') as HTMLElement
  const tab = (shiftKey = false): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'Tab',
      shiftKey,
    })
    ;(document.activeElement ?? host).dispatchEvent(event)
    return event
  }
  return { host, opener, scope, surface, tab }
}

describe('a focus scope', () => {
  test('moves focus to the first control on the way in, and back on the way out', () => {
    const { opener, scope } = setup()
    opener.focus()
    scope.enter()
    expect(document.activeElement?.id).toBe('a')
    expect(scope.leave()).toBe(true)
    expect(document.activeElement).toBe(opener)
  })

  test('can start on the surface itself', () => {
    const { opener, scope, surface } = setup({ start: 'surface' })
    opener.focus()
    scope.enter()
    expect(document.activeElement).toBe(surface)
  })

  test('gives nothing back once focus has gone somewhere else', () => {
    const { opener, scope } = setup()
    opener.focus()
    scope.enter()
    const elsewhere = document.createElement('button')
    document.body.append(elsewhere)
    made.push(elsewhere)
    elsewhere.focus()
    expect(scope.leave()).toBe(false)
    expect(document.activeElement).toBe(elsewhere)
  })

  test('keeps Tab inside while containing, wrapping at both ends', () => {
    const { host, scope, tab } = setup({ contain: true })
    scope.enter()
    ;(host.querySelector('#b') as HTMLElement).focus()
    expect(tab().defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('a')
    expect(tab(true).defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('b')
  })

  test('leaves Tab alone when not containing', () => {
    const { host, scope, tab } = setup()
    scope.enter()
    ;(host.querySelector('#b') as HTMLElement).focus()
    expect(tab().defaultPrevented).toBe(false)
  })
})

/** A component whose stops are in its shadow root, and which does not delegate focus. */
const component = (...names: string[]): HTMLElement => {
  const host = document.createElement('div')
  host.attachShadow({ mode: 'open' }).innerHTML = names
    .map((name) => `<button id="${name}">${name}</button>`)
    .join('')
  return host
}

/** The deepest element with focus, by name. */
const focused = (): string | undefined => {
  const active = document.activeElement
  return (active?.shadowRoot?.activeElement ?? active)?.id
}

describe('a containing scope with a component at an end', () => {
  test('lets Shift+Tab go back into a component before the first plain control', () => {
    const { host, surface, tab } = setup({ contain: true })
    surface.prepend(component('day', 'month'))
    ;(host.querySelector('#a') as HTMLElement).focus()
    expect(tab(true).defaultPrevented).toBe(false)
  })

  test('and wraps from the last control to the first stop inside it, and back', () => {
    const { host, surface, tab } = setup({ contain: true })
    surface.prepend(component('day', 'month'))
    ;(host.querySelector('#b') as HTMLElement).focus()
    expect(tab().defaultPrevented).toBe(true)
    expect(focused()).toBe('day')
    expect(tab(true).defaultPrevented).toBe(true)
    expect(focused()).toBe('b')
  })

  test('lets Tab go through every stop of a component at the end before it wraps', () => {
    const { surface, tab } = setup({ contain: true })
    const last = component('hour', 'minute')
    surface.append(last)
    const inside = last.shadowRoot as ShadowRoot
    ;(inside.querySelector('#hour') as HTMLElement).focus()
    expect(tab().defaultPrevented).toBe(false)
    ;(inside.querySelector('#minute') as HTMLElement).focus()
    expect(tab().defaultPrevented).toBe(true)
    expect(focused()).toBe('a')
  })

  test('and goes from a control inside a stop back to that stop', () => {
    const { host, surface, tab } = setup({ contain: true })
    surface.insertAdjacentHTML(
      'afterbegin',
      '<div id="row" tabindex="0"><a id="in" href="#">In</a></div>',
    )
    ;(host.querySelector('#in') as HTMLElement).focus()
    expect(tab(true).defaultPrevented).toBe(false)
  })
})

describe('where a scope starts', () => {
  test('is the first stop inside a component, which a query on the page passes over', () => {
    const { opener, scope, surface } = setup()
    surface.prepend(component('day', 'month'))
    opener.focus()
    scope.enter()
    expect(focused()).toBe('day')
  })

  test('is taken from a control the browser chose past a component', () => {
    const { host, scope, surface } = setup()
    surface.prepend(component('day', 'month'))
    const picked = host.querySelector('#a') as HTMLElement
    picked.focus()
    expect(scope.begin(picked, {})).toBe(true)
    expect(focused()).toBe('day')
  })

  test('is found where the browser left focus on the surface', () => {
    const { scope, surface } = setup()
    surface.focus()
    expect(scope.begin(surface, {})).toBe(true)
    expect(focused()).toBe('a')
  })

  test('is not taken from a control the page focused since', () => {
    const { host, scope, surface } = setup()
    surface.prepend(component('day', 'month'))
    ;(host.querySelector('#b') as HTMLElement).focus()
    expect(scope.begin(host.querySelector('#a'), {})).toBe(false)
    expect(focused()).toBe('b')
  })

  test('nor from a heading the browser focused before the first control', () => {
    const { scope, surface } = setup()
    surface.insertAdjacentHTML('afterbegin', '<h2 id="title" tabindex="-1">Title</h2>')
    const title = surface.querySelector('#title') as HTMLElement
    title.focus()
    expect(scope.begin(title, {})).toBe(false)
    expect(focused()).toBe('title')
  })
})
