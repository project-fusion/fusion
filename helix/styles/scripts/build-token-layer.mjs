#!/usr/bin/env bun
/**
 * Writes the token layer from `helix/styles/src/tokens.ts`.
 *
 * Two outputs from one source: the semantic block inside `tokens.css`, and
 * `tokens.json` for everything that needs to know a token's name without
 * parsing a stylesheet to find out.
 *
 * **The stylesheet on its own has no reader that can be checked.** The
 * Foundations pages are written by a person reading it, so a token name that
 * does not exist reaches them unchallenged. A JSON map is the reader those
 * pages need.
 *
 * **The whole of `tokens.css` is written here**, from three sources: the
 * hand-written `src/_modes.css`, which holds the color modes' structure, the
 * registry, and the hand-written `src/_preferences.css`, the reader's
 * preferences that set tokens, which have to come after them. It used to be a generated region fenced inside a hand-written file,
 * which left a source nobody could regenerate and an output nobody could own.
 *
 * The prose between tokens comes across as comments in the order it was
 * written, so the generated stylesheet reads the way the hand-written one did.
 * That is not decoration: most of the reasoning in this design system's color
 * work is in those paragraphs.
 *
 * `turbo run token-layer` writes, `turbo run token-layer -- --check` fails when the
 * outputs and the source disagree.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { emit } from '@fusion.dev/scripts/emit'
import { formatted } from '@fusion.dev/scripts/formatted'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const CSS = join(ROOT, 'helix/styles/src/tokens.css')
const JSON_OUT = join(ROOT, 'helix/styles/dist/tokens.json')

const MODES = join(ROOT, 'helix/styles/src/_modes.css')
const PREFERENCES = join(ROOT, 'helix/styles/src/_preferences.css')

const { TOKENS, TOKEN_GROUPS } = await import('../src/tokens.ts')

/* The comments are read back out of the module's own source, because a
   comment is not a value and TypeScript does not hand one to a caller. The
   values come from the module itself: each builder returns the CSS it
   declares, and a bare number is its own CSS. */
const source = readFileSync(join(ROOT, 'helix/styles/src/tokens.ts'), 'utf8')
const body = source.slice(source.indexOf('export const TOKENS: Token[] = ['))
const values = new Map(TOKENS.map(([name, value]) => [name, String(value)]))

const declarations = []
const order = []
/* A comment, or the opening of an entry: `[` and the quoted name. A value
   never holds a quoted string straight after a `[`, since the one array a
   builder takes, a shadow's lengths, holds lengths. The order the names are
   met in is held to the module's own below, so a reader that skips an entry
   says so. */
const pattern = /\/\*([\s\S]*?)\*\/|\[\s*'((?:[^'\\]|\\.)*)',/g
for (const match of body.matchAll(pattern)) {
  if (match[1] !== undefined) {
    const lines = match[1]
      .trim()
      .split('\n')
      .map((line) => line.trim())
    declarations.push(
      lines.length === 1
        ? `  /* ${lines[0]} */`
        : `  /* ${lines[0]}\n${lines
            .slice(1)
            .map((line) => (line ? `     ${line}` : ''))
            .join('\n')} */`,
    )
    continue
  }
  const name = match[2].replace(/\\'/g, "'")
  order.push(name)
  declarations.push(`  --helix-${name}: ${values.get(name)};`)
}
if (order.join('\n') !== TOKENS.map(([name]) => name).join('\n')) {
  console.error(
    'token layer: the entries read from tokens.ts are not the entries it exports, in order.\n' +
      '  The reader in this script did not understand an entry it was handed.',
  )
  process.exit(1)
}

/* Every token in the registry has to reach the stylesheet.
   
   Counting the source and reporting that number lets declarations go missing
   while this says "177 tokens, current". The output is what a browser reads, so
   the output is what gets counted. */
const emitted = declarations.filter((line) => line.startsWith('  --helix-')).length
if (emitted !== TOKENS.length) {
  console.error(
    `token layer: ${TOKENS.length} tokens in the registry and ${emitted} reached the stylesheet.\n` +
      '  The reader in this script did not understand an entry it was handed.',
  )
  process.exit(1)
}

const block = `/* Generated from src/tokens.ts by \`turbo run token-layer\`. Do not edit. */\n:root,\n[data-helix-theme] {\n${declarations.join('\n')}\n}`

/* The whole file: the modes, the tokens, then the preferences. The generated
   block declares only `--helix-*` and the modes only `--_helix-*` and
   `color-scheme`, so nothing in one can be overridden by the other.

   **The preferences come last because they override the tokens on purpose**:
   reduced motion, reduced transparency, more contrast, and forced colors, on
   the tokens' own selectors. They were in `base.css`, which only wins while a
   page loads it after this file, and on fusion.dev the build loaded this file
   second. In one file the order holds. */
/* **The banner, because nothing else in the file says it is generated.**
   `elements.css` carries one and this did not, so the only tracked stylesheet a
   contributor is most likely to open and edit by hand was the one that gave no
   warning: the next `token-layer` run overwrites it and the edit is gone with no
   conflict to notice. The hand-written half is named, so the banner also says
   where an edit belongs. */
const BANNER = `/* Generated by helix/styles/scripts/build-token-layer.mjs. Do not edit.
 *
 * The tokens come from \`src/tokens.ts\`, the color modes above them from
 * \`src/_modes.css\`, and the preferences after them from
 * \`src/_preferences.css\`. Edit one of those and run \`turbo run token-layer\`.
 */\n\n`

const css = formatted(
  `${BANNER}${readFileSync(MODES, 'utf8').trimEnd()}\n\n${block}\n\n${readFileSync(PREFERENCES, 'utf8').trimEnd()}\n`,
  'tokens.css',
)

/* The JSON, which is what a document renders from and what an agent reads.
   
   **An array, not an object keyed by name.** Declaration order is content here:
   the surfaces read as a ladder and the sizes read as a scale, and both become
   a list the moment they are alphabetized. `useSortedKeys` would do exactly
   that to an object and be right to, since nothing about an object promises an
   order. An array promises one. */
const entries = TOKENS.map(([name, value, description]) => ({
  category: name.split('-')[0],
  ...(description ? { description } : {}),
  name: `--helix-${name}`,
  value: String(value),
}))
const categories = [...new Set(entries.map((entry) => entry.category))]
/* Through the formatter like everything else generated here. `JSON.stringify`
   with an indent is close to what biome writes and not the same, and a
   generated file the formatter would rewrite is a check failing over bytes
   nobody typed. */
const json = formatted(
  `${JSON.stringify({ categories, count: entries.length, groups: TOKEN_GROUPS, tokens: entries }, undefined, 2)}\n`,
  'tokens.json',
)

const check = process.argv.includes('--check')
const hint = 'Run `turbo run token-layer`.'
/* Neither of these is tracked, so a tree nobody has built has nothing to
   compare: `emit` says which file and passes, and the count line says so too
   rather than reporting a layer it never read as current. */
const outcomes = [emit(CSS, css, { check, hint }), emit(JSON_OUT, json, { check, hint })]
if (outcomes.some((outcome) => outcome.stale)) {
  process.exit(1)
}
const state = check
  ? outcomes.some((outcome) => outcome.absent)
    ? 'not generated yet'
    : 'current'
  : 'written'
console.log(`token layer: ${TOKENS.length} tokens in ${categories.length} categories ${state}`)
