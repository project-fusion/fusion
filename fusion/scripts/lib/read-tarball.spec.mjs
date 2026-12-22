import { describe, expect, test } from 'bun:test'
import { gunzipSync, gzipSync } from 'node:zlib'
import { changedFields, readTarball } from './read-tarball.mjs'

/** One tar entry, its header's checksum written unless `sum` says otherwise. */
const entry = (path, body, { magic = 'ustar\x0000', prefix = '', sum, type = '0' } = {}) => {
  const data = Buffer.from(body)
  const header = Buffer.alloc(512)
  header.write(path, 0)
  header.write('0000644\0', 100)
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124)
  header.write('        ', 148)
  header.write(type, 156)
  header.write(magic, 257)
  header.write(prefix, 345)
  const total = sum ?? header.reduce((all, byte) => all + byte, 0)
  header.write(`${total.toString(8).padStart(6, '0')}\0 `, 148)
  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
}

const end = Buffer.alloc(1024)
const good = entry('package/package.json', '{"name":"good","version":"1.0.0"}')
const evil = '{"name":"evil","version":"9.9.9"}'
const tarball = (...parts) => gzipSync(Buffer.concat([...parts, end]))

describe('readTarball', () => {
  test('reads the manifest of a plain tarball', () => {
    const packed = tarball(entry('package/dist/index.js', 'export {}'), good)
    expect(readTarball(packed).manifest).toEqual({ name: 'good', version: '1.0.0' })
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
      'package/c:/package.json',
      'package/c:package.json',
      '/package/package.json',
      'package.json',
    ]) {
      expect(() => readTarball(tarball(good, entry(path, evil)))).toThrow()
    }
  })

  test('refuses a header whose prefix npm would not read', () => {
    for (const magic of ['', 'ustar  \0']) {
      const second = entry('zz/package.json', evil, { magic, prefix: 'package' })
      expect(() => readTarball(tarball(good, second))).toThrow('ustar')
    }
  })

  test('returns a tarball without what a second reader could find past the end', () => {
    const hidden = Buffer.concat([
      tarball(good),
      Buffer.alloc(16 * 1024 * 1024),
      gzipSync(entry('zz/package.json', evil)),
    ])
    const { tarball: again } = readTarball(hidden)
    expect(gunzipSync(again)).toEqual(Buffer.concat([good, end]))
  })

  test('refuses links, extended headers, and long names', () => {
    for (const type of ['1', '2', '5', 'x', 'g', 'L', 'K', '\0']) {
      expect(() => readTarball(tarball(good, entry('package/other', evil, { type })))).toThrow(
        'not a regular file',
      )
    }
  })

  test('refuses a header whose checksum is wrong', () => {
    expect(() => readTarball(tarball(good, entry('package/other', evil, { sum: 1 })))).toThrow(
      'checksum',
    )
  })

  test('refuses anything after the end, in the archive or as a second gzip member', () => {
    const more = entry('zz/package.json', evil)
    expect(() => readTarball(tarball(good, end, more))).toThrow('follows the end')
    expect(() => readTarball(Buffer.concat([tarball(good), gzipSync(more)]))).toThrow(
      'follows the end',
    )
  })

  test('refuses a tarball with no manifest', () => {
    expect(() => readTarball(tarball(entry('package/index.js', '')))).toThrow('no `package/')
  })
})

describe('changedFields', () => {
  const manifest = {
    dependencies: { '@fusion.dev/a': 'workspace:*', lit: '^3.0.0' },
    name: '@fusion.dev/b',
    publishConfig: { access: 'public' },
    version: '1.0.0',
  }
  const packed = {
    ...manifest,
    dependencies: { '@fusion.dev/a': '1.1.0', lit: '^3.0.0' },
    version: '1.1.0',
  }
  const changed = (more) =>
    changedFields({ ...packed, ...more }, manifest, '1.1.0', (name) =>
      name === '@fusion.dev/a' ? '1.1.0' : undefined,
    )

  test('passes the version and the siblings packing writes', () => {
    expect(changed({})).toEqual([])
  })

  test('names every other change', () => {
    expect(changed({ tag: 'latest' })).toEqual(['tag'])
    expect(changed({ publishConfig: { access: 'public', registry: 'x' } })).toEqual([
      'publishConfig',
    ])
    expect(changed({ scripts: { postinstall: 'x' } })).toEqual(['scripts'])
    expect(changed({ dependencies: { '@fusion.dev/a': '1.0.0', lit: '^3.0.0' } })).toEqual([
      'dependencies',
    ])
  })
})
