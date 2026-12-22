/**
 * The `package.json` npm will read from a packed tarball, and a refusal of any
 * tarball where that is open to question.
 *
 * **npm drops the first folder of every entry and lets the last one win**, so
 * `zz/package.json` after `package/package.json` is the manifest it publishes,
 * under whatever name, version, and registry it carries. `tar -xO` returns the
 * first. The job that publishes reads tarballs another job made, so it holds
 * them to the plain form `bun pm pack` writes: regular files alone, each at one
 * exact path under `package/`, and nothing after the end. Measured December
 * 22, 2026, on four released packages of up to 1,405 entries.
 *
 * Written here rather than read through `tar`, so no second reader can see an
 * entry this one did not.
 */
import { gunzipSync } from 'node:zlib'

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

/** Whether npm unpacks `path` to one place, and under `package/`. */
const plain = (path) => {
  const [first, ...rest] = path.split('/')
  return (
    first === 'package' &&
    rest.length > 0 &&
    rest.every((part) => part !== '' && part !== '.' && part !== '..') &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: a control character is what this refuses
    !/[\\\u0000-\u001f\u007f]/.test(path)
  )
}

/**
 * The manifest inside `bytes`, a gzipped tarball.
 *
 * @param {Uint8Array} bytes - The file's bytes
 * @returns {Record<string, unknown>} The parsed `package/package.json`
 * @throws where an entry is anything but a regular file under `package/`, a
 *   path comes twice, or there is no manifest
 */
export function readManifest(bytes) {
  const archive = gunzipSync(bytes)
  const seen = new Set()
  let manifest
  let at = 0
  while (at + BLOCK <= archive.length && archive[at] !== 0) {
    const header = archive.subarray(at, at + BLOCK)
    if (octal(header.subarray(148, 156), 'checksum') !== checksum(header)) {
      throw new Error("an entry's checksum does not match its header")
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
  return manifest
}
