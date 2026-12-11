#!/usr/bin/env bun
/**
 * Collects the manifests and the example files into the catalog the site
 * imports, and writes the whole markdown surface as static files.
 *
 * **The site must not reach out of its own project to find these.** Turbopack
 * cannot statically scope `join(process.cwd(), '..', '..')`, so it traces the
 * whole repository into the server bundle, public folder and all, and warns
 * that "this is usually unintentional and leads to all source files being
 * deployed as part of the server code".
 *
 * Its own advice is to scope the path to a subfolder or to read only in
 * development. This does neither by doing better than both: the app imports a
 * file that is already inside it, so nothing is read at runtime at all and the
 * shaping happens once here instead of once per build of the site.
 *
 * **Generated rather than committed.** It is every example's three sources and
 * every element's tables, derived entirely from files that are already in the
 * repository, so committing it would be a second copy of the examples that can
 * go stale. `turbo.json` runs this before `next build` and before `next dev`,
 * the same way it runs the frame and the specs.
 *
 * **The cost is dev freshness.** Editing an example means re-running this, and
 * the dev server does it on its own: `scripts/dev.mjs` runs `bun run watch`
 * beside `next dev`. That is the trade the warning asks for, and it is worth
 * naming rather than discovering.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { pages as cortexDocPages, docSources as cortexDocSources } from '@fusion.dev/cortex-docs'
import { bubblingOf, catalog, tierOf, withAnatomy } from '@fusion.dev/helix-cem'
import { pages as docPages, reference } from '@fusion.dev/helix-docs'
import { findSitePage, sitePageSources } from '@fusion.dev/insights'
import { documented, root } from '@fusion.dev/scripts/workspace'

const OUT = join(root, 'fusion/site/content/catalog/catalog.generated.json')
const PUBLIC = join(root, 'fusion/site/public')

/**
 * The packages the reference is built from: every documented one, which is a
 * package that publishes `./api.json` and is not private, styled first.
 *
 * **An add-on package adds elements and no family.** `@fusion.dev/helix-sandbox`
 * names the Sandbox family with `@family` on its editor, so the catalog puts
 * the editor on the Sandbox page with its own package's import line, and the
 * page's facts stay those of `@fusion.dev/helix`, which holds the root. The
 * nav lists families, so it gains nothing.
 *
 * **`@fusion.dev/helix-workbench` is not among them**, being private: the spec
 * runner that runs this repository's specs, whose element nobody can install.
 *
 * A reference documents what a reader can take, so this reads a list of
 * packages and filters no tag names downstream: a name filter would have to
 * be updated every time a package grew an element, and would be silent when it
 * was not. `helix api`, `helix mcp`, and `helix scan` read the same list from
 * a project's `node_modules`.
 */
const DOCUMENTED = documented()
const MANIFESTS = DOCUMENTED.map((one) => one.manifest)

/**
 * Where the example files sit, one folder per family, in every documented
 * package.
 *
 * **Both tiers, or the tier switch lies.** Scanning `helix/styled/src` alone
 * makes every example reach the catalog as `styled`, and a reader choosing Base
 * then gets the headless *tables* with the styled *example*, which is the one
 * combination that teaches something untrue. `catalog()` handles both tiers and
 * its spec asserts a headless example at index one.
 *
 * Order matters and styled is first. The canonical example is the family's
 * headline and `catalog()` takes the first it is handed, so a reader with no
 * preference set sees the tier almost everyone consumes.
 */
const EXAMPLES = DOCUMENTED.map((one) => join(root, one.directory, 'src'))

/**
 * Each element's anatomy, by tag, from the `api.json` every documented package
 * writes: `analyze` asks the compiler for it, so the page draws what the
 * package records and `helix api anatomy` prints.
 */
function anatomyOf(packages) {
  const found = {}
  for (const one of packages) {
    const file = join(root, one.api)
    if (!existsSync(file)) {
      continue
    }
    for (const family of JSON.parse(readFileSync(file, 'utf8')).families) {
      for (const element of family.elements) {
        if (element.anatomy) {
          found[element.tagName] = element.anatomy
        }
      }
    }
  }
  return found
}

const manifests = MANIFESTS.map((path) => {
  const file = join(root, path)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { modules: [] }
})

const examples = []
/* The styled tier's baseline pictures, served beside each family's files so
   a reader can compare a render of its own to the one the visual check keeps.
   The headless tier's are pictures of a hand-written sheet, not of Helix. */
const pictured = []
for (const source of EXAMPLES) {
  if (!existsSync(source)) {
    continue
  }
  for (const family of readdirSync(source, { withFileTypes: true })) {
    const dir = join(source, family.name, '.examples')
    if (!family.isDirectory() || !existsSync(dir)) {
      continue
    }
    const listed = readdirSync(dir)
    const pictures = listed.filter((file) => file.endsWith('.png'))
    if (source === EXAMPLES[0]) {
      pictured.push(
        ...pictures.map((file) => ({ family: family.name, file, from: join(dir, file) })),
      )
    }
    for (const file of listed) {
      if (!file.endsWith('.html')) {
        continue
      }
      const slug = file.replace(/\.html$/, '')
      const stylesheet = join(dir, `${slug}.css`)
      /* Read, never converted. `helix component`'s `examples-paired` is what guarantees the
         file is there, so an empty string here means that check is not running
         rather than that the example has no React form. */
      const authored = join(dir, `${slug}.tsx`)
      /* **Named as the sandbox names the files it shows.** An example's sheet
         is `<slug>.css` beside it on disk, and the sandbox hands a reader
         `index.tsx` and `styles.css`, so the import the React form was
         written with pointed at a file that is not among the ones shown.
         Renamed here, where the example becomes something to show, rather
         than on disk, where the slug is what tells the sheets apart. */
      const sheet = `'./${slug}.css'`
      examples.push({
        css: existsSync(stylesheet) ? readFileSync(stylesheet, 'utf8').trim() : '',
        family: family.name,
        html: readFileSync(join(dir, file), 'utf8').trim(),
        /* Only the pictures the site serves, so every render a family's file
           lists is one a reader can open. */
        pictures: source === EXAMPLES[0] ? pictures : [],
        slug,
        tsx: existsSync(authored)
          ? readFileSync(authored, 'utf8').trim().replaceAll(sheet, `'./styles.css'`)
          : '',
      })
    }
  }
}

/* Whether each event bubbles, read from the event classes as `analyze` reads
   them, so a family's `.json` and `/design/api.json` say what each package's
   `api.json` says. */
const families = withAnatomy(
  catalog(manifests, examples, bubblingOf(join(root, 'fusion/site'))),
  anatomyOf(DOCUMENTED),
)
mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, `${JSON.stringify(families)}\n`)

/* Every page's sibling `.md`, as a file in the build output.
 *
 * **Files rather than a route handler**, which is layer 0: static text on our own domain, generated from the
 * repository. A handler would put the same bytes behind a running server, and
 * the point of this surface is that it survives one not running.
 *
 * A catch-all route with `generateStaticParams` was the alternative, and it
 * works but is not what ships. It has to
 * read the MDX and the per-family markdown off disk at request time, which is
 * the filesystem access that takes this app's whole repository into the server
 * bundle; and a root-level catch-all swallows every unmatched URL unless it
 * calls `notFound()` for anything without the extension. Files have neither
 * problem.
 *
 * The `.json` beside each family is the catalog entry verbatim rather than a
 * second shape of it. It is what the page renders from, so anything else would
 * be a third source for one component's API. */
const COMPONENTS = join(PUBLIC, 'design/components')
const DOCS = join(PUBLIC, 'design/docs')
rmSync(COMPONENTS, { force: true, recursive: true })
rmSync(DOCS, { force: true, recursive: true })
mkdirSync(COMPONENTS, { recursive: true })
mkdirSync(DOCS, { recursive: true })
for (const { family, file, from } of pictured) {
  mkdirSync(join(COMPONENTS, family), { recursive: true })
  copyFileSync(from, join(COMPONENTS, family, file))
}

/* The prose documents, cleared by file rather than by folder.
 *
 * Those two directories hold nothing but generated markdown, so removing them
 * whole is safe. These do not: `public/` is the site's asset root and
 * `public/insights/` holds the pictures the cards use. Deleting either would
 * take real files with it.
 *
 * Clearing at all is not tidiness. Without it a deleted page leaves its `.md`
 * behind, still served, still linked from nothing, and `turbo run routes -- --check` reports
 * it as a document no route points at. */
for (const dir of [PUBLIC, join(PUBLIC, 'insights')]) {
  if (!existsSync(dir)) {
    continue
  }
  for (const entry of readdirSync(dir)) {
    if (entry.endsWith('.md')) {
      rmSync(join(dir, entry))
    }
  }
}

/* The `.md` prints what the page shows by default: the styled elements of
   every documented package, so the Sandbox page prints the editor beside the
   shell it is slotted into. */
const printed = {
  modules: manifests.flatMap((manifest) =>
    (manifest.modules ?? []).map((module) => ({
      ...module,
      declarations: (module.declarations ?? []).filter(
        (declaration) => declaration.tagName && tierOf(declaration.tagName) === 'styled',
      ),
    })),
  ),
}
for (const family of families) {
  writeFileSync(join(COMPONENTS, `${family.slug}.json`), `${JSON.stringify(family, null, 2)}\n`)

  /* The lede is what the manifest knows and the reference does not print:
     where the family is in the library, what it answers to, how stable it is,
     and where its source lives. Deliberately not the summary, which the root
     element prints two lines further down and would otherwise say twice. */
  const facts = [
    ['Category', family.category],
    ['Status', family.status],
    ['Since', family.since],
    ['Aliases', family.aliases.join(', ')],
    ['Source', family.source],
  ].filter(([, value]) => value)

  /* **The guidance, after the import block and before the API**, which is
     where the family page puts its Guidelines section: what the family is,
     then when to choose it, then how to configure it. Each alternative links
     to the other family's `.md`, so an agent reading this file follows the link
     to the family it should have used. The headings are one level below
     Guidelines, which `reference` sets at the family's depth. */
  const lowered = (text) =>
    /^[A-Z](?![A-Z])/.test(text) ? text[0].toLowerCase() + text.slice(1) : text
  const guidance = [
    ...(family.use.length > 0
      ? ['# When to Use', '', ...family.use.map((line) => `- ${line}`), '']
      : []),
    ...(family.instead.length > 0
      ? [
          '# When to Use Something Else',
          '',
          ...family.instead.map(
            (one) =>
              `- [${one.label}](/design/components/${one.slug}.md): ${lowered(one.description)}`,
          ),
          '',
        ]
      : []),
    ...(family.practice.length > 0
      ? [
          `# Using ${family.label}`,
          '',
          ...family.practice.flatMap((one, at) => {
            const example =
              family.examples.find(
                (it) => one.example && it.slug === one.example && it.tier === 'styled',
              ) ?? family.examples.find((it) => one.example && it.slug === one.example)
            return [
              `${at + 1}. **${one.rule}**${one.reason ? ` ${one.reason}` : ''}`,
              ...(example
                ? [
                    '',
                    '   ```html',
                    ...example.html
                      .trim()
                      .split('\n')
                      .map((line) => `   ${line}`),
                    '   ```',
                  ]
                : []),
            ]
          }),
          '',
        ]
      : []),
    ...(family.anatomy.length > 0
      ? [
          '# Anatomy',
          '',
          ...family.anatomy.map(
            (one, at) =>
              `${at + 1}. \`${one.name}\`${one.optional ? ' (optional)' : ''}${
                one.description ? `: ${lowered(one.description)}` : ''
              }`,
          ),
          '',
        ]
      : []),
  ]

  /* The manifests the page is printed from: the styled tier's, and each
     other package's that adds a styled element to the family. */
  const from = DOCUMENTED.filter(
    (one, at) =>
      at === 0 ||
      family.elements.some((element) => element.package === one.name && element.tier === 'styled'),
  ).map((one) => one.manifest)
  writeFileSync(
    join(COMPONENTS, `${family.slug}.md`),
    reference(printed, {
      examples: { [family.slug]: family.examples },
      families: [family.slug],
      /* No timestamp. A generated file carrying the time it was written differs
         from itself on every run, which turns a `--check` into noise and a diff
         into a lie about what changed. The source is the provenance that
         matters, and git holds the rest. */
      frontmatter: [
        ['title', family.label],
        ['description', family.summary || `The ${family.label} component family.`],
        ['path', `/design/components/${family.slug}`],
        ['source', `${from.join(', ')}, and ${family.source}`],
      ],
      guidelines: { [family.slug]: guidance },
      lede: facts.length > 0 ? [...facts.map(([key, value]) => `- **${key}:** ${value}`), ''] : [],
      title: family.label,
      /* The styled block, as the page shows by default: the `.md` documents
         the styled elements, and the headless block is in the `.json`. */
      usage: { [family.slug]: family.usage.styled },
    }),
  )
}

/* The documentation pages, as the MDX the package ships.
 *
 * Served as the source rather than as a transform of it. All of these are
 * markdown with frontmatter and no live JSX, so the source is what a reader
 * wants and a conversion step would be a second thing that can be wrong. */
/* **A page the registry names and the tree no longer has is skipped, loudly.**
 *
 * `regen` runs `analyze` at position 2, which builds this package, and `gen:docs`
 * at position 9, which is what rewrites `pages.generated.ts`. Delete a page and
 * the registry still names it for those seven steps, so opening it threw
 * `ENOENT` and the whole chain stopped at position 2, before the step that
 * would have fixed it ever ran. The recovery was `turbo run docs` before
 * `regen`, which is one command and was written down nowhere.
 *
 * **The message is the point, not the skip.** `No such file or directory` names
 * a missing page and the fault is a stale registry, so a reader goes looking in
 * the wrong place. Skipping without saying so would be worse than the crash: a
 * page genuinely lost would build clean and be silently absent from the site.
 * So this names the registry, names the generator that rewrites it, and counts
 * what it dropped. */
let stale = 0
for (const page of docPages) {
  const file = join(root, 'helix/docs/content', `${page.slug}.mdx`)
  if (!existsSync(file)) {
    stale += 1
    console.warn(
      `catalog: pages.generated.ts names ${page.slug}.mdx and the tree does not have it, ` +
        'so it is skipped. The registry is stale rather than the page missing: ' +
        '`turbo run docs` rewrites it, and `regen` does that at position 9.',
    )
    continue
  }
  writeFileSync(join(DOCS, `${page.slug}.md`), readFileSync(file, 'utf8'))
}

/* Cortex's docs, the same way: the MDX its package ships, as each page's
 * Markdown sibling. Read from the inlined sources, which the package's own
 * build writes, so a page its registry names and has no file for has already
 * failed that build. */
const CORTEX_DOCS = join(PUBLIC, 'agents/docs')
rmSync(CORTEX_DOCS, { force: true, recursive: true })
mkdirSync(CORTEX_DOCS, { recursive: true })
for (const page of cortexDocPages) {
  writeFileSync(join(CORTEX_DOCS, `${page.slug}.md`), cortexDocSources[page.slug] ?? '')
}

/* The prose pages.
 *
 * A page whose copy lives in a typed module renders that module as markdown,
 * from the same object the page renders as Helix markup. Neither is the source
 * and neither can drift: there is one set of words.
 *
 * A page that has not moved its copy yet gets the title, the summary and a
 * pointer, which is honest and close to useless. An `.md` that invented the
 * prose would be the stale parallel site this arrangement exists to prevent. */
const { routes } = await import('../content/routes/routes.ts')
const { renderCopy, copyFor } = await import('../utils/copy-markdown/copy-markdown.ts')
/* `@fusion.dev/insights` is generated by `turbo run content`, which `regen`
   therefore runs before this. Taken stale, every removed page is written back
   out as a file no route points at, and `turbo run routes` reports it without
   naming what put it there. */
const { SERVICES } = await import('../content/services/services.ts')
let prose = 0

for (const route of routes()) {
  if (route.kind === 'component' || route.kind === 'doc') {
    continue
  }
  const file = route.path === '/' ? 'index.md' : `${route.path.slice(1)}.md`
  mkdirSync(dirname(join(PUBLIC, file)), { recursive: true })

  /* A page whose prose is MDX serves the file. Nothing is rendered, nothing is
     serialized, and there is no second copy to keep in step: the document a
     reader gets is the document the writer wrote. */
  const slug = route.path.split('/').at(-1) ?? ''
  const written = findSitePage(route.path) ?? (sitePageSources[slug] ? { slug } : undefined)
  if (written) {
    /* The file, and then whatever registry the page says belongs in its
       document. `/services` is the only one: its three offers are a list
       several pages read, so they stay in `services.ts` and the document is the
       prose plus a table of them. Not a third way of producing markdown, but
       the two that already exist, one after the other. */
    const appended =
      written.appends === 'services'
        ? [
            '',
            '## What We Take On',
            '',
            '| Offer | Duration | What it includes | What it leaves you |',
            '| --- | --- | --- | --- |',
            ...SERVICES.map(
              (service) =>
                `| ${service.name} | ${service.duration} | ${service.includes.join('; ')} | ${service.outcome} |`,
            ),
            '',
          ].join('\n')
        : ''
    writeFileSync(join(PUBLIC, file), `${sitePageSources[written.slug] ?? ''}${appended}`)
    prose += 1
    continue
  }

  const copy = copyFor(route.path)
  writeFileSync(
    join(PUBLIC, file),
    copy
      ? renderCopy(route, copy)
      : [
          '---',
          `title: ${route.title}`,
          `description: ${route.description}`,
          `path: ${route.path}`,
          '---',
          '',
          `# ${route.title}`,
          '',
          route.description,
          '',
          'This page renders from a typed module rather than from markdown.',
          `Read it at ${route.path}.`,
          '',
        ].join('\n'),
  )
  prose += 1
}

const elements = families.reduce((total, family) => total + family.elements.length, 0)
console.log(
  `catalog: ${families.length} families, ${elements} elements, ${examples.length} examples, ` +
    `${families.length * 2 + docPages.length - stale + prose} files in public` +
    (stale > 0 ? `, and ${stale} the registry named that the tree does not have` : ''),
)
