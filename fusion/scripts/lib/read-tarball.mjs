/**
 * The `package.json` npm will read from a packed tarball, a refusal of any
 * tarball where that is open to question, and the archive that was read.
 *
 * **npm drops the first folder of every entry and lets the last one win**, so
 * `zz/package.json` after `package/package.json` is the manifest it publishes,
 * under whatever name, version, and registry it carries. `tar -xO` returns the
 * first. The job that publishes reads tarballs another job made, so it holds
 * them to the plain form `bun pm pack` writes: regular files alone, each at one
 * exact path under `package/`, and nothing after the end. Measured December
 * 22, 2026, on all 31 released packages, the largest of 1,405 entries.
 *
 * Written here rather than read through `tar`, so no second reader can see an
 * entry this one did not. **Publish what `readTarball` returns, never the file
 * it was given.** Two programs can also disagree on where a gzip file ends, and
 * the archive returned is packed again from the bytes that were read.
 */
import { isDeepStrictEqual } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'

const BLOCK = 512

/** The text in a header field, up to its first NUL. */
const text = (field) => {
  const end = field.indexOf(0)
  return field.subarray(0, end === -1 ? field.length : end).toString('utf8')
}

/** The number in an octal header field. The other encoding tar has is refused. */
const octal = (field, name) => {
  const said = text(field).trim()
  if (!/^[0-7]+$/.test(said)) {
    throw new Error(`an entry's ${name} is not an octal number`)
  }
  return Number.parseInt(said, 8)
}

/** What a header's bytes add up to, its own checksum field read as spaces. */
const checksum = (header) =>
  header.reduce((sum, byte, at) => sum + (at >= 148 && at < 156 ? 32 : byte), 0)

/**
 * Whether npm unpacks `path` to one place, and under `package/`.
 *
 * The characters are the ones our packages use. A colon is one to keep out: npm
 * drops a Windows drive on every platform, so `package/c:/package.json` is the
 * manifest too.
 */
const plain = (path) => {
  const [first, ...rest] = path.split('/')
  return (
    first === 'package' &&
    rest.length > 0 &&
    rest.every((part) => /^[\w.@+-]+$/.test(part) && part !== '.' && part !== '..')
  )
}

/**
 * The manifest inside `bytes`, a gzipped tarball, and that tarball packed again
 * from what was read.
 *
 * @param {Uint8Array} bytes - The file's bytes
 * @returns {{ manifest: Record<string, unknown>, tarball: Uint8Array }} The parsed
 *   `package/package.json`, and the tarball to publish
 * @throws where an entry is anything but a regular file under `package/`, a
 *   path comes twice, or there is no manifest
 */
export function readTarball(bytes) {
  const archive = gunzipSync(bytes)
  const seen = new Set()
  let manifest
  let at = 0
  while (at + BLOCK <= archive.length && archive[at] !== 0) {
    const header = archive.subarray(at, at + BLOCK)
    if (octal(header.subarray(148, 156), 'checksum') !== checksum(header)) {
      throw new Error("an entry's checksum does not match its header")
    }
    /* npm reads the prefix field only under these exact bytes. */
    if (header.toString('latin1', 257, 265) !== 'ustar\x0000') {
      throw new Error('an entry is not in the ustar format')
    }
    const prefix = text(header.subarray(345, 500))
    const name = text(header.subarray(0, 100))
    const path = prefix === '' ? name : `${prefix}/${name}`
    const type = String.fromCharCode(header[156])
    if (type !== '0') {
      throw new Error(`\`${path}\` is not a regular file (type ${JSON.stringify(type)})`)
    }
    if (!plain(path)) {
      throw new Error(`\`${path}\` is not a plain path under \`package/\``)
    }
    /* Without case, since the disk npm unpacks to may not tell them apart. */
    if (seen.has(path.toLowerCase())) {
      throw new Error(`\`${path}\` is there twice`)
    }
    seen.add(path.toLowerCase())
    const size = octal(header.subarray(124, 136), 'size')
    const start = at + BLOCK
    if (start + size > archive.length) {
      throw new Error(`\`${path}\` is cut short`)
    }
    if (path === 'package/package.json') {
      manifest = JSON.parse(archive.subarray(start, start + size).toString('utf8'))
    }
    at = start + Math.ceil(size / BLOCK) * BLOCK
  }
  if (archive.subarray(at).some((byte) => byte !== 0)) {
    throw new Error('something follows the end of the archive')
  }
  if (manifest === undefined) {
    throw new Error('there is no `package/package.json`')
  }
  const end = Buffer.alloc(2 * BLOCK)
  return { manifest, tarball: gzipSync(Buffer.concat([archive.subarray(0, at), end])) }
}

/**
 * The fields of `packed` that are not what packing `manifest` at `version` gives.
 *
 * Packing changes two things: the version, and each `workspace:*`, which becomes
 * the sibling's. Everything else has to be the checkout's, since npm acts on
 * fields a manifest here never has: a top-level `tag` wins over `--tag`, and
 * `publishConfig` can name a registry.
 *
 * @param {Record<string, unknown>} packed - The manifest in the tarball
 * @param {Record<string, unknown>} manifest - The one in this checkout
 * @param {string} version - The release's version
 * @param {(name: string) => string | undefined} versionOf - A workspace package's version
 * @returns {string[]} The fields that differ
 */
export function changedFields(packed, manifest, version, versionOf) {
  const wanted = { ...manifest, version }
  for (const field of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    if (manifest[field] !== undefined) {
      wanted[field] = Object.fromEntries(
        Object.entries(manifest[field]).map(([name, range]) => [
          name,
          range === 'workspace:*' ? versionOf(name) : range,
        ]),
      )
    }
  }
  return [...new Set([...Object.keys(wanted), ...Object.keys(packed)])].filter(
    (field) => !isDeepStrictEqual(packed[field], wanted[field]),
  )
}
