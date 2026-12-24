import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { copyRoles } from './copy-roles.js'

/* Stand-ins for the platform's two classes, since the copy patches their
   prototypes for good and a page of specs shares them. */
class Internals {
  #role: string | null = null
  #selected: string | null = null
  get role(): string | null {
    return this.#role
  }
  set role(value: string | null) {
    this.#role = value
  }
  get ariaSelected(): string | null {
    return this.#selected
  }
  set ariaSelected(value: string | null) {
    this.#selected = value
  }
}

class Host {
  readonly attributes = new Map<string, string>()
  attachInternals(): Internals {
    return new Internals()
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }
}

const stood = {
  document: { readyState: 'complete' },
  ElementInternals: Internals,
  HTMLElement: Host,
}
const globals = globalThis as Record<string, unknown>
const before = new Map(Object.keys(stood).map((name) => [name, globals[name]]))

beforeAll(() => {
  Object.assign(globals, stood)
  /* From its text, which is how Playwright hands it to a page. */
  new Function(`(${copyRoles.toString()})()`)()
})

afterAll(() => {
  for (const [name, value] of before) {
    if (value === undefined) {
      delete globals[name]
    } else {
      globals[name] = value
    }
  }
})

const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time))

describe('copyRoles', () => {
  test('writes the role and states a second after the page loads, and keeps them in step', async () => {
    const host = new Host()
    const own = new Host()
    own.setAttribute('role', 'note')
    const internals = host.attachInternals()
    internals.role = 'option'
    internals.ariaSelected = 'false'
    own.attachInternals().role = 'option'
    await wait(100)
    expect([...host.attributes]).toEqual([])
    await wait(1000)
    expect(Object.fromEntries(host.attributes)).toEqual({
      'aria-selected': 'false',
      role: 'option',
    })
    internals.ariaSelected = 'true'
    await wait(0)
    expect(host.getAttribute('aria-selected')).toBe('true')
    internals.ariaSelected = null
    await wait(0)
    expect(host.getAttribute('aria-selected')).toBeNull()
    expect(own.getAttribute('role')).toBe('note')
  })
})
