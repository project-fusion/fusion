/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { gunzipSync } from 'node:zlib'
import type { RangeResponse, Source } from 'pmtiles'
import {
  ATTRIBUTION,
  about,
  coordinate,
  createServer,
  DOCS,
  IMMUTABLE,
  notFound,
  release,
  SERVICE,
} from './tiles.js'

// One z12 tile of San Francisco, cut from OpenFreeMap's 2026-11-22 planet.
const bytes = new Uint8Array(
  await Bun.file(new URL('./fixtures/sf-z12.pmtiles', import.meta.url)).arrayBuffer(),
)

class MemorySource implements Source {
  reads = 0
  getKey(): string {
    return 'memory'
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    this.reads++
    return { data: bytes.slice(offset, offset + length).buffer }
  }
}

function tileAt(lon: number, lat: number, z: number): [number, number] {
  const n = 2 ** z
  const rad = (lat * Math.PI) / 180
  return [
    Math.floor(((lon + 180) / 360) * n),
    Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n),
  ]
}

function server() {
  const source = new MemorySource()
  return {
    serve: createServer({
      base: 'https://tiles.test',
      source: () => source,
      store: 'store.test',
      versions: ['2026-11-22'],
    }),
    source,
  }
}

test('a coordinate is read only as it is written in a tile address', () => {
  expect(['0', '7', '4194303'].map(coordinate)).toEqual([0, 7, 4194303])
  for (const other of [null, '', ' 5', '05', '5.0', '+5', '-1', '5e0', '0x5', '123456789']) {
    expect(coordinate(other)).toBeNaN()
  }
})

test('an address with a query of its own is not found, and is not kept', async () => {
  const { GET: tile } = await import('../api/tile.js')
  const { GET: tileJson } = await import('../api/tilejson.js')
  const own = 'version=2026-11-22&z=0&x=0&y=0'
  for (const query of [`${own}&probe=1`, `${own}&z=9`, `${own}&z=0`, 'version=2026-11-22&z=0']) {
    const answer = await tile(new Request(`https://tiles.test/api/tile?${query}`))
    expect([answer.status, answer.headers.get('cache-control')]).toEqual([404, 'no-store'])
  }
  const json = await tileJson(new Request('https://tiles.test/api/tilejson?version=1&probe=1'))
  expect(json.status).toBe(404)
  /* 503, since these specs hold no storage keys: the address was taken. */
  expect((await tile(new Request(`https://tiles.test/api/tile?${own}`))).status).toBe(503)
})

describe('storage errors', () => {
  test('are not cached, so the next request reads storage again', async () => {
    const source = new MemorySource()
    let fail = true
    const flaky: Source = {
      getBytes: (offset, length) =>
        fail ? Promise.reject(new Error('Storage answered 404')) : source.getBytes(offset, length),
      getKey: () => 'flaky',
    }
    const serve = createServer({
      base: 'https://tiles.test',
      source: () => flaky,
      store: 'store.test',
      versions: ['2026-11-22'],
    })
    expect((await serve.tileJson('2026-11-22')).status).toBe(502)
    fail = false
    expect((await serve.tileJson('2026-11-22')).status).toBe(200)
  })
})

describe('tile', () => {
  const [x, y] = tileAt(-122.415, 37.775, 12)

  test('serves a gzipped vector tile that caches for a year', async () => {
    const response = await server().serve.tile('2026-11-22', 12, x, y)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE)
    expect(response.headers.get('content-encoding')).toBe('gzip')
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    const mvt = gunzipSync(new Uint8Array(await response.arrayBuffer()))
    expect(new TextDecoder().decode(mvt)).toContain('transportation')
  })

  test('reads the header and directory once, then one range per tile', async () => {
    const { serve, source } = server()
    await serve.tile('2026-11-22', 12, x, y)
    const first = source.reads
    await serve.tile('2026-11-22', 12, x, y)
    expect(source.reads - first).toBe(1)
  })

  test('answers 204, cached, for a tile the archive does not hold', async () => {
    const response = await server().serve.tile('2026-11-22', 12, 0, 0)
    expect(response.status).toBe(204)
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE)
  })

  test('refuses unknown versions and bad coordinates without caching', async () => {
    const { serve } = server()
    const unknown = await serve.tile('2020-01-01', 12, x, y)
    expect(unknown.status).toBe(404)
    expect(unknown.headers.get('cache-control')).toBe('no-store')
    expect((await serve.tile('2026-11-22', 2, 4, 0)).status).toBe(400)
    expect((await serve.tile('2026-11-22', Number.NaN, 0, 0)).status).toBe(400)
  })

  test('answers 502, uncached, when storage fails', async () => {
    const failing: Source = {
      getBytes: () => Promise.reject(new Error('down')),
      getKey: () => 'failing',
    }
    const serve = createServer({
      base: 'https://tiles.test',
      source: () => failing,
      store: 'store.test',
      versions: ['v'],
    })
    const response = await serve.tile('v', 12, x, y)
    expect(response.status).toBe(502)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})

describe('tileJson', () => {
  test('points at this server and carries the OpenMapTiles attribution', async () => {
    const response = await server().serve.tileJson('2026-11-22')
    const json = (await response.json()) as {
      attribution: string
      tiles: string[]
      vector_layers: { id: string }[]
    }
    expect(json.tiles).toEqual(['https://tiles.test/basemap/2026-11-22/{z}/{x}/{y}.mvt'])
    expect(json.attribution).toBe(ATTRIBUTION)
    expect(json.vector_layers.map((layer) => layer.id)).toContain('transportation')
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE)
  })
})

describe('the convention every Fusion API host follows', () => {
  test('the root names the service, its build and its docs', async () => {
    const response = about('abc123')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      docs: DOCS,
      service: SERVICE,
      status: 'ok',
      version: 'abc123',
    })
  })

  test('an unknown address is a 404 in JSON that names the service', async () => {
    const response = notFound()
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toBe('application/json')
    const body = (await response.json()) as Record<string, string>
    expect(body.error).toBe('not_found')
    expect(body.service).toBe(SERVICE)
    expect(body.docs).toBe(DOCS)
  })

  test('the build is the commit Vercel names, or dev', () => {
    expect(release({ VERCEL_GIT_COMMIT_SHA: '0123456789abcdef0123' })).toBe('0123456789ab')
    expect(release({})).toBe('dev')
  })

  test('health reads each planet and says ok', async () => {
    const response = await server().serve.health('abc123')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      docs: DOCS,
      service: SERVICE,
      status: 'ok',
      storage: { '2026-11-22': 'ok' },
      store: 'store.test',
      version: 'abc123',
    })
  })

  test('health is 503 when a planet cannot be read, and says no more than that', async () => {
    const failing: Source = {
      getBytes: () => Promise.reject(new Error('Storage answered 403 with a secret path')),
      getKey: () => 'failing',
    }
    const serve = createServer({
      base: 'https://tiles.test',
      source: () => failing,
      store: 'store.test',
      versions: ['v'],
    })
    const response = await serve.health('abc123')
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(JSON.parse(text)).toMatchObject({ status: 'degraded', storage: { v: 'unavailable' } })
    expect(text).not.toContain('secret')
  })

  test('a storage failure never reaches the public in its own words', async () => {
    const failing: Source = {
      getBytes: () => Promise.reject(new Error('Storage answered 403 with a secret path')),
      getKey: () => 'failing',
    }
    const serve = createServer({
      base: 'https://tiles.test',
      source: () => failing,
      store: 'store.test',
      versions: ['v'],
    })
    const response = await serve.tileJson('v')
    expect(response.status).toBe(502)
    const text = await response.text()
    expect(JSON.parse(text)).toMatchObject({ error: 'storage_unavailable', service: SERVICE })
    expect(text).not.toContain('secret')
  })
})

describe('a deployment with no configuration', () => {
  test('answers 503 in the service shape, naming no variable', async () => {
    const { withServer } = await import('./server.js')
    for (const name of Object.keys(process.env).filter((key) => key.startsWith('TILES_'))) {
      delete process.env[name]
    }
    const response = await withServer((server) => server.tileJson('2026-11-22'))
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(JSON.parse(text)).toMatchObject({ service: SERVICE, status: 'unconfigured' })
    expect(text).not.toContain('TILES_')
  })
})
