import { describe, expect, test } from 'bun:test'
import config from '../../next.config'
import { CONTENT_POLICY, contentPolicy, directivesOf } from './content-policy'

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
      'https://s3.amazonaws.com',
      'https://basemap.nationalmap.gov',
      'https://app.fusion.dev',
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
      value: "frame-ancestors 'self'",
    })
    expect(frame?.headers).toContainEqual({
      key: 'Content-Security-Policy-Report-Only',
      value: CONTENT_POLICY,
    })
  })
})
