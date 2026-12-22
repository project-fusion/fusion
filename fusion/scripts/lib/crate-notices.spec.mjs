import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { cratesIn, isLicenseFile, noticesOf, suppliedFor } from './crate-notices.mjs'

const library = `<html><head><title>x</title></head><body>
<h1>Copyright notices for The Rust Standard Library</h1>
<p><b>Copyright:</b> 2005 Rich Felker &amp; others</p>
<pre>The  MIT
terms</pre></body></html>`

const crate = (name, texts) => ({ license: 'MIT', name, texts, version: '1.0.0' })

describe('the notices of a file built from Rust', () => {
  test('lists each crate once, by name', () => {
    expect(cratesIn('b v1.0.0\na v2.0.0 (/path)\nb v1.0.0 (*)\n\n')).toEqual([
      { name: 'a', version: '2.0.0' },
      { name: 'b', version: '1.0.0' },
    ])
  })

  test('refuses a crate that has no license text, by name', () => {
    expect(() => noticesOf({ crates: [crate('bare', [])], library, subject: 'x' })).toThrow(
      'No license text for bare 1.0.0 (MIT)',
    )
  })

  test('refuses a standard library file it cannot read', () => {
    expect(() => noticesOf({ crates: [], library: '<html></html>', subject: 'x' })).toThrow()
  })

  test('writes a text that several share once, the standard library with them', () => {
    const said = noticesOf({
      crates: [crate('a', ['The MIT\r\nterms\n']), crate('b', ['Other', 'The MIT terms'])],
      library,
      subject: 'x',
    })
    expect(said).toContain('a 1.0.0\n    MIT. Text 1\nb 1.0.0\n    MIT. Text 1, 2')
    expect(said).toContain('2005 Rich Felker & others\nText 1')
    expect(said.match(/The MIT\s+terms/g)).toHaveLength(1)
  })

  test('takes a license beside the source, and in a folder of licenses', () => {
    for (const name of ['LICENSE', 'LICENSE-MIT', 'LICENSE.md', 'COPYING', 'UNLICENSE', 'NOTICE']) {
      expect(isLicenseFile(name, 'src')).toBe(true)
    }
    expect(isLicenseFile('MIT.txt', 'LICENSES')).toBe(true)
    expect(isLicenseFile('MIT.txt', 'src')).toBe(false)
    expect(isLicenseFile('copying.rs', 'gc')).toBe(false)
  })

  test('supplies a text only while the crate keeps the license it was copied under', () => {
    const supplied = suppliedFor({ license: 'MIT', name: 'oxc_index' })
    expect(supplied).toBe('oxc-index-vec.txt')
    expect(suppliedFor({ license: 'MIT', name: 'oxc_ast' })).toBe('oxc.txt')
    expect(suppliedFor({ license: 'GPL-3.0', name: 'oxc_ast' })).toBeUndefined()
    expect(existsSync(join(import.meta.dir, '../../licenses', supplied))).toBe(true)
  })
})
