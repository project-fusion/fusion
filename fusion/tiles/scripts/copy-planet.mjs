#!/usr/bin/env node
// Copies one OpenFreeMap planet PMTiles into Supabase Storage without touching
// disk: each 6 MB range read from OpenFreeMap's bucket is sent straight on as
// one chunk of a resumable (TUS) upload. Run it on a cloud machine, never a
// laptop: it moves the whole planet (about 88 GB).
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=... \
//   node copy-planet.mjs <openfreemap-run> <version>
//
// For example `node copy-planet.mjs 20261122_124456_pt 2026-11-22` writes
// `tiles/basemap/planet-2026-11-22.pmtiles`. It refuses to overwrite: a new
// planet always gets a new version. Interrupted, run it again with the same
// arguments and UPLOAD_URL set to the URL it printed, and it resumes.

const [run, version] = process.argv.slice(2)
const { SUPABASE_URL, SUPABASE_SERVICE_KEY, UPLOAD_URL } = process.env
if (!run || !version || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error(
    'usage: SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node copy-planet.mjs <openfreemap-run> <version>',
  )
  process.exit(2)
}

// Supabase's resumable endpoint takes chunks of exactly 6 MB, the last one excepted.
const CHUNK = 6 * 1024 * 1024
const source = `https://btrfs.openfreemap.com/areas/planet/${run}/tiles.pmtiles`
const host = new URL(SUPABASE_URL).hostname.replace('.supabase.co', '.storage.supabase.co')
const endpoint = `https://${host}/storage/v1/upload/resumable`
const auth = { authorization: `Bearer ${SUPABASE_SERVICE_KEY}`, 'tus-resumable': '1.0.0' }
const b64 = (text) => Buffer.from(text).toString('base64')

async function retry(what, attempt) {
  for (let tries = 1; ; tries++) {
    try {
      return await attempt()
    } catch (error) {
      if (tries >= 8) {
        throw error
      }
      console.error(`${what} failed (${error.message}), retry ${tries}`)
      await new Promise((resolve) => setTimeout(resolve, 2000 * tries))
    }
  }
}

const head = await fetch(source, { method: 'HEAD' })
const size = Number(head.headers.get('content-length'))
if (!head.ok || !size) {
  throw new Error(`Cannot size ${source}: ${head.status}`)
}

let upload = UPLOAD_URL
if (!upload) {
  const created = await fetch(endpoint, {
    headers: {
      ...auth,
      'upload-length': String(size),
      'upload-metadata': [
        `bucketName ${b64('tiles')}`,
        `objectName ${b64(`basemap/planet-${version}.pmtiles`)}`,
        `contentType ${b64('application/vnd.pmtiles')}`,
        `cacheControl ${b64('max-age=31536000, immutable')}`,
      ].join(','),
      'x-upsert': 'false',
    },
    method: 'POST',
  })
  if (created.status !== 201) {
    throw new Error(`Upload refused: ${created.status} ${await created.text()}`)
  }
  upload = created.headers.get('location')
  console.log(`UPLOAD_URL=${upload}`)
}

const at = await fetch(upload, { headers: auth, method: 'HEAD' })
let offset = Number(at.headers.get('upload-offset') ?? 0)
const started = Date.now()
while (offset < size) {
  const end = Math.min(offset + CHUNK, size) - 1
  const chunk = await retry(`read ${offset}`, async () => {
    const response = await fetch(source, { headers: { range: `bytes=${offset}-${end}` } })
    if (response.status !== 206) {
      throw new Error(`status ${response.status}`)
    }
    return new Uint8Array(await response.arrayBuffer())
  })
  offset = await retry(`write ${offset}`, async () => {
    const response = await fetch(upload, {
      body: chunk,
      headers: {
        ...auth,
        'content-type': 'application/offset+octet-stream',
        'upload-offset': String(offset),
      },
      method: 'PATCH',
    })
    if (response.status !== 204) {
      throw new Error(`status ${response.status} ${await response.text()}`)
    }
    return Number(response.headers.get('upload-offset'))
  })
  const rate = offset / ((Date.now() - started) / 1000) / 1e6
  if ((offset / CHUNK) % 50 === 0 || offset >= size) {
    console.log(`${((offset / size) * 100).toFixed(1)}%  ${rate.toFixed(1)} MB/s`)
  }
}
console.log(`Done: tiles/basemap/planet-${version}.pmtiles, ${size} bytes`)
