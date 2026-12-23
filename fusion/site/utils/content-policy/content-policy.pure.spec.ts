import { describe, expect, test } from 'bun:test'
import { getFamilies } from '../../content/catalog/catalog'
import config from '../../next.config'
import {
  CONTENT_POLICY,
  contentPolicy,
  directivesOf,
  FRAME_POLICY,
  RESTRICTED_FRAME_POLICY,
} from './content-policy'

const directives = directivesOf(contentPolicy(false))

describe('CONTENT_POLICY', () => {
  test('runs script from this origin only, and never evaluates strings', () => {
    expect(directives.get('script-src')).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'wasm-unsafe-eval'",
    ])
    expect(CONTENT_POLICY).not.toContain("'unsafe-eval'")
  })

  test('sends data to the named origins only', () => {
    expect(directives.get('connect-src')).toEqual([
      "'self'",
      'https://tiles.fusion.dev',
      'https://tiles.openfreemap.org',
      'https://s3.amazonaws.com/elevation-tiles-prod/',
      'https://basemap.nationalmap.gov',
      'https://app.fusion.dev',
      'https://console.fusion.dev',
    ])
    expect(directives.get('default-src')).toEqual(["'self'"])
    expect(directives.get('form-action')).toEqual(["'self'"])
  })

  test('is framed by this origin only, and embeds no plugin', () => {
    expect(directives.get('frame-ancestors')).toEqual(["'self'"])
    expect(directives.get('object-src')).toEqual(["'none'"])
    expect(directives.get('base-uri')).toEqual(["'self'"])
  })

  test('lets React evaluate code under next dev alone', () => {
    expect(directivesOf(contentPolicy(true)).get('script-src')).toContain("'unsafe-eval'")
    expect(contentPolicy(false)).not.toContain("'unsafe-eval'")
    expect(CONTENT_POLICY).toBe(contentPolicy(false))
  })

  test('reports what it blocks', () => {
    expect(directives.get('report-uri')).toEqual(['/csp-report'])
    expect(directives.get('report-to')).toEqual(['csp'])
  })
})

describe('the image service', () => {
  test("resizes the site's own pictures and nothing else", () => {
    expect(config.images?.localPatterns).toEqual([{ pathname: '/media/**', search: '' }])
  })
})

describe('the headers', () => {
  test('every page is sent the policy enforced, and not report-only', async () => {
    const rules = (await config.headers?.()) ?? []
    const every = rules.find(
      (rule) =>
        rule.source === '/:path*' && rule.headers.some((h) => h.key === 'Permissions-Policy'),
    )
    const policy = every?.headers.filter((h) => h.key === 'Content-Security-Policy')
    expect(policy).toEqual([{ key: 'Content-Security-Policy', value: CONTENT_POLICY }])
    expect(every?.headers.some((h) => h.key === 'Content-Security-Policy-Report-Only')).toBe(false)
  })
})

describe('the sandbox frame', () => {
  test('keeps the policy report-only, and is framed by this origin only', async () => {
    const rules = (await config.headers?.()) ?? []
    const frame = rules.find((rule) => rule.source === '/sandbox/frame.html')
    expect(frame?.headers).toContainEqual({
      key: 'Content-Security-Policy',
      value: FRAME_POLICY,
    })
    expect(frame?.headers).toContainEqual({
      key: 'Content-Security-Policy-Report-Only',
      value: CONTENT_POLICY,
    })
  })

  test('a form in it raises submit and is never sent', () => {
    expect(FRAME_POLICY).toBe("frame-ancestors 'self'; form-action 'none'")
  })

  describe('for an example that is not ours', () => {
    const policy = directivesOf(RESTRICTED_FRAME_POLICY)

    test('is the policy its document is served with, enforced', async () => {
      const rules = (await config.headers?.()) ?? []
      const page = rules.find((rule) => rule.source === '/sandbox/restricted.html')
      expect(page?.headers).toContainEqual({
        key: 'Content-Security-Policy',
        value: RESTRICTED_FRAME_POLICY,
      })
    })

    test('sends to no address our own examples do not use', () => {
      expect(policy.get('default-src')).toEqual(["'none'"])
      expect(policy.get('form-action')).toEqual(["'none'"])
      expect(policy.get('base-uri')).toEqual(["'none'"])
      expect(policy.get('connect-src')).toEqual([
        "'self'",
        'https://tiles.fusion.dev',
        'https://tiles.openfreemap.org',
        'https://s3.amazonaws.com/elevation-tiles-prod/',
        'https://basemap.nationalmap.gov',
      ])
      for (const sources of policy.values()) {
        expect(sources.filter((one) => ['*', 'http:', 'https:'].includes(one))).toEqual([])
      }
    })

    /* An edit of one of our examples has to draw as the example does. */
    test('loads every picture and film our examples load', () => {
      const allowed = [...policy.values()].flat()
      const missing = getFamilies()
        .flatMap((family) => family.examples)
        .flatMap((one) => [...one.html.matchAll(/\b(?:src|poster)="(https:\/\/[^"/]+)[^"]*"/g)])
        .map((match) => match[1] as string)
        /* `example.invalid` is there to fail to load. */
        .filter((host) => host !== 'https://example.invalid')
        .filter((host) => !allowed.some((source) => source.startsWith(host)))
      expect([...new Set(missing)]).toEqual([])
    })
  })
})
