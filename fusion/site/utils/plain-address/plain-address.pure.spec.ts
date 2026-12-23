import { describe, expect, test } from 'bun:test'
import { GET } from '@/app/maps/radar/[ago]/[z]/[x]/[y]/route'
import { isPlainAddress } from './plain-address'

const params = { ago: '0', x: '2', y: '3.png', z: '4' }
const address = 'https://example.com/maps/radar/0/4/2/3.png'

describe('an address with no query of its own', () => {
  test('is the path alone, or the path said twice by the host', () => {
    expect(isPlainAddress(address, params)).toBe(true)
    expect(isPlainAddress(`${address}?nxtPago=0&nxtPz=4&nxtPx=2&nxtPy=3.png`, params)).toBe(true)
  })

  test('is not one with any other name or value', () => {
    for (const query of ['?a', '?a=1', '?z=4', '?nxtPz=5', '?nxtPother=1', '?nxtP=']) {
      expect(isPlainAddress(`${address}${query}`, params)).toBe(false)
    }
  })

  test('is the only one a radar tile is read for', async () => {
    const original = globalThis.fetch
    let reads = 0
    globalThis.fetch = (async () => {
      reads += 1
      return new Response(null, { status: 404 })
    }) as unknown as typeof fetch
    try {
      const get = (url: string) => GET(new Request(url), { params: Promise.resolve(params) })
      const refused = await get(`${address}?a=1`)
      expect([refused.status, refused.headers.get('cache-control'), reads]).toEqual([
        404,
        'no-store',
        0,
      ])
      await get(address)
      expect(reads).toBe(1)
    } finally {
      globalThis.fetch = original
    }
  })
})
