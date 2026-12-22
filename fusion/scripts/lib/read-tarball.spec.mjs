import { describe, expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import { readManifest } from './read-tarball.mjs'

/** One tar entry, its header's checksum written unless `sum` says otherwise. */
const entry = (path, body, { sum, type = '0' } = {}) => {
  const data = Buffer.from(body)
  const header = Buffer.alloc(512)
  header.write(path, 0)
  header.write('0000644\0', 100)
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124)
  header.write('        ', 148)
  header.write(type, 156)
  header.write('ustar\x0000', 257)
  const total = sum ?? header.reduce((all, byte) => all + byte, 0)
  header.write(`${total.toString(8).padStart(6, '0')}\0 `, 148)
  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
}

const end = Buffer.alloc(1024)
const good = entry('package/package.json', '{"name":"good","version":"1.0.0"}')
const evil = '{"name":"evil","version":"9.9.9"}'
const tarball = (...parts) => gzipSync(Buffer.concat([...parts, end]))

describe('readManifest', () => {
  test('reads the manifest of a plain tarball', () => {
    const packed = tarball(entry('package/dist/index.js', 'export {}'), good)
    expect(readManifest(packed)).toEqual({ name: 'good', version: '1.0.0' })
  })

  test('refuses every way to a second manifest', () => {
    for (const path of [
      'zz/package.json',
      'package/./package.json',
      'package//package.json',
      'package/a/../package.json',
      'package/package.json',
      'package/Package.json',
      'package\\package.json',
      '/package/package.json',
      'package.json',
    ]) {
      expect(() => readManifest(tarball(good, entry(path, evil)))).toThrow()
    }
  })

  test('refuses links, extended headers, and long names', () => {
    for (const type of ['1', '2', '5', 'x', 'g', 'L', 'K', '\0']) {
      expect(() => readManifest(tarball(good, entry('package/other', evil, { type })))).toThrow(
        'not a regular file',
      )
    }
  })

  test('refuses a header whose checksum is wrong', () => {
    expect(() => readManifest(tarball(good, entry('package/other', evil, { sum: 1 })))).toThrow(
      'checksum',
    )
  })

  test('refuses anything after the end, in the archive or as a second gzip member', () => {
    const more = entry('zz/package.json', evil)
    expect(() => readManifest(tarball(good, end, more))).toThrow('follows the end')
    expect(() => readManifest(Buffer.concat([tarball(good), gzipSync(more)]))).toThrow(
      'follows the end',
    )
  })

  test('refuses a tarball with no manifest', () => {
    expect(() => readManifest(tarball(entry('package/index.js', '')))).toThrow('no `package/')
  })
})
