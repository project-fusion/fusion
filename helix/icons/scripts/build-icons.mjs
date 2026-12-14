#!/usr/bin/env node
/**
 * Generates the Helix set, through the generator the package publishes.
 *
 * **The same tool a consumer runs**, called with this set's own sources: the
 * names in `icons.txt`, resolved from `@phosphor-icons/core` at build time,
 * regular weight and then fill, then `raw/` for the marks that are not
 * Phosphor at all.
 * Six megabytes of every icon at every weight sits in `node_modules`; what ships
 * is the handful named here.
 *
 * **Regular rather than bold** (the owner, December 14, 2026: "yes,
 * regular"). Bold was the default until then, chosen to match the medium
 * weight of a row's words; the owner judged the bold glyphs heavy across the
 * app, and regular is what every other library draws. Bold stays a subpath,
 * `@fusion.dev/helix-icons/bold`, for a consumer who wants it. The four
 * `-fill` names miss in `regular/` and land in `fill/`, which is deliberate:
 * fill is a different statement from weight.
 *
 * **The index is written for the default weight alone.** It names every glyph,
 * so no bundler can drop any of it, and a copy per weight would charge every
 * subpath for the door only markup uses.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../src/build.ts'

// `fileURLToPath`, not `import.meta.dir`: the latter is Bun's and is undefined
// under node, which is what runs the tooling scripts.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const PHOSPHOR = join(ROOT, 'node_modules/@phosphor-icons/core/assets')
const RAW = join(ROOT, 'helix/icons/raw')
const LIST = join(ROOT, 'helix/icons/icons.txt')

/**
 * The weights the package publishes, and what each one is for.
 *
 * Two, rather than Phosphor's six. `regular` is the default; `bold` is the one a
 * consumer asks for where a heavier mark suits their type. The rest have no
 * consumer and each costs the published package another fifty kilobytes, so they
 * are a line here on the day one does.
 */
const WEIGHTS = [
  { name: 'regular', suffix: '' },
  { name: 'bold', suffix: '-bold' },
]

/**
 * Brand marks Phosphor also draws, taken instead from the brand's own mark in
 * `raw/`, so the logo on a page is the one the brand publishes (the owner,
 * December 9, 2026). Phosphor's are redrawn to its grid and stroke.
 */
const OFFICIAL = ['linkedin-logo', 'x-logo']

const names = readList(LIST)
const [first] = WEIGHTS
for (const { name: weight, suffix } of WEIGHTS) {
  const many = build({
    index: weight === first.name,
    names,
    out:
      weight === first.name
        ? join(ROOT, 'helix/icons/src/generated.ts')
        : join(ROOT, `helix/icons/src/${weight}.generated.ts`),
    sources: [
      { directory: join(PHOSPHOR, weight), except: OFFICIAL, suffix },
      { directory: join(PHOSPHOR, 'fill'), except: OFFICIAL },
      { directory: RAW },
    ],
    typeImport: './types.js',
  })
  console.log(`icons: ${many} generated at ${weight}`)
}

/** The names this set carries, one per line, `#` for a comment. */
function readList(at) {
  return readFileSync(at, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .sort()
}
