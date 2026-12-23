/**
 * Holds each generated stylesheet to the hand-written sheet it replaced, as a
 * branch of `main` has it: every declaration main's sheet makes, the generated
 * one makes in the same place with the same value, and nothing more, apart
 * from the differences `sheet-parity.json` accepts with a reason.
 *
 *   bun scripts/sheet-parity/main.ts [--ref origin/main] [--only badge] [--ledger]
 *
 * `--ref` is the commit whose hand-written sheets are the reference. Run it
 * after every rebase onto main: a sheet main edited since is a port owed to
 * the family's neutral source. `--only` reads the sheets under one family's
 * folder. `--ledger` prints every difference found as ledger entries, to
 * review and accept, and exits 0.
 *
 * A second sheet main's element imports and the generated element no longer
 * does, such as `shared/floating/entrance.css` or `chat/typing.css`, is folded
 * into the reference,
 * since the family's source now writes it.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { Glob } from 'bun'
import { compareSheets, type Declared, keyOf } from './flatten.js'

const root = join(import.meta.dir, '../../../..')
const styled = 'helix/styled/src'
const args = process.argv.slice(2)
const option = (name: string): string | undefined => {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}
const ref = option('--ref') ?? 'origin/main'
const only = option('--only')
const printLedger = args.includes('--ledger')

/**
 * Accepted differences: by element sheet, then by the reason they are
 * accepted, each difference as the guard prints it, value included, so a
 * later change to main's value is a difference again.
 */
type Ledger = Record<string, Record<string, string[]>>
const ledgerPath = join(import.meta.dir, '../../sheet-parity.json')
const ledger: Ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : {}

try {
  execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {
    cwd: root,
    stdio: 'ignore',
  })
} catch {
  console.error(`${ref} is not a commit here. Fetch it first: git fetch origin main`)
  process.exit(1)
}

/** A file at `ref`, or `undefined` where `ref` has none. */
const atRef = (path: string): string | undefined => {
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 26,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return undefined
  }
}

/** The sheets a module imports, as paths from the repository root. */
const sharedImports = (module: string, source: string): string[] =>
  [...source.matchAll(/from '(\.\.?\/[^']+)\.css\.js'/g)].map((match) =>
    normalize(join(dirname(module), `${match[1]}.css`)),
  )

const generated = [...new Glob('**/*.generated.css').scanSync({ cwd: join(root, styled) })]
  .map((path) => `${styled}/${path.split('\\').join('/')}`)
  .filter((path) => !only || path.startsWith(`${styled}/${only}/`))
  .sort()

const lines: string[] = []
const found: Ledger = {}
let unaccepted = 0
let compared = 0
for (const path of generated) {
  const sheet = path.replace(/\.generated\.css$/, '.css')
  let written = atRef(sheet)
  if (written === undefined) {
    continue
  }
  const module = sheet.replace(/\.css$/, '.ts')
  const theirs = atRef(module) ?? ''
  const ours = existsSync(join(root, module)) ? readFileSync(join(root, module), 'utf8') : ''
  /* An element that still draws its hand-written sheet, such as one main added
     after the pilot wrote its source, holds its generated sheet to nothing. */
  const generatedName = path.slice(path.lastIndexOf('/') + 1)
  if (!ours.includes(`./${generatedName}.js`)) {
    continue
  }
  const kept = new Set(sharedImports(module, ours))
  for (const shared of sharedImports(module, theirs)) {
    if (shared !== sheet && !kept.has(shared)) {
      written += `\n${atRef(shared) ?? ''}`
    }
  }
  compared += 1
  const difference = compareSheets(written, readFileSync(join(root, path), 'utf8'))
  const accepted = new Set(Object.values(ledger[sheet] ?? {}).flat())
  const entries: Array<readonly [string, string]> = [
    ...difference.missing.map((one: Declared) => [`- ${keyOf(one)}`, one.value] as const),
    ...difference.changed.map(
      ([want, got]) => [`~ ${keyOf(want)}`, `${want.value} → ${got.value}`] as const,
    ),
    ...difference.extra.map((one: Declared) => [`+ ${keyOf(one)}`, one.value] as const),
  ]
  const open = entries
    .map(([key, value]) => `${key}: ${value}`)
    .filter((line) => !accepted.has(line))
  if (open.length > 0) {
    unaccepted += open.length
    lines.push(`${sheet.slice(styled.length + 1)} (${open.length})`)
    lines.push(...open.map((line) => `  ${line}`))
    found[sheet] = { TODO: open }
  }
}

if (printLedger) {
  console.log(JSON.stringify(found, null, 2))
  process.exit(0)
}
console.log(lines.join('\n'))
console.log(
  `${compared} generated sheets held to ${ref}: ${unaccepted === 0 ? 'all match or are accepted' : `${unaccepted} differences not accepted`}`,
)
process.exit(unaccepted === 0 ? 0 : 1)
