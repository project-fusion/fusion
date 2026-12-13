import { describe, expect, test } from 'bun:test'
import { blockedSource, pagePath, toEvents } from './csp-report'

const at = '2026-12-13T12:00:00.000Z'

describe('pagePath', () => {
  test('keeps the path and drops the query and fragment', () => {
    expect(pagePath('https://fusion.dev/design/sandbox?e=abc#top')).toBe('/design/sandbox')
    expect(pagePath('not a url')).toBe('unknown')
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

  test('a body of anything else is no events', () => {
    expect(toEvents(null, at)).toEqual([])
    expect(toEvents({ nope: 1 }, at)).toEqual([])
    expect(toEvents('text', at)).toEqual([])
  })
})
