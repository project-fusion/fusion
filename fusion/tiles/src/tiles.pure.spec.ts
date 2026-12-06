/// <reference types="bun" />
import { describe, expect, test } from 'bun:test'
import { gunzipSync } from 'node:zlib'
import type { RangeResponse, Source } from 'pmtiles'
import { ATTRIBUTION, createServer, IMMUTABLE } from './tiles.js'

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
      versions: ['2026-11-22'],
    }),
    source,
  }
}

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
