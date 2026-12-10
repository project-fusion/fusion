import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, internalsOf, mount, registerDom } from '@fusion.dev/helix-testing/dom'

/* The row a reader is on: `aria-current` for the accessibility tree and a
   custom state for a stylesheet, since the row has no box and no part of its
   own to name. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Row = HTMLElement & { current?: string; updateComplete: Promise<unknown> }

const row = async (attributes: string): Promise<Row> =>
  (await mount(
    `<helix-headless-table-row ${attributes}><helix-headless-table-cell>Team</helix-headless-table-cell></helix-headless-table-row>`,
  )) as Row

describe('current', () => {
  test('bare means the current one of a set, said on the row and drawn from its state', async () => {
    const host = await row('current')
    expect(internalsOf(host)?.ariaCurrent).toBe('true')
    expect(hasState(host, 'current')).toBe(true)
  })

  test('takes the values aria-current takes', async () => {
    const host = await row('current="page"')
    expect(internalsOf(host)?.ariaCurrent).toBe('page')
  })

  test('a row that is not current says nothing, and false is not current', async () => {
    for (const host of [await row(''), await row('current="false"')]) {
      expect(internalsOf(host)?.ariaCurrent ?? null).toBeNull()
      expect(hasState(host, 'current')).toBe(false)
    }
  })

  test('is not written onto the host when set as a property', async () => {
    const host = await row('')
    host.current = 'true'
    await host.updateComplete
    expect(host.hasAttribute('current')).toBe(false)
    expect(hasState(host, 'current')).toBe(true)
  })
})
