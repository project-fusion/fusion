import { afterEach, describe, expect, test } from 'bun:test'
import { createHash, createHmac } from 'node:crypto'
import { AwsClient } from 'aws4fetch'
import { configFromEnv } from '../src/tiles.js'
import { checkPlanet, copyPlanet, etagOf, partSizeOf } from './copy-planet.mjs'

const MIB = 1024 * 1024
const ID = 'tid_test'
const SECRET = 'tsec_test'
const sha = (data: string) => createHash('sha256').update(data).digest('hex')
const md5 = (data: Uint8Array) => createHash('md5').update(data).digest('hex')
const mac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()

/** Works the signature out again from the request as it arrived, as a store does. */
function signedFor(request: Request, region: string): boolean {
  const auth = request.headers.get('authorization') ?? ''
  const [, id, day, zone, names, signature] =
    /Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=(\w+)/.exec(
      auth,
    ) ?? []
  if (id !== ID || zone !== region || !names || !day) {
    return false
  }
  const url = new URL(request.url)
  const query = [...url.searchParams]
    .map((pair) => pair.map(encodeURIComponent).join('='))
    .sort()
    .join('&')
  const canonical = [
    request.method,
    url.pathname,
    query,
    ...names.split(';').map((name) => `${name}:${request.headers.get(name)}`),
    '',
    names,
    request.headers.get('x-amz-content-sha256'),
  ].join('\n')
  const scope = `${day}/${region}/s3/aws4_request`
  const text = ['AWS4-HMAC-SHA256', request.headers.get('x-amz-date'), scope, sha(canonical)]
  const key = [region, 's3', 'aws4_request'].reduce<Buffer>(
    (last, next) => mac(last, next),
    mac(`AWS4${SECRET}`, day),
  )
  return mac(key, text.join('\n')).toString('hex') === signature
}

const slice = (data: Uint8Array, header: string | null) => {
  const [, start, end] = /bytes=(\d+)-(\d+)/.exec(header ?? '') ?? []
  return start ? data.slice(Number(start), Number(end) + 1) : undefined
}

const servers: { stop(force: boolean): void }[] = []
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.stop(true)
  }
})

/** OpenFreeMap: one file, with the ETag of an upload in parts of `part`. */
function origin(data: Uint8Array, part: number, tag?: string) {
  const tags: string[] = []
  for (let at = 0; at < data.length; at += part) {
    tags.push(md5(data.slice(at, at + part)))
  }
  const etag = `"${tag ?? etagOf(tags)}"`
  const state = { reads: 0 }
  const server = Bun.serve({
    fetch(request) {
      const piece = slice(data, request.headers.get('range'))
      if (request.method === 'HEAD' || !piece) {
        return new Response(data, { headers: { etag } })
      }
      state.reads++
      return new Response(piece, { headers: { etag }, status: 206 })
    },
    port: 0,
  })
  servers.push(server)
  return { etag, state, url: `${server.url}tiles.pmtiles` }
}

/** An S3 store with one bucket, that turns away any request it cannot verify. */
function store(over: { damage?: boolean; page?: number; tags?: string } = {}) {
  const files = new Map<string, { data: Uint8Array; etag: string }>()
  const parts = new Map<number, Uint8Array>()
  const state = { completed: 0, failWrites: 0, open: false, refused: 0, writes: 0 }
  const page = over.page ?? 1000
  const server = Bun.serve({
    async fetch(request) {
      if (!signedFor(request, 'auto')) {
        state.refused++
        return new Response('<Error><Code>SignatureDoesNotMatch</Code></Error>', { status: 403 })
      }
      const url = new URL(request.url)
      const query = url.searchParams
      const key = 'basemap/planet-v.pmtiles'
      if (url.pathname === '/planets' && query.has('uploads')) {
        return new Response(
          state.open
            ? `<R><Upload><Key>${key}</Key><UploadId>up&amp;1/=</UploadId></Upload></R>`
            : '<R></R>',
        )
      }
      if (url.pathname !== `/planets/${key}`) {
        return new Response(null, { status: 404 })
      }
      if (request.method === 'POST' && query.has('uploads')) {
        state.open = true
        return new Response('<R><UploadId>up&amp;1/=</UploadId></R>')
      }
      if (query.has('uploadId') && query.get('uploadId') !== 'up&1/=') {
        return new Response('<Error><Code>NoSuchUpload</Code></Error>', { status: 404 })
      }
      if (request.method === 'PUT') {
        if (state.failWrites > 0) {
          state.failWrites--
          return new Response('<Error><Code>SlowDown</Code></Error>', { status: 503 })
        }
        const data = new Uint8Array(await request.arrayBuffer())
        const sum = createHash('md5').update(data).digest('base64')
        if (request.headers.get('content-md5') !== sum) {
          return new Response('<Error><Code>BadDigest</Code></Error>', { status: 400 })
        }
        state.writes++
        parts.set(Number(query.get('partNumber')), data)
        return new Response(null, { headers: { etag: `"${over.tags ?? md5(data)}"` } })
      }
      const held = [...parts].sort(([a], [b]) => a - b)
      if (request.method === 'POST') {
        const wanted = [...(await request.text()).matchAll(/<ETag>"(\w+)"<\/ETag>/g)]
        if (wanted.map(([, tag]) => tag).join() !== held.map(([, data]) => md5(data)).join()) {
          return new Response('<Error><Code>InvalidPart</Code></Error>', { status: 400 })
        }
        const data = new Uint8Array(Buffer.concat(held.map(([, one]) => one)))
        if (over.damage) {
          data[0] = (data[0] ?? 0) ^ 1
        }
        files.set(key, { data, etag: etagOf(held.map(([, one]) => md5(one))) })
        state.completed++
        state.open = false
        return new Response('<R></R>')
      }
      if (query.has('uploadId')) {
        const after = held.filter(([number]) => number > Number(query.get('part-number-marker')))
        const shown = after.slice(0, page)
        return new Response(
          `<R><IsTruncated>${after.length > page}</IsTruncated><NextPartNumberMarker>${shown.at(-1)?.[0] ?? 0}</NextPartNumberMarker>${shown
            .map(
              ([number, data]) =>
                `<Part><PartNumber>${number}</PartNumber><ETag>&quot;${md5(data)}&quot;</ETag><Size>${data.length}</Size></Part>`,
            )
            .join('')}</R>`,
        )
      }
      const file = files.get(key)
      if (!file) {
        return new Response(null, { status: 404 })
      }
      const headers = { etag: `"${file.etag}"` }
      const piece = slice(file.data, request.headers.get('range'))
      return piece
        ? new Response(piece, { headers, status: 206 })
        : new Response(file.data, { headers })
    },
    port: 0,
  })
  servers.push(server)
  const endpoint = server.url.origin
  return { endpoint, files, parts, state, target: `${endpoint}/planets/basemap/planet-v.pmtiles` }
}

const client = (region = 'auto') =>
  new AwsClient({
    accessKeyId: ID,
    region,
    retries: 0,
    secretAccessKey: SECRET,
    service: 's3',
  })

/* Three parts of 5 MiB and a short one. */
const planet = new Uint8Array(15 * MIB + 1234).map((_, at) => (at * 31 + (at >> 12)) & 255)
const quiet = { log: () => {}, pause: 0, samples: 9 }

describe('the size of a part', () => {
  test("is the one OpenFreeMap's planets were cut in, read from their size and ETag", () => {
    const tag = 'd053f99e98512fb458c31cd322376c2b'
    expect(partSizeOf(87_618_190_068, `"${tag}-9285"`)).toBe(9 * MIB)
    expect(partSizeOf(88_042_393_836, `"${tag}-9330"`)).toBe(9 * MIB)
  })

  test('is unknown where the ETag does not say it', () => {
    expect(partSizeOf(planet.length, '"d053f99e98512fb458c31cd322376c2b"')).toBeUndefined()
    expect(partSizeOf(planet.length, null)).toBeUndefined()
    /* Six parts of 8 MiB or of 9 MiB. */
    expect(partSizeOf(45 * MIB + 77, '"d053f99e98512fb458c31cd322376c2b-6"')).toBeUndefined()
  })
})

describe('the copy', () => {
  test('is the source, byte for byte, with its ETag', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    await copyPlanet({ ...quiet, client: client(), source: from.url, target: to.target })
    const file = to.files.get('basemap/planet-v.pmtiles')
    expect(md5(file?.data ?? new Uint8Array())).toBe(md5(planet))
    expect(`"${file?.etag}"`).toBe(from.etag)
    expect(to.state).toMatchObject({ completed: 1, refused: 0, writes: 4 })
  })

  test('counts every part, where several are sent at once', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    const said: string[] = []
    const log = (line: string) => said.push(line)
    await copyPlanet({ ...quiet, client: client(), log, source: from.url, target: to.target })
    expect(said.some((line) => line.startsWith('100.0%'))).toBe(true)
  })

  test('carries on from the parts the store holds, over several pages of them', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store({ page: 2 })
    to.state.open = true
    for (const number of [1, 2, 3]) {
      to.parts.set(number, planet.slice((number - 1) * 5 * MIB, number * 5 * MIB))
    }
    await copyPlanet({ ...quiet, client: client(), source: from.url, target: to.target })
    expect(to.state).toMatchObject({ completed: 1, writes: 1 })
    expect(md5(to.files.get('basemap/planet-v.pmtiles')?.data ?? new Uint8Array())).toBe(
      md5(planet),
    )
  })

  test('writes a held part again where its size is right and its bytes are not', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    to.state.open = true
    for (const number of [1, 2, 3]) {
      to.parts.set(number, planet.slice((number - 1) * 5 * MIB, number * 5 * MIB))
    }
    const wrong = planet.slice(0, 5 * MIB)
    wrong[77] = (wrong[77] ?? 0) ^ 1
    to.parts.set(1, wrong)
    await copyPlanet({ ...quiet, client: client(), source: from.url, target: to.target })
    /* The missing fourth, and the first. */
    expect(to.state).toMatchObject({ completed: 1, writes: 2 })
    expect(md5(to.files.get('basemap/planet-v.pmtiles')?.data ?? new Uint8Array())).toBe(
      md5(planet),
    )
  })

  test('stops at once where the ETags of the store are not MD5s, and says trying again is no use', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store({ tags: 'other' })
    const failed = await copyPlanet({
      ...quiet,
      client: client(),
      lanes: 1,
      source: from.url,
      target: to.target,
    }).catch((error) => error)
    expect(failed.message).toContain("the part's MD5")
    expect(failed.final).toBe(true)
    expect(to.state.writes).toBe(1)
  })

  test('tries a part again when the store turns it away', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    to.state.failWrites = 3
    await copyPlanet({ ...quiet, client: client(), source: from.url, target: to.target })
    expect(to.state.completed).toBe(1)
  })

  test('is not completed where the bytes do not hash to the published ETag', async () => {
    const from = origin(planet, 5 * MIB, `${'0'.repeat(32)}-4`)
    const to = store()
    await expect(
      copyPlanet({ ...quiet, client: client(), source: from.url, target: to.target }),
    ).rejects.toThrow('Not completed')
    expect(to.files.size).toBe(0)
  })

  test('never overwrites: a planet already there is checked and left alone', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    const go = { ...quiet, client: client(), source: from.url, target: to.target }
    await copyPlanet(go)
    await copyPlanet(go)
    expect(to.state).toMatchObject({ completed: 1, writes: 4 })
  })

  test('stops at a key the store refuses, before it reads the source', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    await expect(
      copyPlanet({ ...quiet, client: client('us-west-2'), source: from.url, target: to.target }),
    ).rejects.toMatchObject({ final: true, message: expect.stringContaining('403') })
    expect(from.state.reads).toBe(0)
  })
})

describe('the check', () => {
  test('finds a copy that differs', async () => {
    const from = origin(planet, 5 * MIB)
    const to = store({ damage: true })
    await expect(
      copyPlanet({ ...quiet, client: client(), source: from.url, target: to.target }),
    ).rejects.toThrow('differs from the source at byte 0')
  })

  test("finds a copy whose ETag is not the source's", async () => {
    const from = origin(planet, 5 * MIB)
    const to = store()
    to.files.set('basemap/planet-v.pmtiles', { data: planet, etag: 'x' })
    await expect(
      checkPlanet({ ...quiet, client: client(), source: from.url, target: to.target }),
    ).rejects.toThrow("The copy's ETag is x")
  })

  test('finds a copy of another size', async () => {
    const from = origin(planet.slice(1), 5 * MIB)
    const to = store()
    to.files.set('basemap/planet-v.pmtiles', { data: planet, etag: 'x' })
    await expect(
      checkPlanet({ ...quiet, client: client(), source: from.url, target: to.target }),
    ).rejects.toThrow('bytes and the source')
  })
})

describe('the tile server', () => {
  /* Tigris's region is `auto`, and its address is one host with the bucket in the path. */
  test("reads a range signed for the store's region, with the bucket in the path", async () => {
    const to = store()
    to.files.set('basemap/planet-v.pmtiles', { data: planet, etag: 'planet' })
    const { source } = configFromEnv({
      TILES_BASE_URL: 'https://tiles.test',
      TILES_BUCKET: 'planets',
      TILES_S3_ACCESS_KEY_ID: ID,
      TILES_S3_ENDPOINT: to.endpoint,
      TILES_S3_REGION: 'auto',
      TILES_S3_SECRET_ACCESS_KEY: SECRET,
      TILES_VERSIONS: 'v',
    })
    const read = await source('v').getBytes(1_000_000, 512)
    expect(new Uint8Array(read.data)).toEqual(planet.slice(1_000_000, 1_000_512))
    expect(to.state.refused).toBe(0)
  })
  /** The reader over a store that answers each read with the next of `answers`. */
  function reader(...answers: (() => Response)[]) {
    const state = { reads: 0 }
    const server = Bun.serve({
      fetch: () => (answers[state.reads++] ?? answers.at(-1) ?? Response.error)(),
      port: 0,
    })
    servers.push(server)
    const { source } = configFromEnv({
      TILES_BASE_URL: 'https://tiles.test',
      TILES_S3_ACCESS_KEY_ID: ID,
      TILES_S3_ENDPOINT: server.url.origin,
      TILES_S3_SECRET_ACCESS_KEY: SECRET,
      TILES_VERSIONS: 'v',
    })
    return { read: () => source('v').getBytes(0, 4), state }
  }
  const good = () => new Response('abcd', { status: 206 })

  test('refuses a whole file sent in place of a range, and does not ask again', async () => {
    const { read, state } = reader(() => new Response('the whole planet'))
    await expect(read()).rejects.toThrow('Storage answered 200')
    expect(state.reads).toBe(1)
  })

  test('refuses more or fewer bytes than it asked for', async () => {
    const { read } = reader(() => new Response('abc', { status: 206 }))
    await expect(read()).rejects.toThrow('with 3 bytes')
  })

  test('names the domain of its store, and not the account in front of it', () => {
    const { store: name } = configFromEnv({
      TILES_BASE_URL: 'https://tiles.test',
      TILES_S3_ACCESS_KEY_ID: ID,
      TILES_S3_ENDPOINT: 'https://account.storage.example.com/storage/v1/s3/',
      TILES_S3_SECRET_ACCESS_KEY: SECRET,
      TILES_VERSIONS: 'v',
    })
    expect(name).toBe('example.com')
  })

  test('tries three times more where storage fails, and not where it refuses', async () => {
    const down = () => new Response(null, { status: 503 })
    const mended = reader(down, down, down, good)
    expect((await mended.read()).data.byteLength).toBe(4)
    const failing = reader(down)
    await expect(failing.read()).rejects.toThrow('503')
    expect(failing.state.reads).toBe(4)
    const refusing = reader(() => new Response(null, { status: 403 }))
    await expect(refusing.read()).rejects.toThrow('403')
    expect(refusing.state.reads).toBe(1)
  }, 10_000)
})
