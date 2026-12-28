/**
 * The visual tests' config for the site: five pages and four loading
 * stand-ins at 1440 and 390 light and 1440 dark, each pictured whole, from
 * `next start` over the production build. The home page is pictured at 1920
 * too.
 *
 * **The site had no visual check, and production showed why it needed one.**
 * On October 8, 2026 every code block on the site lost its syntax colors,
 * because two copies of `@lezer/highlight` were installed. The fault was in
 * the build, so a picture of any page with a code block would have changed.
 * `scripts/check-highlight.mjs` now fails the build on that one cause; this
 * suite fails on any cause that changes what a page draws.
 *
 * **One page of each kind.** The landing page, a component reference page,
 * the sandbox with its editor, the theme builder and the maps page. A page
 * of each kind reads the parts every other page of that kind reads.
 *
 * **Whole pages, decided by the owner on October 8, 2026**, so a fault below
 * the first screen shows too.
 *
 * **The loading stand-ins, from October 10, 2026.** The components gallery,
 * the insights index and a component's reference page each have a
 * `loading.tsx` that shows while the page renders, and the root's wordmark
 * shows where none of them applies. None shows long enough to picture.
 * `/stand-ins/[name]` renders each one on its own, and answers 404
 * unless the server was started with `SITE_STAND_INS=1`, which `start` below
 * sets. A stand-in that stops matching the page it precedes shows as a change
 * here.
 *
 * **Requests stay on the site's own origin**, so the maps page draws without
 * the tiles another host would serve, and the sandbox without the compiler it
 * loads from a CDN for a TypeScript pane.
 *
 * **The server asks no tile server either.** `start` sets
 * `SITE_OFFLINE_MAPS=1`, so the maps page's first paint has no street picture
 * and carries Helix's copy of the default tiles' credit. The credit the server read
 * from OpenFreeMap failed this check on five runs on October 11, 2026, each
 * time OpenFreeMap did not answer within two seconds, and a change to
 * OpenFreeMap's wording would have failed every run after it. The credit is
 * still pictured and read in the accessibility snapshot, so a page that loses
 * it fails.
 */
import { defineConfig } from '@fusion.dev/helix-cli/visual'

const ROUTES = [
  { name: 'home', path: '/' },
  { name: 'button', path: '/design/components/button' },
  { name: 'sandbox', path: '/design/sandbox' },
  { name: 'theme', path: '/design/theme', selector: '[data-preview-drawn]' },
  { name: 'maps', path: '/maps' },
  { name: 'components-loading', path: '/stand-ins/components' },
  { name: 'insights-loading', path: '/stand-ins/insights' },
  { name: 'reference-loading', path: '/stand-ins/reference' },
  { name: 'wordmark-loading', path: '/stand-ins/wordmark' },
]

export default defineConfig({
  /* Each page's accessibility tree beside its pictures, so a lost label fails
     even when no pixel moved. **A loading stand-in is left out of it**, as
     `inert` leaves it out of what a screen reader hears: Playwright's snapshot
     does not read `inert`, and recorded the words each card holds to size its
     bars. The stand-in's spoken status sits outside it and stays.

     **And the food and drink map's canvas**, masked in the pictures below for
     the same reason: MapLibre adds its "Map" region only once the map starts,
     which a run reaches or not by when the whole-page picture grows the
     viewport, so the snapshot held the region on one run and lost it on the
     next. And its points layer, whose count buttons are written once the map
     settles: a run where the map did not start lost the "Food and drink"
     group and its 30 counts. The home page's map is left out whole, since its
     credit arrives with it too. */
  aria: {
    hide: [
      '[inert]:has([data-skeleton])',
      '[data-site-near-map]',
      '[data-site-points-canvas]',
      'helix-map-points[cluster]',
    ],
  },
  /* The page check that needs no baseline: a code block the highlighter left
     in one color, which is the October 8 fault on any page, pictured or not.
     A highlighted block is a `helix-code-block` holding the highlighter's one
     `span`, and the sandbox's editor draws its lines in `.cm-content`. The home
     page's install block is two lines of plain text by design, so it holds no
     `span` and is not judged. The Manifest URL holds spans to wrap, and one URL
     is one color by design. */
  checks: {
    clipped: true,
    code: { selector: "helix-code-block:has(> span):not([label='Manifest URL']), .cm-content" },
    /* Every ink on every page in light and dark, which nothing measured on
       the site before. `color-border` draws lines that separate, and answers
       to no target. A loading stand-in's `data-skeleton` boxes hold the words
       they stand in for in transparent ink, to wrap where the page's text
       will, and are drawn as bars. `data-site-failing-pair` is the home page's
       sample of a pair that fails, drawn in the colors it reports. */
    contrast: {
      ignore: ['[data-skeleton]', '[data-site-failing-pair]'],
      rules: ['var(--helix-color-border)'],
    },
    overlap: true,
  },
  /* **Only the home page is pictured at 1920**, where the root has grown past
     its 1440 size. Every page grows by the same rule, so one page catches a
     fault in it. A shot is taken of every route, and `unstable` is the one
     setting that leaves a route out of a shot. */
  exceptions: ROUTES.filter(({ name }) => name !== 'home').map(({ name }) => ({
    entry: name,
    reason: 'Only the home page is pictured at 1920.',
    shot: 'large',
    unstable: true,
  })),
  manifest: [
    '../../helix/headless/custom-elements.json',
    '../../helix/styled/custom-elements.json',
  ],
  /* The footer's Helix version, which every release changes on every page.
     Painted over, and held at one width while each picture is taken, because
     the tag's width follows its digits: 0.186.0 and 0.187.0 masked boxes
     differed by 72 pixels at their edge.

     **And the home page's typical component size**, a median of every
     family's compressed bytes rounded to a tenth of a kilobyte, which sits on
     a rounding edge: it read 3.3, 3.2, 3.4 and 3.3 kB across four runs on
     October 10, 2026, each time turning the site check red for a change that
     had nothing to do with the page. The metrics page and its own check own
     the number; this check owns how the page draws. Its box is a block, so
     the mask keeps its width whatever the figure says.

     **And the home page's component count**, which every new family changes,
     so each one's pull request turned the home page red in four shots. The
     catalog and the gallery's checks own the count. Held at four digits'
     width while each picture is taken, so a count that gains a digit moves
     nothing after it.

     **And the food and drink map's canvas on the maps page**, which draws
     only once the page nears it. It sits about 1,700 pixels down, past the
     reach of an 800 pixel viewport the harness never scrolls, so it started
     only when the whole-page picture grew the viewport, and drew or not by
     which finished first: on November 17, 2026 two accepted baselines held it
     empty and the next run, drawn, failed against them. Waiting for its
     clusters timed out on every run, since nothing brings it near. The mask
     covers the zoom and compass controls drawn over the canvas too; the
     frame and credit are still pictured, and the map family's own browser
     specs draw the clusters.

     **And the home page's map**, which starts as a reader nears it for the
     same reason, and whose credit comes with its picture. The list beside it
     and the size it holds are still pictured.

     **And a family page's anatomy frame**, below the first screen of the
     Button page. Chromium paints a cross-origin frame only once it is in
     view, so a whole-page picture held it empty, measured on November 19,
     2026, in CI and locally, while the same frame drew for a reader who
     scrolled to it. The legend under it is still pictured. The pictures in
     the choosing table above it are frames of the same kind, so they are
     masked for the same reason. Each is held as an empty box of the same size
     until it is near the screen, and which of the two a picture finds is a
     matter of timing, so the held box is masked too. */
  mask: [
    '[data-site-footer] helix-tag',
    '[data-site-measure]',
    '[data-site-count]',
    '[data-site-points-canvas]',
    '[data-site-near-map]',
    '[data-site-anatomy]',
    '[data-site-picture]',
    '[data-preview-held]',
  ],
  retake:
    'Comment `/retake` and the pages on the pull request, such as `/retake site/home`, or dispatch the `Visual baselines` workflow on your branch with the suite `site` to retake every one, and review the commit it makes on the branch.',
  /* Next.js writes `next-route-announcer` and never defines it, so only
     Helix's own elements are awaited, and each of them is required. */
  settle: { elements: 'helix-', readyProperty: 'whenSettled' },
  /* Dark before phone, so dark is taken on the wide page in place and only
     phone loads it again. */
  shots: [
    { name: 'wide', scheme: 'light', width: 1440 },
    { name: 'dark', scheme: 'dark', width: 1440 },
    { name: 'phone', scheme: 'light', width: 390 },
    { name: 'large', scheme: 'light', width: 1920 },
  ],
  sources: [
    {
      baselines: 'baselines',
      kind: 'server',
      name: 'site',
      routes: ROUTES,
      start:
        'exec env SITE_STAND_INS=1 SITE_OFFLINE_MAPS=1 bunx next start --hostname 127.0.0.1 --port 3417',
      url: 'http://127.0.0.1:3417',
    },
  ],
  style:
    '[data-site-footer] helix-tag { inline-size: 7rem !important; } [data-site-count] { display: inline-block !important; inline-size: 4ch !important; }',
})
