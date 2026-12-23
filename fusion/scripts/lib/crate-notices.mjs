/**
 * The third-party notices of a file built from Rust: which crates are in it,
 * and the license text of each. `crate-licenses.mjs` runs cargo and reads the
 * disk, and this decides what the answer says.
 */

/** The file every package holding a Rust build ships beside it. */
export const NOTICES = 'THIRD-PARTY-NOTICES.txt'

/**
 * The crates published without a license text, each with the text to use and
 * the license it was copied under. A name ending in `*` covers a family from
 * one repository. The first entry that matches is the one used.
 *
 * **Held to the license, so a crate that changes its terms is refused** rather
 * than shipped with the old text.
 */
const SUPPLIED = [
  ['cranelift-*', 'Apache-2.0 WITH LLVM-exception', 'wasmtime.txt'],
  ['jsonschema-*', 'MIT', 'jsonschema.txt'],
  ['objc2-*', 'Zlib OR Apache-2.0 OR MIT', 'objc2.txt'],
  ['oxc_index', 'MIT', 'oxc-index-vec.txt'],
  ['oxc_*', 'MIT', 'oxc.txt'],
  ['pulley-interpreter', 'Apache-2.0 WITH LLVM-exception', 'wasmtime.txt'],
  ['ts-rs', 'MIT', 'ts-rs.txt'],
  ['uuid-simd', 'MIT', 'simd.txt'],
  ['vsimd', 'MIT', 'simd.txt'],
  ['wasmtime-internal-*', 'Apache-2.0 WITH LLVM-exception', 'wasmtime.txt'],
]

/** The supplied text for a crate that carries none, or `undefined`. */
export const suppliedFor = ({ license, name }) =>
  SUPPLIED.find(
    ([pattern, terms]) =>
      terms === license &&
      (pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern),
  )?.[2]

/**
 * Whether a file is a license or a notice, and not source that is named like
 * one. `folder` is the name of the folder it is in: some projects keep every
 * text in `LICENSES`, each file named for the license.
 */
export const isLicenseFile = (name, folder) =>
  (/^licenses$/i.test(folder) ||
    /^(copying|copyright|licen[cs]e|notice|unlicense)s?([-_.][\w.-]*)?$/i.test(name)) &&
  !/\.(c|cc|h|html|js|json|py|rs|sh|toml|ya?ml)$/i.test(name)

/** The crates `cargo tree --prefix none --format {p}` names, once each. */
export const cratesIn = (tree) => {
  const found = new Map()
  for (const line of tree.split('\n')) {
    const [, name, version] = /^(\S+) v(\S+)/.exec(line) ?? []
    if (name) {
      found.set(`${name} ${version}`, { name, version })
    }
  }
  return [...found.values()].sort((a, b) =>
    `${a.name} ${a.version}` < `${b.name} ${b.version}` ? -1 : 1,
  )
}

const ENTITIES = { '&amp;': '&', '&gt;': '>', '&lt;': '<', '&quot;': '"' }

const plain = (html) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x?)([\da-f]+);/gi, (_, hex, code) =>
      String.fromCodePoint(Number.parseInt(code, hex ? 16 : 10)),
    )
    .replace(/&(amp|gt|lt|quot);/g, (entity) => ENTITIES[entity])

/** The same words, whatever the line breaks and spacing. */
const words = (text) => text.replace(/\s+/g, ' ').trim()

/**
 * The notices as one file: the crates, then what the standard library says of
 * itself, then every text once, by number. Most crates ship the same text of
 * the Apache License, which is 11 KB each time.
 *
 * `crates` are `{ license, name, texts, version }`, and `library` is the
 * toolchain's own `COPYRIGHT-library.html`, which also covers the musl a
 * static Linux build links.
 */
export const noticesOf = ({ crates, library, subject }) => {
  const missing = crates.filter(({ texts }) => texts.length === 0)
  if (missing.length > 0) {
    throw new Error(
      `No license text for ${missing.map(({ license, name, version }) => `${name} ${version} (${license})`).join(', ')}. ` +
        'Copy it from the repository of the crate into fusion/licenses, and name it in fusion/scripts/lib/crate-notices.mjs',
    )
  }
  if (!library.includes('Copyright notices for The Rust Standard Library')) {
    throw new Error('The copyright file of the Rust standard library is not the one this reads')
  }
  const numbers = new Map()
  const texts = []
  const numberOf = (text) => {
    const key = words(text)
    if (!numbers.has(key)) {
      texts.push(text.replaceAll('\r\n', '\n').replace(/^\n+/, '').trimEnd())
      numbers.set(key, texts.length)
    }
    return numbers.get(key)
  }
  const list = crates.map(({ license, name, texts: own, version }) => {
    const numbered = [...new Set(own.map(numberOf))].sort((a, b) => a - b)
    return `${name} ${version}\n    ${license}. Text ${numbered.join(', ')}`
  })
  const standard = plain(
    library
      .replace(/<head>.*?<\/head>/s, '')
      .replace(/<h2>Table of Contents<\/h2>\s*<ul>.*?<\/ul>/s, '')
      .replace(/<pre>(.*?)<\/pre>/gs, (_, text) => `Text ${numberOf(plain(text))}`),
  )
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
  const rule = '-'.repeat(80)
  return `${[
    `Third-party notices for ${subject}`,
    'It is built from the Rust crates below, under the licenses named. Each\nnumber is a text at the end of this file.',
    list.join('\n'),
    rule,
    standard,
    ...texts.map((text, at) => `${rule}\nText ${at + 1}\n${rule}\n\n${text}`),
  ].join('\n\n')}\n`
}
