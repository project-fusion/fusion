#!/usr/bin/env node
/**
 * Inlines every page's MDX into `src/sources.generated.ts`, as `docSources`.
 *
 * **For a site to render the pages without reading files.** A page that reads
 * its MDX at request time is filesystem access a bundler traces into a server
 * bundle, so `@fusion.dev/helix-docs` inlines its pages the same way, and
 * fusion.dev renders both packages from strings. The registry stays the list of
 * pages: a page it names that has no file fails here, and a file it does not
 * name is not inlined.
 *
 * Run by the package's own `build` and `typecheck`, so the module is on disk
 * before `tsc` reads it, and git-ignored, so the files in `content/` stay the
 * only source.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '..')
const { pages } = await import(join(PACKAGE, 'src/registry.ts'))

const missing = pages.filter((page) => !existsSync(join(PACKAGE, 'content', `${page.slug}.mdx`)))
if (missing.length > 0) {
  console.error(
    `cortex-docs: the registry names ${missing.map((page) => `${page.slug}.mdx`).join(', ')}, and content/ has no such file.`,
  )
  process.exit(1)
}

const sources = Object.fromEntries(
  pages.map((page) => [
    page.slug,
    readFileSync(join(PACKAGE, 'content', `${page.slug}.mdx`), 'utf8'),
  ]),
)

writeFileSync(
  join(PACKAGE, 'src/sources.generated.ts'),
  `/**
 * Every page's MDX, inlined by \`bun run docs\` in \`cortex/docs\`. Do not edit:
 * the files in \`content/\` are the source, and the package's \`build\` writes
 * this module again from them.
 */
export const docSources: Record<string, string> = ${JSON.stringify(sources, null, 2)}
`,
)
console.log(`cortex-docs: inlined ${pages.length} pages`)
