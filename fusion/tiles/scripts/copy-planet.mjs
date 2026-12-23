#!/usr/bin/env node
// Copies one OpenFreeMap planet PMTiles into the tile server's S3 store without
// touching disk: each part read from OpenFreeMap goes straight on as one part
// of a multipart upload. Run it on a cloud machine, never a laptop: it moves
// the whole planet (about 88 GB). It needs `aws4fetch` beside it and Node 24.2.
//
//   TILES_S3_ENDPOINT=https://fly.storage.tigris.dev TILES_S3_REGION=auto \
//   TILES_BUCKET=... TILES_S3_ACCESS_KEY_ID=... TILES_S3_SECRET_ACCESS_KEY=... \
//   node copy-planet.mjs <openfreemap-run> <version>
//
// For example `node copy-planet.mjs 20261122_124456_pt 2026-11-22` writes
// `basemap/planet-2026-11-22.pmtiles`.
//
// **It never overwrites.** Where the planet is already there it only checks it.
// Interrupted, run it again with the same arguments and it carries on from the
// parts the store holds. **It exits 3 where running it again cannot help**, such
// as a key the store refuses, and 1 where it can.
//
// **Every byte is proved before the planet appears.** The store checks each
// part against its MD5, and the parts are cut as OpenFreeMap's own upload was,
// so the hash of them all must be the ETag OpenFreeMap publishes. Only then is
// the upload completed; until then a reader finds nothing at the address.

import { createHash } from 'node:crypto'
import { AwsClient } from 'aws4fetch'

const MIB = 1024 * 1024
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const md5 = (data) => createHash('md5').update(data).digest()
const bare = (etag) => (etag ?? '').replace(/^W\//, '').replaceAll('"', '')
const unescaped = (text) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&#34;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
const escaped = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const field = (xml, name) => {
  const found = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)
  return found ? unescaped(found[1]) : undefined
}

/** An error that trying again cannot mend. */
const final = (message) => Object.assign(new Error(message), { final: true })

/** Whether an answer is a refusal the same request would meet again. A 400 can be a slow part, so it is not one. */
const refused = (status) => [401, 403, 405, 412, 416].includes(status)

/**
 * The part size a file was uploaded with, read from its size and its ETag,
 * whose end is the number of parts. Undefined where the ETag does not say, or
 * where two sizes give that many parts, as they can for a file of a few.
 */
export function partSizeOf(size, etag) {
  const count = Number(/^[0-9a-f]{32}-(\d+)$/.exec(bare(etag))?.[1])
  if (!count) {
    return undefined
  }
  const fits = []
  for (let part = 5 * MIB; Math.ceil(size / part) >= count && fits.length < 2; part += MIB) {
    if (Math.ceil(size / part) === count) {
      fits.push(part)
    }
    if (part >= size) {
      break
    }
  }
  return fits.length === 1 ? fits[0] : undefined
}

/** The ETag S3 gives a multipart file: the MD5 of its parts' MD5s, and how many there are. */
export function etagOf(tags) {
  return `${md5(Buffer.concat(tags.map((tag) => Buffer.from(tag, 'hex')))).toString('hex')}-${tags.length}`
}

async function retry(what, log, pause, attempt) {
  for (let tries = 1; ; tries++) {
    try {
      return await attempt()
    } catch (error) {
      if (error.final || tries >= 8) {
        throw Object.assign(new Error(`${what} failed: ${error.message}`, { cause: error }), {
          final: error.final,
        })
      }
      log(`${what} failed (${error.message}), retry ${tries}`)
      await wait(pause * tries)
    }
  }
}

/** Reads one range, and refuses any answer but exactly those bytes. */
async function range(get, url, start, end, headers = {}) {
  const response = await get(url, { headers: { ...headers, range: `bytes=${start}-${end}` } })
  if (response.status !== 206) {
    await response.body?.cancel()
    const message = `status ${response.status}`
    throw refused(response.status) ? final(message) : new Error(message)
  }
  const data = new Uint8Array(await response.arrayBuffer())
  if (data.length !== end - start + 1) {
    throw new Error(`${data.length} bytes came of ${end - start + 1}`)
  }
  return data
}

/** What the store said no with, as an error. */
async function refusal(what, response) {
  const message = `${what}${response.status} ${(await response.text()).slice(0, 300)}`
  return refused(response.status) ? final(message) : new Error(message)
}

/** Runs `work` over `items`, `lanes` at a time, and stops them all at the first failure. */
async function inLanes(items, lanes, work) {
  let next = 0
  let failed = false
  const lane = async () => {
    while (next < items.length && !failed) {
      try {
        await work(items[next++])
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  const ended = await Promise.allSettled(Array.from({ length: lanes }, lane))
  const failure = ended.find((one) => one.status === 'rejected')
  if (failure) {
    throw failure.reason
  }
}

/**
 * Compares the copy with its source: the size, the ETag where the source's is
 * a multipart one the copy was cut to match, and `samples` ranges spread from the first byte to the last,
 * read back through the same signed requests the tile server makes.
 */
export async function checkPlanet({
  client,
  log = console.log,
  pause = 2000,
  samples = 200,
  source,
  target,
}) {
  const [from, to] = await Promise.all([
    fetch(source, { method: 'HEAD' }),
    client.fetch(target, { method: 'HEAD' }),
  ])
  if (!from.ok || !to.ok) {
    const message = `Cannot compare: the source answered ${from.status}, the copy ${to.status}`
    throw refused(from.status) || refused(to.status) ? final(message) : new Error(message)
  }
  const size = Number(from.headers.get('content-length'))
  const copied = Number(to.headers.get('content-length'))
  if (!size || size !== copied) {
    throw final(`The copy is ${copied} bytes and the source ${size}`)
  }
  const tags = [from, to].map((one) => bare(one.headers.get('etag')))
  if (partSizeOf(size, tags[0]) && tags[0] !== tags[1]) {
    throw final(`The copy's ETag is ${tags[1]} and the source's ${tags[0]}`)
  }
  log(
    `Size: ${size} bytes, the same. ETag: ${tags[0] === tags[1] ? 'the same' : tags.join(' and ')}.`,
  )
  const length = Math.min(65_536, size)
  const starts = Array.from({ length: samples }, (_, index) =>
    Math.floor(((size - length) * index) / Math.max(samples - 1, 1)),
  )
  const times = []
  await inLanes(starts, 8, async (start) => {
    const end = start + length - 1
    const [one, two] = await Promise.all([
      retry(`source ${start}`, log, pause, () => range(fetch, source, start, end)),
      retry(`copy ${start}`, log, pause, async () => {
        const began = performance.now()
        const data = await range(client.fetch.bind(client), target, start, end)
        times.push(performance.now() - began)
        return data
      }),
    ])
    if (!Buffer.from(one).equals(Buffer.from(two))) {
      throw final(`The copy differs from the source at byte ${start}`)
    }
  })
  times.sort((a, b) => a - b)
  log(
    `Ranges: ${samples} of ${length} bytes, all the same. Half came within ${Math.round(times[Math.floor(times.length / 2)])} ms.`,
  )
  return { size }
}

/** The upload of this file the store already holds open, with its parts, or a new one. */
async function openUpload(client, target, log) {
  const { origin, pathname } = new URL(target)
  const [, bucket, ...rest] = pathname.split('/')
  const key = rest.join('/')
  const listed = await client.fetch(
    `${origin}/${bucket}?uploads=&prefix=${encodeURIComponent(key)}`,
  )
  if (!listed.ok) {
    throw await refusal('Cannot list uploads: ', listed)
  }
  const open = [...(await listed.text()).matchAll(/<Upload>([\s\S]*?)<\/Upload>/g)]
    .map(([, xml]) => ({ id: field(xml, 'UploadId'), key: field(xml, 'Key') }))
    .find((one) => one.key === key && one.id)
  if (open) {
    const parts = new Map()
    let marker = '0'
    for (;;) {
      const page = await client.fetch(
        `${target}?uploadId=${encodeURIComponent(open.id)}&part-number-marker=${marker}`,
      )
      if (!page.ok) {
        throw await refusal('Cannot list parts: ', page)
      }
      const xml = await page.text()
      for (const [, part] of xml.matchAll(/<Part>([\s\S]*?)<\/Part>/g)) {
        parts.set(Number(field(part, 'PartNumber')), {
          size: Number(field(part, 'Size')),
          tag: bare(field(part, 'ETag')),
        })
      }
      const next = field(xml, 'NextPartNumberMarker')
      if (field(xml, 'IsTruncated') !== 'true' || !next || next === marker) {
        break
      }
      marker = next
    }
    log(`Carrying on an upload that holds ${parts.size} parts.`)
    return { id: open.id, parts }
  }
  const created = await client.fetch(`${target}?uploads=`, {
    headers: {
      'cache-control': 'max-age=31536000, immutable',
      'content-type': 'application/vnd.pmtiles',
    },
    method: 'POST',
  })
  if (!created.ok) {
    throw await refusal('Upload refused: ', created)
  }
  const id = field(await created.text(), 'UploadId')
  if (!id) {
    throw new Error('Upload refused: the store named no upload')
  }
  return { id, parts: new Map() }
}

/** Copies `source` to `target`, then checks it. Where `target` is there already, only checks it. */
export async function copyPlanet({
  client,
  lanes = 8,
  log = console.log,
  pause = 2000,
  samples,
  source,
  target,
}) {
  const there = await client.fetch(target, { method: 'HEAD' })
  if (there.ok) {
    log('The planet is already there. Nothing is copied; checking it.')
    return checkPlanet({ client, log, pause, samples, source, target })
  }
  if (there.status !== 404) {
    const message = `The store answered ${there.status} for the planet's address`
    throw refused(there.status) ? final(message) : new Error(message)
  }
  const head = await fetch(source, { method: 'HEAD' })
  const size = Number(head.headers.get('content-length'))
  const etag = head.headers.get('etag')
  if (!head.ok || !size) {
    throw new Error(`Cannot size ${source}: ${head.status}`)
  }
  const cut = partSizeOf(size, etag)
  const part = cut ?? Math.max(16 * MIB, Math.ceil(size / 10_000 / MIB) * MIB)
  const count = Math.ceil(size / part)
  log(`${size} bytes in ${count} parts of ${part / MIB} MiB, ${lanes} at a time.`)
  if (!cut) {
    log(
      "The source's ETag does not say its part size, so only each part and the samples are proved.",
    )
  }

  const upload = await openUpload(client, target, log)
  const tags = new Array(count)
  const left = []
  const held = []
  let done = 0
  for (let index = 0; index < count; index++) {
    const start = index * part
    const end = Math.min(start + part, size) - 1
    const kept = upload.parts.get(index + 1)
    if (kept?.size === end - start + 1) {
      tags[index] = kept.tag
      held.push({ end, index, start })
      done += kept.size
    } else {
      left.push({ end, index, start })
    }
  }
  const before = done
  const started = Date.now()
  let told = 0
  /** Reads one part from the source and writes it, unless the store holds those very bytes. */
  const send = async ({ end, index, start }) => {
    const data = await retry(`read ${index + 1}`, log, pause, () =>
      /* The source must stay the file it was when the copy began. */
      range(fetch, source, start, end, etag ? { 'if-match': etag } : {}),
    )
    const digest = md5(data)
    const tag = digest.toString('hex')
    if (tags[index] === tag) {
      return 0
    }
    await retry(`write ${index + 1}`, log, pause, async () => {
      const response = await client.fetch(
        `${target}?partNumber=${index + 1}&uploadId=${encodeURIComponent(upload.id)}`,
        { body: data, headers: { 'content-md5': digest.toString('base64') }, method: 'PUT' },
      )
      if (!response.ok) {
        throw await refusal('', response)
      }
      await response.body?.cancel()
      const kept = bare(response.headers.get('etag'))
      if (kept !== tag) {
        /* It checked the MD5 it was sent, so its ETags are something else. */
        throw final(`the store's ETag is ${kept} and the part's MD5 ${tag}`)
      }
    })
    tags[index] = tag
    return data.length
  }
  await inLanes(left, lanes, async (one) => {
    /* `done += await` reads the count before it waits, so the lanes undo each other's. */
    const sent = await send(one)
    done += sent
    if (Date.now() - told > 15_000 || done === size) {
      told = Date.now()
      const rate = (done - before) / Math.max(told - started, 1) / 1000
      const minutes = (size - done) / rate / 1e6 / 60
      log(
        `${((done / size) * 100).toFixed(1)}%  ${rate.toFixed(0)} MB/s  ${minutes.toFixed(0)} min left`,
      )
    }
  })

  let whole = etagOf(tags)
  if (cut && whole !== bare(etag) && held.length > 0) {
    /* A part an earlier run left can have the right size and other bytes, so
       each is read from the source again and written again where it differs. */
    log(`The parts hash to ${whole}. Reading the ${held.length} held from before again.`)
    let mended = 0
    await inLanes(held, lanes, async (one) => {
      const sent = await send(one)
      mended += sent > 0 ? 1 : 0
    })
    log(`${mended} of them were not the source's, and are now.`)
    whole = etagOf(tags)
  }
  if (cut && whole !== bare(etag)) {
    throw final(`Not completed: the parts hash to ${whole} and OpenFreeMap publishes ${bare(etag)}`)
  }
  const list = tags.map(
    (tag, index) =>
      `<Part><PartNumber>${index + 1}</PartNumber><ETag>${escaped(`"${tag}"`)}</ETag></Part>`,
  )
  const completed = await client.fetch(`${target}?uploadId=${encodeURIComponent(upload.id)}`, {
    body: `<CompleteMultipartUpload>${list.join('')}</CompleteMultipartUpload>`,
    headers: { 'content-type': 'application/xml' },
    method: 'POST',
  })
  /* S3 can answer 200 and put the failure in the body. */
  const answer = await completed.text()
  if (!completed.ok || answer.includes('<Error>')) {
    const message = `Not completed: ${completed.status} ${answer.slice(0, 300)}`
    throw refused(completed.status) ? final(message) : new Error(message)
  }
  log(cut ? `Every byte is OpenFreeMap's: ${whole}.` : 'Completed.')
  return checkPlanet({ client, log, pause, samples, source, target })
}

if (import.meta.main) {
  const [run, version] = process.argv.slice(2)
  const env = process.env
  const missing = [
    'TILES_S3_ENDPOINT',
    'TILES_S3_REGION',
    'TILES_BUCKET',
    'TILES_S3_ACCESS_KEY_ID',
    'TILES_S3_SECRET_ACCESS_KEY',
  ].filter((name) => !env[name])
  if (!run || !version || missing.length > 0) {
    console.error('usage: node copy-planet.mjs <openfreemap-run> <version>')
    if (missing.length > 0) {
      console.error(`not set: ${missing.join(', ')}`)
    }
    process.exit(2)
  }
  try {
    const { size } = await copyPlanet({
      client: new AwsClient({
        accessKeyId: env.TILES_S3_ACCESS_KEY_ID,
        region: env.TILES_S3_REGION,
        /* `retry` above does it, and says so. */
        retries: 0,
        secretAccessKey: env.TILES_S3_SECRET_ACCESS_KEY,
        service: 's3',
      }),
      source: `https://btrfs.openfreemap.com/areas/planet/${run}/tiles.pmtiles`,
      target: `${env.TILES_S3_ENDPOINT.replace(/\/$/, '')}/${env.TILES_BUCKET}/basemap/planet-${version}.pmtiles`,
    })
    console.log(`Done: basemap/planet-${version}.pmtiles, ${size} bytes.`)
  } catch (error) {
    console.error(`Stopped: ${error.message}`)
    process.exit(error.final ? 3 : 1)
  }
}
