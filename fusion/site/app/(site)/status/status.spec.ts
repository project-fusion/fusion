import { describe, expect, test } from 'bun:test'
import { dayState, headline, lastThirtyDays, readStatus, share } from './status'

describe('share', () => {
  test('rounds down, so a miss never reads as 100%', () => {
    expect(share([{ day: '2026-12-12', ok: 288, total: 288 }])).toBe('100%')
    expect(share([{ day: '2026-12-12', ok: 287, total: 288 }])).toBe('99.65%')
    expect(share([{ day: '2026-12-12', ok: 8639, total: 8640 }])).toBe('99.98%')
  })

  test('no probes is null', () => {
    expect(share([])).toBeNull()
  })
})

describe('lastThirtyDays', () => {
  test('gives 30 days ending today, oldest first, with gaps for days without probes', () => {
    const days = lastThirtyDays(
      [{ day: '2026-12-13', ok: 10, total: 10 }],
      Date.parse('2026-12-13T12:00:00Z'),
    )
    expect(days).toHaveLength(30)
    expect(days[0]).toEqual({ day: '2026-11-14' })
    expect(days[29]).toEqual({ day: '2026-12-13', ok: 10, total: 10 })
  })
})

describe('dayState', () => {
  test('reads each day', () => {
    expect(dayState({ day: 'x' })).toBe('none')
    expect(dayState({ day: 'x', ok: 3, total: 3 })).toBe('up')
    expect(dayState({ day: 'x', ok: 2, total: 3 })).toBe('partial')
    expect(dayState({ day: 'x', ok: 0, total: 3 })).toBe('down')
  })
})

describe('headline', () => {
  const at = '2026-12-13T12:00:00Z'
  test('says what is true of every component', () => {
    expect(headline(null)).toBe('The status could not be read.')
    expect(headline({ at, components: [{ days: [], name: 'App', state: 'up' }] })).toBe(
      'Every service is answering.',
    )
    expect(
      headline({
        at,
        components: [
          { days: [], name: 'App', state: 'unknown' },
          { days: [], name: 'API', state: 'down' },
        ],
      }),
    ).toBe('Some services are not answering.')
  })
})

describe('readStatus', () => {
  test('an error, a refusal or a wrong shape reads as null', async () => {
    expect(
      await readStatus((() => Promise.reject(new Error('down'))) as unknown as typeof fetch),
    ).toBeNull()
    expect(
      await readStatus((() =>
        Promise.resolve(new Response('', { status: 503 }))) as unknown as typeof fetch),
    ).toBeNull()
    expect(
      await readStatus((() =>
        Promise.resolve(Response.json({ nope: 1 }))) as unknown as typeof fetch),
    ).toBeNull()
  })
})
