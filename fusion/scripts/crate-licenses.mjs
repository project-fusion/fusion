/**
 * Writes the license of every crate linked into a file built from Rust.
 *
 * A license asks for its text beside every copy, and a binary holds a copy of
 * each crate it links. So the list is written by whatever builds the file, from
 * the same lockfile, target and features, and is refused where one crate has no
 * text to give.
 *
 *   node fusion/scripts/crate-licenses.mjs --package fusion-helix-cli \
 *     --target aarch64-apple-darwin --out THIRD-PARTY-NOTICES.txt -- --no-default-features
 *
 * What follows `--` is what `cargo build` was given to choose features. It
 * takes nothing but Node, since the binaries are built on runners that install
 * none of this repository's packages.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cratesIn, isLicenseFile, noticesOf, suppliedFor } from './lib/crate-notices.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const { positionals: features, values } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, package: { type: 'string' }, target: { type: 'string' } },
})
const { out, package: name, target } = values
if (!out || !name || !target) {
  console.error('crate-licenses: needs --package, --target and --out')
  process.exit(1)
}

const cargo = (...args) =>
  execFileSync('cargo', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

/* `no-proc-macro`, and no build dependency: both run while compiling, and
   neither is in what they compile. */
const tree = cargo(
  'tree',
  '--locked',
  '--package',
  name,
  '--target',
  target,
  '--edges',
  'normal,no-proc-macro',
  '--prefix',
  'none',
  '--format',
  '{p}',
  ...features,
)
const { packages } = JSON.parse(
  cargo('metadata', '--format-version', '1', '--locked', '--filter-platform', target),
)

/* Every folder of the crate, since one that vendors C has that code's license
   beside it. */
const textsOf = (directory) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && isLicenseFile(entry.name, basename(entry.parentPath)))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => readFileSync(path, 'utf8'))
    .filter((text) => text.trim() !== '')

const crates = cratesIn(tree).flatMap(({ name: crate, version }) => {
  const found = packages.find((each) => each.name === crate && each.version === version)
  if (!found) {
    throw new Error(`cargo names ${crate} ${version} in the tree and not in its metadata`)
  }
  /* One of this repository's own, under the package's LICENSE. */
  if (found.source === null) {
    return []
  }
  const own = textsOf(dirname(found.manifest_path))
  const supplied = own.length === 0 ? suppliedFor(found) : undefined
  const texts = supplied ? [readFileSync(join(root, 'fusion/licenses', supplied), 'utf8')] : own
  return [{ license: found.license ?? 'See the text', name: crate, texts, version }]
})

const sysroot = execFileSync('rustc', ['--print', 'sysroot'], { cwd: root, encoding: 'utf8' })
const library = join(sysroot.trim(), 'share/doc/rust/COPYRIGHT-library.html')
if (!existsSync(library)) {
  throw new Error(
    `The Rust toolchain has no ${library}, which holds the standard library's notices`,
  )
}

const notices = noticesOf({
  crates,
  library: readFileSync(library, 'utf8'),
  subject: `${name}, built for ${target}`,
})
writeFileSync(resolve(out), notices)
console.log(`crate-licenses: ${crates.length} crates in ${name} for ${target}, written to ${out}`)
