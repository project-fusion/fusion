import { describe, expect, test } from 'bun:test'
import {
  checksBegan,
  dayState,
  duration,
  emptyHistory,
  headline,
  lastDays,
  readStatus,
  recentIncidents,
  share,
  uptime,
} from './status'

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

describe('lastDays', () => {
  test('gives 90 days ending today, oldest first, with gaps for days without probes', () => {
    const days = lastDays(
      [{ day: '2026-12-13', ok: 10, total: 10 }],
      Date.parse('2026-12-13T12:00:00Z'),
    )
    expect(days).toHaveLength(90)
    expect(days[0]).toEqual({ day: '2026-09-15' })
    expect(days[89]).toEqual({ day: '2026-12-13', ok: 10, total: 10 })
  })
})

describe('uptime', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')

  test('names the day the checks began while they are younger than 90', () => {
    const days = [
      { day: '2026-12-08', ok: 0, total: 0 },
      { day: '2026-12-09', ok: 284, total: 284 },
      { day: '2026-12-22', ok: 228, total: 228 },
    ]
    expect(uptime(days, now)).toBe('100% uptime since December 9')
  })

  test('names 90 days once the checks fill them, and counts no day before', () => {
    const days = [
      { day: '2026-09-01', ok: 0, total: 288 },
      { day: '2026-12-22', ok: 288, total: 288 },
    ]
    expect(uptime(days, now)).toBe('100% uptime over 90 days')
    expect(uptime([{ day: '2026-09-24', ok: 1, total: 1 }], now)).toBe('100% uptime over 90 days')
    expect(uptime([{ day: '2026-09-25', ok: 1, total: 1 }], now)).toBe(
      '100% uptime since September 25',
    )
  })

  test('an answer of 30 days says so, and names no day as the first', () => {
    expect(uptime([{ day: '2026-11-23', ok: 1, total: 1 }], now)).toBe('100% uptime over 30 days')
    expect(uptime([{ day: '2026-11-22', ok: 1, total: 1 }], now)).toBe('100% uptime over 30 days')
    expect(uptime([{ day: '2026-11-24', ok: 1, total: 1 }], now)).toBe(
      '100% uptime since November 24',
    )
  })

  test('a phone gets the figure for the 30 days it draws', () => {
    const days = [
      { day: '2026-10-01', ok: 0, total: 288 },
      { day: '2026-11-23', ok: 288, total: 288 },
      { day: '2026-12-22', ok: 287, total: 288 },
    ]
    expect(uptime(days, now, 30)).toBe('99.82% uptime over 30 days')
    expect(uptime([{ day: '2026-12-09', ok: 1, total: 1 }], now, 30)).toBe(
      '100% uptime since December 9',
    )
  })

  test('says when there is nothing to count', () => {
    expect(uptime([], now)).toBe('No checks yet')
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

describe('checksBegan', () => {
  test('is the first day any component has probes for', () => {
    expect(
      checksBegan({
        at: '2026-12-13T00:00:00Z',
        components: [
          { days: [{ day: '2026-12-11', ok: 1, total: 1 }], name: 'App', state: 'up' },
          {
            days: [
              { day: '2026-12-08', ok: 0, total: 0 },
              { day: '2026-12-09', ok: 2, total: 2 },
            ],
            name: 'API',
            state: 'up',
          },
        ],
      }),
    ).toBe('2026-12-09')
    expect(checksBegan({ at: '2026-12-13T00:00:00Z', components: [] })).toBeNull()
  })
})

describe('emptyHistory', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  const status = (ok: number) => ({
    at: '2026-12-22T12:00:00Z',
    components: [
      { days: [{ day: '2026-12-09', ok: 288, total: 288 }], name: 'App', state: 'up' as const },
      { days: [{ day: '2026-12-20', ok, total: 288 }], name: 'API', state: 'up' as const },
    ],
  })

  test('says there were no incidents only while every day answered', () => {
    expect(emptyHistory(status(288), now, true)).toBe(
      'No incidents since checks began on December 9, 2026.',
    )
    expect(emptyHistory(status(288), Date.parse('2027-04-01T12:00:00Z'), true)).toBe(
      'No incidents in the last 90 days.',
    )
  })

  test('speaks of reports alone once a day failed, in part or whole', () => {
    for (const ok of [287, 0]) {
      expect(emptyHistory(status(ok), now, true)).toBe('No incident reports in the last 90 days.')
    }
  })

  test('claims nothing with no status or no checks', () => {
    const none = 'No incident reports in the last 90 days.'
    expect(emptyHistory(null, now, true)).toBe(none)
    expect(emptyHistory({ at: '2026-12-22T12:00:00Z', components: [] }, now, true)).toBe(none)
  })

  test('says so when the reports themselves could not be read', () => {
    expect(emptyHistory(status(288), now, false)).toContain('could not be read')
  })
})

describe('recentIncidents', () => {
  const now = Date.parse('2026-12-13T12:00:00Z')
  test('keeps the last 90 days and anything ongoing, newest first', () => {
    const old = { id: 'old', resolved: '2026-08-01T01:00:00Z', started: '2026-08-01T00:00:00Z' }
    const open = { id: 'open', started: '2026-07-01T00:00:00Z' }
    const recent = {
      id: 'recent',
      resolved: '2026-12-10T01:00:00Z',
      started: '2026-12-10T00:00:00Z',
    }
    expect(recentIncidents([old, open, recent], now).map(({ id }) => id)).toEqual([
      'recent',
      'open',
    ])
  })
})

describe('duration', () => {
  test('says the length in the units that fit it', () => {
    expect(duration('2026-12-10T00:00:00Z', '2026-12-10T00:45:00Z')).toBe('45 minutes')
    expect(duration('2026-12-10T00:00:00Z', '2026-12-10T01:00:00Z')).toBe('1 hour')
    expect(duration('2026-12-10T00:00:00Z', '2026-12-10T02:10:00Z')).toBe('2 hours 10 minutes')
    expect(duration('2026-12-10T00:00:00Z', '2026-12-13T00:00:00Z')).toBe('3 days')
  })
})
