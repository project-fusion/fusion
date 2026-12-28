#!/usr/bin/env bun
/**
 * Writes `dist/elements.js`: every element in one file, with everything it
 * needs inside, for a page with no build step.
 *
 * **One file, and every element in it.** A CDN serves each entry of the package
 * with a copy of what the entries share, so a page naming Table and Select
 * registered an element twice, and one naming three families made 57 requests.
 * Timed on December 24, 2026 with Button, Dialog, and Input: this file is ready
 * in 0.22 seconds on a laptop's connection and 1.0 on a slow phone's, and the
 * same three as split files took 0.34 and 1.3. A smaller file of the common
 * elements would save a quarter of that and leave a page with a chart drawing
 * nothing, and nothing saying so.
 *
 * **Built from `dist`, so it runs after the compiler,** and takes the place of
 * what the compiler made of `src/elements.ts`, whose types stay beside it.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { holdsMapComment } from '@fusion.dev/scripts/strip-map-comment'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist/elements.js')

/** The folder of the installed package a file is in, or nothing for a file of Helix's own. */
const installed = (path) => /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0]

/** Each package bundled that is not Helix's, by its folder. */
const bundled = new Set()

const built = await Bun.build({
  conditions: ['production'],
  define: { 'process.env.NODE_ENV': '"production"' },
  entrypoints: [join(root, 'dist/index.js')],
  format: 'esm',
  minify: true,
  plugins: [
    {
      name: 'licenses',
      setup(build) {
        build.onLoad({ filter: /\/node_modules\/.*\.m?js$/ }, ({ path }) => {
          const folder = installed(path)
          if (folder) {
            bundled.add(folder)
          }
          return undefined
        })
      },
    },
  ],
  target: 'browser',
})
if (!built.success || !built.outputs[0]) {
  throw new AggregateError(built.logs, 'dist/elements.js did not build.')
}

/** What a package's license asks to go with every copy of it. */
const licenses = [...bundled].sort().map((folder) => {
  const { license, name, version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license']
    .map((one) => join(folder, one))
    .find((one) => existsSync(one))
  if (!file) {
    throw new Error(`${name} ships no license file for \`dist/elements.js\` to carry.`)
  }
  return `${name} ${version}, ${license}\n\n${readFileSync(file, 'utf8').trim()}`
})

const banner = `/*!\n${['Helix, https://fusion.dev/design. MIT.', ...licenses]
  .join('\n\n---\n\n')
  .replaceAll('*/', '* /')}\n*/\n`
const code = banner + (await built.outputs[0].text())
if (holdsMapComment(code)) {
  throw new Error(
    '`dist/elements.js` holds a source map comment in its code, which a CDN cuts to the end of its line.',
  )
}
await Bun.write(out, code)
/* The compiler's map is of the file this one replaced. */
rmSync(`${out}.map`, { force: true })
