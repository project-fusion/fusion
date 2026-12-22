import { afterEach, describe, expect, mock, test } from 'bun:test'

/*
 * The builder's list is generated into a build and not committed, so this
 * stands a short one in its place, with a family that has two weights.
 */
mock.module('@/content/faces/faces.generated', () => ({
  GOOGLE_FACES: [
    ['Noto Sans JP', '400;500;600', 0],
    ['Old Face', '400;600', 2],
  ],
}))

const { GET } = await import('../../app/design/theme/faces/[face]/[file]/route')

const FILE = 'https://fonts.gstatic.com/s/oldface/v3/abc.woff2'
/** What a WOFF2 file starts with, and then anything. */
const FONT = 'wOF2font'
const sheetOf = (address: string) =>
  `@font-face { font-family: 'Old Face'; src: url(${address}) format('woff2'); }`

const real = globalThis.fetch
const asked: { address: string; init: RequestInit | undefined }[] = []
const answer = (respond: (address: string) => Response) => {
  asked.length = 0
  globalThis.fetch = ((address: string, init?: RequestInit) => {
    asked.push({ address: String(address), init })
    return Promise.resolve(respond(String(address)))
  }) as typeof fetch
}
const google = (address: string) =>
  new Response(address.startsWith('https://fonts.googleapis.com/') ? sheetOf(FILE) : FONT)

const get = (face: string, file: string) =>
  GET(new Request('https://fusion.dev/'), { params: Promise.resolve({ face, file }) })

afterEach(() => {
  globalThis.fetch = real
})

describe('the theme builder’s typefaces', () => {
  test('a family outside the list is refused, and nothing is asked', async () => {
    answer(google)
    for (const face of ['comic-sans', 'Old Face', '..', 'https://example.com', '']) {
      expect((await get(face, 'face.css')).status).toBe(404)
    }
    expect(asked).toEqual([])
  })

  test('a whole family is asked for the weights the list gives it, with a limit on the wait', async () => {
    answer(google)
    const response = await get('old-face', 'face.css')
    const url = new URL(asked[0]?.address ?? '')
    expect(url.origin + url.pathname).toBe('https://fonts.googleapis.com/css2')
    expect(url.searchParams.get('family')).toBe('Old Face:wght@400;600')
    expect(asked[0]?.init?.signal).toBeInstanceOf(AbortSignal)
    expect(asked[0]?.init?.redirect).toBe('error')
    const css = await response.text()
    expect(css).not.toContain('https:')
    expect(css).toMatch(/url\([0-9a-f]{20}\.woff2\)/)
    expect(response.headers.get('cache-control')).toContain('max-age=86400')
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
  })

  test('a file is served by the name its stylesheet gives it, and by no other', async () => {
    answer(google)
    const name = (await (await get('old-face', 'face.css')).text()).match(
      /[0-9a-f]{20}\.woff2/,
    )?.[0]
    const file = await get('old-face', name ?? '')
    expect(await file.text()).toBe(FONT)
    expect(file.headers.get('content-type')).toBe('font/woff2')
    expect(file.headers.get('cache-control')).toContain('immutable')
    expect(asked.at(-1)?.address).toBe(FILE)

    asked.length = 0
    expect((await get('old-face', `${'0'.repeat(20)}.woff2`)).status).toBe(404)
    expect(asked.map((one) => new URL(one.address).host)).toEqual(['fonts.googleapis.com'])
    asked.length = 0
    expect((await get('old-face', 'https://example.com/a.woff2')).status).toBe(404)
    expect(asked).toEqual([])
  })

  test('a sample holds its font, and asks for two letters at one weight', async () => {
    answer(google)
    const css = await (await get('old-face', 'sample.css')).text()
    const url = new URL(asked[0]?.address ?? '')
    expect(url.searchParams.get('family')).toBe('Old Face:wght@400')
    expect(url.searchParams.get('text')).toBe('Ag')
    expect(css).toContain(`url(data:font/woff2;base64,${btoa(FONT)})`)
  })

  test('a file that is not a font is refused, and one limit covers every fetch', async () => {
    answer(google)
    const name = (await (await get('old-face', 'face.css')).text()).match(
      /[0-9a-f]{20}\.woff2/,
    )?.[0]
    answer((address) => (address === FILE ? new Response('<html>') : google(address)))
    expect((await get('old-face', name ?? '')).status).toBe(404)
    expect(asked).toHaveLength(2)
    expect(asked[1]?.init?.signal).toBe(asked[0]?.init?.signal)
    expect((await get('old-face', 'sample.css')).status).toBe(502)
  })

  test('a stylesheet that names another host is refused', async () => {
    for (const address of [
      'https://example.com/a.woff2',
      'http://fonts.gstatic.com/a',
      '//x.dev/a',
    ]) {
      answer(() => new Response(sheetOf(address)))
      expect((await get('old-face', 'face.css')).status).toBe(502)
      expect((await get('old-face', 'sample.css')).status).toBe(502)
      expect(asked.every((one) => one.address.startsWith('https://fonts.googleapis.com/'))).toBe(
        true,
      )
    }
  })

  test('too large an answer, a refusal, and a silence are failures, and none is kept', async () => {
    const answers: (() => Response)[] = [
      () => new Response(`@font-face${' '.repeat(1_000_001)}`),
      () => new Response(null, { status: 500 }),
      () => {
        throw new DOMException('The operation timed out.', 'TimeoutError')
      },
    ]
    for (const respond of answers) {
      answer(respond)
      const response = await get('old-face', 'face.css')
      expect(response.status).toBe(502)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  })
})
