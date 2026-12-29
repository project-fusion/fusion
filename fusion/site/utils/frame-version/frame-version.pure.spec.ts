import { afterAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import { frameScript, frameScriptRules, VERSION_PLACEHOLDER, versionIn } from './frame-version'

const at = mkdtempSync(join(tmpdir(), 'frame-version-'))
afterAll(() => rmSync(at, { force: true, recursive: true }))

/** A build of the frame, as `build-frame.mjs` writes it, whose script is `version`. */
const built = (version: string) => {
  const file = join(at, `${version}.html`)
  writeFileSync(file, `<script>boot({"script":"./frame.js?v=${version}"})</script>`)
  return frameScriptRules(file)
}

/** Whether Next gives the year's header to `frame.js` with this query. */
const kept = (rules: ReturnType<typeof frameScriptRules>, query: Record<string, string>) =>
  rules.some(({ has }) => matchHas({ headers: {} } as IncomingMessage, query, has))

describe('the preview’s script', () => {
  const rules = built('e86e8a6a')

  test('is kept for a year at the address of this version', () => {
    expect(kept(rules, { v: 'e86e8a6a' })).toBe(true)
    expect(rules).toMatchObject([
      {
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
        source: '/sandbox/frame.js',
      },
    ])
  })

  test('is not kept with no version, an old one, or part of one', () => {
    for (const query of [{}, { v: '' }, { v: '61ce3e17' }, { v: 'e86e8a6' }, { v: 'e86e8a6a0' }]) {
      expect(kept(rules, query as Record<string, string>)).toBe(false)
    }
  })

  test('is kept at the next version, and no longer at this one, after a release', () => {
    const next = built('0a1b2c3d')
    expect(kept(next, { v: '0a1b2c3d' })).toBe(true)
    expect(kept(next, { v: 'e86e8a6a' })).toBe(false)
  })

  test('is started by the page at the address that is kept', () => {
    const address = new URL(frameScript(join(at, 'e86e8a6a.html')), 'https://site.test')
    expect(address.pathname).toBe(rules[0]?.source)
    expect(kept(rules, Object.fromEntries(address.searchParams))).toBe(true)
  })

  test('has no rule and no address where the frame is not built', () => {
    expect(frameScriptRules(join(at, 'missing.html'))).toEqual([])
    expect(frameScript(join(at, 'missing.html'))).toBe('')
  })
})

/* Reads what `turbo run frame` wrote, which this package's `test` waits for. */
describe('the built preview', () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  const release = JSON.parse(read('../../helix/core/package.json')).version as string
  const own = `globalThis.helixPreviewVersion??"${release}"`

  test('reports Helix’s version, from the script alone and from its document', () => {
    expect(read('public/sandbox/frame.js').split(own)).toHaveLength(2)
    for (const page of ['frame.html', 'restricted.html']) {
      expect(read(`public/sandbox/${page}`)).toContain(
        `window.helixPreviewVersion=${JSON.stringify(release)};`,
      )
    }
  })

  test('has an address that a new version alone does not change', () => {
    const versionless = read('public/sandbox/frame.js').replace(
      own,
      own.replace(release, VERSION_PLACEHOLDER),
    )
    const hash = createHash('sha256').update(versionless).digest('hex').slice(0, 8)
    expect(versionIn(read('public/sandbox/frame.html'))).toBe(hash)
  })
})
