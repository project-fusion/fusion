import { afterEach, describe, expect, jest, spyOn, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { auditChildren } from './audit-children-off.js'

/**
 * Which module `#audit-children` is in each build.
 *
 * The same three ways as `#audit-name`, which `audit-name-off.pure.spec.ts`
 * describes. These ask what each build gets.
 */
const core = fileURLToPath(new URL('../../..', import.meta.url))

/** The file `#audit-children` resolves to from core's source, under these conditions. */
const resolved = (...conditions: string[]): string => {
  const run = Bun.spawnSync(
    [
      process.execPath,
      ...conditions.flatMap((one) => ['--conditions', one]),
      '-e',
      'console.log(import.meta.resolve("#audit-children"))',
    ],
    { cwd: core },
  )
  return run.stdout.toString().trim().split('/helix/core/')[1] ?? run.stderr.toString()
}

describe('the unregistered-child audit by build', () => {
  test('a development build takes the audit, and any other build the short one', () => {
    expect(resolved('development')).toBe('src/utils/audit-children/audit-children.ts')
    expect(resolved('helix-development')).toBe('src/utils/audit-children/audit-children.ts')
    expect(resolved()).toBe('src/utils/audit-children/audit-children-off.ts')
  })
})

describe('the production audit', () => {
  const globals = globalThis as Record<string, unknown>
  /* What another spec in the process registered, given back after each test. */
  const names = ['window', 'customElements'] as const
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globals, name))
  const stand = (name: (typeof names)[number], value: unknown): void => {
    Object.defineProperty(globals, name, { configurable: true, value, writable: true })
  }

  afterEach(() => {
    jest.useRealTimers()
    names.forEach((name, index) => {
      const found = before[index]
      if (found) {
        Object.defineProperty(globals, name, found)
      } else {
        delete globals[name]
      }
    })
  })

  /** What the console is told about a styled host that holds `tag`, once five seconds are up. */
  const told = (registered: boolean): string[] => {
    jest.useFakeTimers()
    const known = new Set<string>()
    stand('window', {})
    stand('customElements', {
      get: (tag: string) => (known.has(tag) ? class {} : undefined),
    })
    const printed = spyOn(console, 'warn').mockImplementation(() => {})
    class Host {
      static tier = 'helix-'
      isConnected = true
      localName = 'helix-select'
      querySelector = () => ({})
    }
    const host = new Host() as unknown as HTMLElement
    auditChildren(host, 'option', 'option', 'it offers no choices')
    auditChildren(host, 'option', 'option', 'it offers no choices')
    jest.advanceTimersByTime(4000)
    /* A chunk that lands late, before the five seconds are up. */
    if (registered) {
      known.add('helix-option')
    }
    jest.advanceTimersByTime(2000)
    const lines = printed.mock.calls.map(([line]) => String(line))
    printed.mockRestore()
    return lines
  }

  test('says nothing where the child arrives in time', () => {
    expect(told(true)).toEqual([])
  })

  test('names the import once where it never does', () => {
    expect(told(false)).toEqual([
      "<helix-option> in <helix-select> is not registered, so it offers no choices. Import '@fusion.dev/helix/option'.",
    ])
  })

  test('does nothing on a server', () => {
    expect(
      auditChildren({} as unknown as HTMLElement, 'option', 'option', 'it lists nothing'),
    ).toBeUndefined()
  })
})
