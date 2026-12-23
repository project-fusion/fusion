import { describe, expect, test } from 'bun:test'
import { blockedSource, pagePath, perMinute, toEvents } from './csp-report'

const at = '2026-12-13T12:00:00.000Z'

describe('pagePath', () => {
  test('keeps the path and drops the query and fragment', () => {
    expect(pagePath('https://fusion.dev/design/sandbox?e=abc#top')).toBe('/design/sandbox')
  })

  test('is null for a page that is not on fusion.dev over HTTP(S)', () => {
    expect(pagePath('not a url')).toBeNull()
    expect(pagePath('https://evil.example/')).toBeNull()
    expect(pagePath('foo:<img src=x onerror=alert(1)>')).toBeNull()
  })
})

describe('blockedSource', () => {
  test('keeps an origin or a keyword, never the full address', () => {
    expect(blockedSource('https://evil.example/x.js?token=secret')).toBe('https://evil.example')
    expect(blockedSource('inline')).toBe('inline')
    expect(blockedSource('')).toBe('inline')
    expect(blockedSource('eval')).toBe('eval')
    expect(blockedSource('data:image/png;base64,AAAA')).toBe('data')
    expect(blockedSource('blob')).toBe('blob')
    expect(blockedSource('not a url')).toBe('other')
    expect(blockedSource('foo:bar')).toBe('other')
    expect(blockedSource(`https://${'a'.repeat(300)}.example/`)).toHaveLength(100)
  })
})

describe('toEvents', () => {
  test('reads the older csp-report shape', () => {
    expect(
      toEvents(
        {
          'csp-report': {
            'blocked-uri': 'https://cdn.example/a.js',
            disposition: 'report',
            'document-uri': 'https://fusion.dev/insights?q=1',
            'effective-directive': 'script-src-elem',
          },
        },
        at,
        'abc123',
      ),
    ).toEqual([
      {
        at,
        count: 1,
        level: 'error',
        location: '/insights',
        message: 'Would block https://cdn.example under script-src-elem',
        release: 'abc123',
        type: 'csp script-src-elem',
      },
    ])
  })

  test('reads the Reporting API shape, counts repeats, and skips other report types', () => {
    const one = {
      body: {
        blockedURL: 'https://cdn.example/a.js',
        disposition: 'report',
        documentURL: 'https://fusion.dev/',
        effectiveDirective: 'script-src-elem',
      },
      type: 'csp-violation',
      url: 'https://fusion.dev/',
    }
    const events = toEvents([one, one, { body: {}, type: 'deprecation' }], at)
    expect(events).toHaveLength(1)
    expect(events[0]?.count).toBe(2)
    expect(events[0]?.location).toBe('/')
  })

  test('counts at most 100, and skips pages that are not ours', () => {
    const one = {
      body: {
        blockedURL: 'https://cdn.example/a.js',
        disposition: 'report',
        documentURL: 'https://fusion.dev/',
        effectiveDirective: 'script-src-elem',
      },
      type: 'csp-violation',
    }
    const elsewhere = { ...one, body: { ...one.body, documentURL: 'https://evil.example/' } }
    const events = toEvents([...Array.from({ length: 150 }, () => one), elsewhere], at)
    expect(events).toHaveLength(1)
    expect(events[0]?.count).toBe(100)
  })

  test('a body of anything else is no events', () => {
    expect(toEvents(null, at)).toEqual([])
    expect(toEvents({ nope: 1 }, at)).toEqual([])
    expect(toEvents('text', at)).toEqual([])
  })
})

test('takes so many a minute, and starts again the next', () => {
  const room = perMinute(2)
  expect([room(0), room(1), room(59_999), room(60_000)]).toEqual([true, true, false, true])
})
