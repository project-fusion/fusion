/**
 * The visual tests' config for this repository: every Helix example, in both
 * tiers, at 640 light, 390 light and 640 dark.
 *
 * **Everything Fusion-specific about the visual check is here, and nothing of
 * it is in the package.** The two tiers, `frame.css`, Helix's `whenSettled`,
 * the measured cost of each family, the diagnostics and how a baseline is
 * retaken are facts about this repository. `helix visual` is the harness
 * that pictures them for any project.
 *
 * **The headless tier links no stylesheet from outside its own directory.**
 * Each `.examples/preview.html` there renders one family against
 * `preview.css`, a hand-written sheet with no token, no theme and a fixed
 * seven-value gray ramp, which is the determinism a comparison needs with
 * nothing asked of anybody. A page links it as `styles.css`, and `files`
 * answers that with the sheet beside it.
 *
 * **The styled tier needs `frame.css`, and without it the pages look
 * plausible rather than broken.** A styled sheet resolves design tokens, and
 * `frame.css` is the only file that defines them for a page assembled here.
 * Measured at 640 without it, 23 of the 30 `<helix-icon>` elements in the
 * corpus were 100 pixels or wider and three pages overflowed: `app-header` at
 * 707, `pin-input` at 984 and `toolbar` at 667. A baseline taken that way
 * defends the broken picture. `turbo run frame` writes it, and the scripts
 * that run this build it first.
 *
 * **The three brand faces are served, because `frame.css` asks for them.**
 * Unserved, `document.fonts` reported `Fusion Sans: error` and the styled tier
 * was drawn in the platform's `sans-serif`. `helix visual` fails an entry whose font
 * does not load.
 *
 * **Every family is pictured whatever changed**, unlike parity and hydration.
 * A family's render reads the tokens, the base element, the shared sheets, the
 * icons and the bundle, and packages outside the two tiers such as
 * `helix/map`, so a scope drawn from the changed paths would miss pictures.
 *
 * **Dark is a third picture because a whole mode was unwatched.** Orb shipped
 * a near-black red on a near-black ground in dark, reading `lab()` channels as
 * red, green and blue, and nothing pictured dark.
 */
import { join } from 'node:path'
import { defineConfig, type Inspected } from '@fusion.dev/helix-cli/visual'
import { ESTIMATE, measured } from '@fusion.dev/scripts/cost'
import { ARTIFACT, root, SOURCE } from '@fusion.dev/scripts/workspace'

/** A headless example links its own sheet as `styles.css`. */
const files = { 'styles.css': '{stem}.css' }

/**
 * The diagnostics bundle and both manifests, built once per run and only when
 * the first example asks: every page pictured is an example as a reader copies
 * it, so each is diagnosed where it stands, after its first picture.
 */
let built: Promise<{ manifests: Record<string, unknown>; source: string }> | undefined
const diagnostics = () => {
  built ??= (async () => {
    const bundled = await Bun.build({
      /* Production, as a page loads it: since Bun 1.4 a bundle takes the
         `development` condition unless told otherwise. */
      define: { 'process.env.NODE_ENV': JSON.stringify('production') },
      entrypoints: [join(root, 'helix/diagnostics/src/index.ts')],
      target: 'browser',
    })
    if (!bundled.success) {
      throw new Error(`the diagnostics would not build: ${bundled.logs.join('; ')}`)
    }
    const read = async (path: string) => JSON.parse(await Bun.file(join(root, path)).text())
    return {
      manifests: {
        '@fusion.dev/helix': await read(ARTIFACT.styledManifest),
        '@fusion.dev/helix-headless': await read(ARTIFACT.headlessManifest),
      },
      source: await bundled.outputs[0].text(),
    }
  })()
  return built
}

export default defineConfig({
  /* Each example's accessibility tree beside its pictures, so a lost name or
     role fails where no pixel moved. */
  aria: true,
  /* Text a box cuts off, text or controls that collide in the flow, and every
     ink against the ground it is painted on, in light and in dark, on each
     example as it was pictured. Contrast had a job of its own, which rendered
     every example a second time to read it. `color-border` draws lines that
     separate and answers to no target. Each record lists the pairs it
     measured, and `bun run contrast:coverage` names the modeled pairs no
     example paints. */
  checks: {
    clipped: true,
    contrast: { rules: ['var(--helix-color-border)'] },
    overlap: true,
  },
  /* **Two pixels Chromium antialiases differently after a switch in place.**
     The dark shot is taken on the wide page switched to dark, and there the
     field's rounded corner loses the faint blue it has on a fresh load. No
     style reaches it, so the shot is allowed those two and no more: should it
     stop differing, the run fails and this goes. */
  exceptions: [
    {
      entry: 'headless/combobox',
      measured:
        "two pixels just outside the field's lower-left corner, blue 7 and 23 on a fresh load and black after the switch, in each of 17 runs to October 10, 2026",
      pixels: 2,
      reason:
        "The field's rounded border is antialiased at its corner differently once the page switches to dark in place.",
      shot: 'dark',
    },
    {
      alternate: true,
      entry: 'material/line-chart',
      measured:
        "one of two pictures, 83 raw pixels apart and 2 once anti-aliasing is set aside, along the opaque chart's two curves; 7 of 40 verify runs to December 8, 2026 drew the other, and one commit drew both on runs on the same runner image",
      reason:
        'The dark line chart draws one of two ways depending on the machine the shard runs on, and nothing in the page decides which.',
      shot: 'dark',
    },
  ],
  inspect: {
    /* The CI sink over every example this shard pictured: the file the
       `telemetry` job sends, and the summary here. A dead part, a dead hook,
       an attribute the element does not take, or a value it does not allow
       fails the run, as a moved pixel does. A retake is not held up by it,
       being about pictures. */
    report: async (runs: Inspected[], { update }) => {
      const { ciSink } = await import(join(root, 'helix/diagnostics/src/ci.ts'))
      const diagnosed = ciSink(
        runs.map((one) => one.result),
        { file: join(root, '.local/diagnostics/examples.json') },
      )
      console.error(diagnosed.summary)
      return { failed: diagnosed.code === 1 && !update }
    },
    run: async ({ entry, page }) => {
      const { manifests, source } = await diagnostics()
      return page.evaluate(
        async ({ manifests, page, source }) => {
          const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
          const { diagnose } = await import(url)
          URL.revokeObjectURL(url)
          return diagnose({
            detail: { pages: 'full' },
            environment: 'ci',
            page,
            project: { name: 'fusion examples', tags: ['fusion'] },
            tiers: Object.entries(manifests).map(([name, manifest]) => ({ manifest, name })),
          })
        },
        { manifests, page: `/${entry.id}`, source },
      )
    },
  },
  /* What a changed region is traced to: each tag's file, from the manifests
     the build writes. */
  manifest: ['helix/headless/custom-elements.json', 'helix/styled/custom-elements.json'],
  retake:
    'Comment `/retake` and the entries on the pull request, as the run names them (`danger/menu`) or by the family alone (`menu`) for every group it is pictured in, or dispatch the `Visual baselines` workflow on your branch to retake every one, and review the commit it makes on the branch.',
  serve: {
    '/fonts/': 'fusion/site/public/fonts/',
    '/frame.css': 'fusion/site/public/sandbox/frame.css',
    '/frame.js': 'fusion/site/public/sandbox/frame.js',
    '/glass-ground.css': 'fusion/site/preview/preview-glass-ground.css',
    '/glass.js': 'fusion/site/public/sandbox/glass.js',
    /* The examples' own pictures and clips, which the site serves from the same
       path. Unserved, Video Playlist's thumbnails and Lightbox's photos were
       pictured as broken images. */
    '/media/': 'fusion/site/public/media/',
  },
  settle: { readyProperty: 'whenSettled' },
  /* By what each family took on a runner, which is what `plan-browser.mjs`
     sizes the shards from, so the count it plans and the packing here agree. */
  shard: { cost: measured('visual'), perShot: ESTIMATE.visual.per },
  /* The wide shot keeps the empty suffix, so its baselines keep the name they
     were first committed under: `preview.png`. Dark before narrow, so dark is
     taken on the wide page in place and only narrow loads it again. */
  shots: [
    { name: 'wide', scheme: 'light', suffix: '', width: 640 },
    { name: 'dark', scheme: 'dark', width: 640 },
    { name: 'narrow', scheme: 'light', width: 390 },
  ],
  sources: [
    {
      files,
      glob: '{name}/.examples/preview.html',
      kind: 'html',
      name: 'headless',
      root: SOURCE.headless,
      scripts: ['/frame.js'],
    },
    {
      files,
      glob: '{name}/.examples/preview.html',
      kind: 'html',
      name: 'styled',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* **The Material setting at Glass**, on Stage's map: its panels with
       their rim, the map's controls and its credit in glass. `glass.js`
       applies the setting as the sandbox's frame does, and `glass-ground.css`
       stripes the canvas, which draws no tiles here, so the blur and the rim
       have a ground. */
    {
      files,
      glob: '{name}/.examples/map.html',
      kind: 'html',
      name: 'glass',
      root: SOURCE.styled,
      scripts: ['/frame.js', '/glass.js'],
      styles: ['/frame.css', '/glass-ground.css'],
    },
    /* **Each family's materials, over the ground its example draws them on.**
       Examples are solid, so a family's glass and frosted are pictured here or
       nowhere: a change to the material tokens, their coverage or their blur,
       moved no picture until this source. */
    {
      files,
      glob: '{name}/.examples/material.html',
      kind: 'html',
      name: 'material',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* A preview is at rest, so what focus draws is pictured apart, for the
       families that hold an example of it. */
    {
      files,
      glob: '{name}/.examples/focused.html',
      kind: 'html',
      name: 'focused',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* A row whose grip, link and tag are taller than its text, which is where
       a cell's content riding high or low is seen. */
    {
      files,
      glob: '{name}/.examples/aligned-cells.html',
      kind: 'html',
      name: 'aligned-cells',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* A danger row at rest, last after a divider, and the same row highlighted:
       the ink and the wash are what the tone is, so both are pictured. */
    {
      files,
      glob: '{name}/.examples/danger.html',
      kind: 'html',
      name: 'danger',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    {
      files,
      glob: '{name}/.examples/danger-highlighted.html',
      kind: 'html',
      name: 'danger-highlighted',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* Rows in groups under one row of headings, where a band's fill and the
       columns lining up across every group are what is seen. */
    {
      files,
      glob: '{name}/.examples/grouped-rows.html',
      kind: 'html',
      name: 'grouped-rows',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* A row's fill reaching past its words is drawn against what it lines up
       with, a heading and a divider, so it is pictured apart too. */
    {
      files,
      glob: '{name}/.examples/bleed.html',
      kind: 'html',
      name: 'bleed',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    {
      files,
      glob: '{name}/.examples/bleed-inset.html',
      kind: 'html',
      name: 'bleed-inset',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* The content keyline, the owner's rule of December 18, 2026: content on
       one line 24px in, and every state fill hanging 12px before it. Pictured
       apart, since the rule is the alignment of several families at once. */
    {
      files,
      glob: '{name}/.examples/keyline.html',
      kind: 'html',
      name: 'keyline',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
    /* A check a family draws for itself, a tree's marks, a task list's boxes,
       a panel's sort orders, is pictured with every state set, since a preview
       shows few of them or none, and these draw the box `Checkbox` and `Radio`
       draw. */
    {
      files,
      glob: '{name}/.examples/checked.html',
      kind: 'html',
      name: 'checked',
      root: SOURCE.styled,
      scripts: ['/frame.js'],
      styles: ['/frame.css'],
    },
  ],
  /* `verify`'s browser jobs and `measure-browser.mjs` name a file here, and
     `measure:browser --from` merges a run's worth of them. */
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: `helix visual` runs outside turbo, so no task's cache reads it.
  timings: process.env.BROWSER_COST,
  /* A model asked about each group of changes a failed run found, once for
     the whole run: a shard leaves it to `helix visual report --merge`, which
     the `visual-triage` job in `verify.yml` runs. Without a key it says it
     could not run, and the groups stand. */
  triage: { groups: 10 },
})
