/**
 * The browser harness scopes its hooks the way `bun:test` does.
 *
 * Each case registers a small suite with the harness, claims it, runs it, and
 * reads what the hooks logged. A hook that ran outside its block shows up in
 * the log of a test it should never have touched.
 */
import { describe, expect, test } from 'bun:test'
import * as harness from './browser.js'

/** Runs everything registered with the harness since the last run. */
const run = (): Promise<harness.SpecResult[]> => harness.claim()()

describe('browser harness hooks', () => {
  test('a beforeEach in one block does not run for a sibling block', async () => {
    const seen: string[] = []
    let faked = false
    harness.describe('fakes the clock', () => {
      harness.beforeEach(() => {
        faked = true
      })
      harness.afterEach(() => {
        faked = false
      })
      harness.test('sees the fake', () => {
        seen.push(`first: ${faked}`)
      })
    })
    harness.describe('keeps the real clock', () => {
      harness.test('sees no fake', () => {
        seen.push(`second: ${faked}`)
      })
    })
    await run()
    expect(seen).toEqual(['first: true', 'second: false'])
  })

  test('an afterEach in one block does not run for a sibling block', async () => {
    const log: string[] = []
    harness.describe('one', () => {
      harness.afterEach(() => {
        log.push('after one')
      })
      harness.test('a', () => {
        log.push('a')
      })
    })
    harness.describe('two', () => {
      harness.test('b', () => {
        log.push('b')
      })
    })
    await run()
    expect(log).toEqual(['a', 'after one', 'b'])
  })

  test('a block nested inside a block runs the outer hooks, outer first', async () => {
    const log: string[] = []
    harness.describe('outer', () => {
      harness.beforeEach(() => {
        log.push('outer')
      })
      harness.describe('inner', () => {
        harness.beforeEach(() => {
          log.push('inner')
        })
        harness.test('nested', () => {
          log.push('test')
        })
      })
    })
    await run()
    expect(log).toEqual(['outer', 'inner', 'test'])
  })

  test('a beforeAll runs once, before the first test of its own block only', async () => {
    const log: string[] = []
    harness.describe('earlier', () => {
      harness.test('runs first', () => {
        log.push('earlier test')
      })
    })
    harness.describe('later', () => {
      harness.beforeAll(() => {
        log.push('before all')
      })
      harness.test('one', () => {
        log.push('one')
      })
      harness.test('two', () => {
        log.push('two')
      })
    })
    harness.describe('empty', () => {
      harness.beforeAll(() => {
        log.push('never')
      })
    })
    await run()
    expect(log).toEqual(['earlier test', 'before all', 'one', 'two'])
  })

  test('an afterAll runs after the last test of its block, inner block first', async () => {
    const log: string[] = []
    harness.describe('outer', () => {
      harness.afterAll(() => {
        log.push('after outer')
      })
      harness.describe('inner', () => {
        harness.afterAll(() => {
          log.push('after inner')
        })
        harness.test('a', () => {
          log.push('a')
        })
        harness.test('b', () => {
          log.push('b')
        })
      })
    })
    harness.describe('sibling', () => {
      harness.test('c', () => {
        log.push('c')
      })
    })
    await run()
    expect(log).toEqual(['a', 'b', 'after inner', 'after outer', 'c'])
  })

  test('a beforeAll that throws fails the tests of its block and no others', async () => {
    harness.describe('broken', () => {
      harness.beforeAll(() => {
        throw new Error('no clock')
      })
      harness.test('one', () => {})
      harness.test('two', () => {})
    })
    harness.describe('fine', () => {
      harness.test('three', () => {})
    })
    const results = await run()
    expect(results.map(({ error, name }) => [name, error])).toEqual([
      ['one', 'a beforeAll hook threw: no clock'],
      ['two', 'a beforeAll hook threw: no clock'],
      ['three', undefined],
    ])
  })

  test('a hook at the top level of one spec file does not run for the next file', async () => {
    const log: string[] = []
    harness.enterFile()
    harness.beforeEach(() => {
      log.push('first file hook')
    })
    harness.test('in the first file', () => {
      log.push('first')
    })
    harness.enterFile()
    harness.test('in the second file', () => {
      log.push('second')
    })
    await run()
    expect(log).toEqual(['first file hook', 'first', 'second'])
  })
})

test('`each` registers one test for a row, with its values in the name and the call', async () => {
  const seen: unknown[][] = []
  harness.describe.each([['Enter', { code: 13 }]] as const)('a key, %s', (_name, init) => {
    harness.test.each(['', 'multiple'])('in a field %s', (attributes) => {
      seen.push([init.code, attributes])
    })
  })
  harness.test.each([
    [1, 2],
    [3, 4],
  ])('%#: %d and %d is 100%%', (left, right) => {
    seen.push([left, right])
  })
  const results = await run()
  expect(results.map(({ name }) => name)).toEqual([
    'in a field ',
    'in a field multiple',
    '0: 1 and 2 is 100%',
    '1: 3 and 4 is 100%',
  ])
  expect(seen).toEqual([
    [13, ''],
    [13, 'multiple'],
    [1, 2],
    [3, 4],
  ])
})

describe('a test that runs out of time', () => {
  const wait = (time: number): Promise<void> => new Promise((done) => setTimeout(done, time))

  test('has stopped before the next one starts, and says how long each wait was', async () => {
    const log: string[] = []
    harness.test(
      'slow',
      async () => {
        await wait(90)
        log.push('slow ended')
      },
      60,
    )
    harness.test('next', () => {
      log.push('next')
    })
    const [slow, next] = await run()
    expect(log).toEqual(['slow ended', 'next'])
    expect(slow?.error).toMatch(
      /^timed out after 60ms\. The timer ran \d+ms late, the next frame came not within 60ms, and the test ended \d+ms later$/,
    )
    expect(next?.passed).toBe(true)
  })

  test('is left behind where it never ends', async () => {
    harness.test('stuck', () => new Promise(() => {}), 40)
    harness.test('next', () => {})
    const [stuck, next] = await run()
    expect(stuck?.error).toContain('and the test ended not within 40ms')
    expect(next?.passed).toBe(true)
  })

  test('says what a late test failed with', async () => {
    harness.test(
      'late',
      async () => {
        await wait(60)
        throw new Error('the real reason')
      },
      40,
    )
    const [late] = await run()
    expect(late?.error).toMatch(/and the test ended \d+ms later, with: the real reason$/)
  })

  test('is given up on by the real clock, where the test left a fake one behind', async () => {
    const original = globalThis.setTimeout
    harness.test(
      'fakes the clock',
      async () => {
        await wait(5)
        globalThis.setTimeout = (() => 0) as unknown as typeof setTimeout
        await new Promise(() => {})
      },
      40,
    )
    const [fakes] = await run().finally(() => {
      globalThis.setTimeout = original
    })
    expect(fakes?.error).toContain('and the test ended not within 40ms')
  })
})
