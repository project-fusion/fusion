import type { NextConfig } from 'next'
import {
  CONTENT_POLICY,
  FRAME_POLICY,
  RESTRICTED_FRAME_POLICY,
} from './utils/content-policy/content-policy'
import { frameScriptRules } from './utils/frame-version/frame-version'
import { SITE } from './utils/site/site'

/** The browser features no page here uses, turned off. */
const PERMISSIONS_POLICY = [
  'camera=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'hid=()',
  'bluetooth=()',
  'midi=()',
  'browsing-topics=()',
].join(', ')

/**
 * The headers on a gallery manifest, as `helix/app/scripts/host.ts` gives
 * them. **Without the protocol headers Expo Go reads the manifest as a legacy
 * one and refuses it.** `no-cache` because each deploy writes new manifests at
 * the same addresses, and `vary` because the base address answers by platform.
 */
const MANIFEST = [
  { key: 'Cache-Control', value: 'no-cache' },
  { key: 'Content-Type', value: 'application/expo+json' },
  { key: 'expo-protocol-version', value: '0' },
  { key: 'expo-sfv-version', value: '0' },
  { key: 'Vary', value: 'expo-platform' },
]

/**
 * The gallery Expo Go opens, from `public/design/app`: each manifest at the
 * base address and at its own name, the page a browser gets at the base
 * address keyed by the same header, and the bundles and assets, which are
 * named by their hash, kept for a year.
 */
const GALLERY_HEADERS = [
  {
    has: [{ key: 'expo-platform', type: 'header' as const }],
    headers: MANIFEST,
    source: '/design/app',
  },
  {
    headers: [{ key: 'Vary', value: 'expo-platform' }],
    missing: [{ key: 'expo-platform', type: 'header' as const }],
    source: '/design/app',
  },
  { headers: MANIFEST, source: '/design/app/:platform(ios|android).json' },
  ...[
    '/design/app/_expo/:path*',
    '/design/app/assets/:path*',
    '/design/app/proof/_expo/:path*',
    '/design/app/proof/assets/:path*',
  ].map((source) => ({
    headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    source,
  })),
]

/**
 * No Lit SSR integration.
 *
 * `@lit-labs/nextjs` rendered declarative shadow DOM by monkey-patching
 * `React.createElement` through a webpack `imports-loader` rule. Three problems
 * ended it. It cannot work with server components at all, because the patch
 * only runs on the server and a server component is never re-run on the client,
 * so React replays the emitted `<template>` through DOM APIs where declarative
 * shadow DOM does not activate. It hooks `config.webpack`, which Turbopack
 * ignores, so it would stop working silently. And it has not published since
 * July 2025.
 *
 * Consumers are on the App Router, so Helix has to work there without asking
 * them to adopt an experimental patch to React. Elements now upgrade on the
 * client like any other custom element, and `@fusion.dev/helix-styles/helix.css` covers
 * the window before they do.
 */

const config: NextConfig = {
  /**
   * Development builds into its own directory.
   *
   * Next 16 already keeps `next dev` apart from `next build` under one
   * `distDir`, writing development output to `<distDir>/dev`. What that does
   * not survive is the cache: `.next/**` is a declared Turborepo output for the
   * site's `build`, and a cache hit replaces the directory with the cached
   * set, `dev/` included, under a running dev server. Two directories keeps
   * the restore away from the process that is serving.
   */
  distDir: process.env.NODE_ENV === 'production' ? '.next' : '.next-dev',

  /** An address no route serves gets `app/global-not-found.tsx`, a whole page. */
  experimental: { globalNotFound: true },

  /**
   * The preview frame's HTML is never cached; everything it points at is.
   *
   * `turbo run frame` stamps the bundle and the stylesheet with a hash of their
   * contents, so `frame.js?v=61ce3e17` is a new URL whenever the code changes,
   * and an old URL can never be served for new code. The one file that cannot
   * be cached is the static document carrying those two URLs: a browser holding
   * yesterday's `frame.html` asks for yesterday's bundle by name and keeps
   * getting it, which is the stamping accomplishing nothing.
   *
   * **And only this site may frame it.** Behind a login the document asks its
   * parent for its own script and runs what comes back, which it does only
   * while its origin is opaque. `frame-ancestors 'self'` is the second lock on
   * the same door: a page elsewhere cannot frame the document at all, sandbox
   * or none, so it can never be the parent that answers.
   */
  async headers() {
    return [
      /**
       * **Three headers on every response, decided by the owner on December 8,
       * 2026** (console `docs/plan/35-fusion-dev.md`, D8). The site sent only
       * HSTS.
       *
       * - `nosniff`: a browser takes each file as the type it is served as, so
       *   a `.md` sibling or a font is never run as a script.
       * - The referrer: another site learns only that a reader came from
       *   fusion.dev, never the page or its query, such as a sandbox's `?e=`.
       * - `frame-ancestors 'self'`: no other site can frame a page here.
       *   Nothing frames fusion.dev from another origin, checked across the
       *   fusion, console, products and demos repositories the same day; the
       *   sandbox frames its own preview from this origin, which this allows.
       *
       * **The full policy, enforced since December 17, 2026**
       * (`utils/content-policy`, which says why). Report-only first, as D8 set
       * out. Measured on
       * December 13, 2026 across the landing page, Helix, Cortex, the
       * reference, Maps, Graph, the sandbox, the theme builder, and the
       * documents: every request is to this origin, `tiles.fusion.dev`, or
       * the terrain tiles on `s3.amazonaws.com`, and Maps runs its workers
       * from `blob:`. Next writes its payload as inline scripts and Helix sets
       * inline styles, so both allow `'unsafe-inline'` until the pages carry a
       * nonce. A browser reports what this policy would have blocked to
       * `/csp-report`, which records it in the console's error sink; a crawl of
       * every kind of page then showed it blocked nothing, and it is enforced.
       *
       * **And the features no page uses are off.** The camera, location,
       * payment, and device APIs. The microphone, the clipboard, and
       * fullscreen stay as they are: the sandbox delegates them to its preview
       * frame, whose origin is opaque, for dictation and its own controls.
       */
      {
        headers: [
          { key: 'Content-Security-Policy', value: CONTENT_POLICY },
          /* Where `report-to csp` sends: the Reporting API, which current
             browsers use in place of `report-uri`. */
          { key: 'Reporting-Endpoints', value: 'csp="/csp-report"' },
          { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          /* **Every subdomain is HTTPS-only too, with no preload**, the owner's
             call of December 13, 2026. Vercel's own header named the apex only.
             Checked that day: every fusion.dev host a browser can reach serves
             HTTPS and redirects HTTP to it; `bounces` and `send` are mail
             records no browser visits. Preload is left out because a listing
             in the browsers' own list takes months to undo. */
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
        source: '/:path*',
      },
      /* **The sandbox's preview frame stays report-only.** It runs the code a
         reader types, on an opaque origin (no `allow-same-origin`), so it can
         reach nothing of fusion.dev's, and enforcing the page policy there
         would block code the reader means to run. A later rule's header
         replaces an earlier one of the same name, so this one decides the
         frame's policy: framed by this origin only, and the rest reported. */
      {
        headers: [
          { key: 'Cache-Control', value: 'no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: FRAME_POLICY },
          { key: 'Content-Security-Policy-Report-Only', value: CONTENT_POLICY },
        ],
        source: '/sandbox/frame.html',
      },
      /* The same document for an example that is not ours, under a
         stricter policy (`RESTRICTED_FRAME_POLICY`). */
      {
        headers: [
          { key: 'Cache-Control', value: 'no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: RESTRICTED_FRAME_POLICY },
        ],
        source: '/sandbox/restricted.html',
      },
      /* The preview's script, kept for a year at the address of this version. */
      ...frameScriptRules('public/sandbox/frame.html'),
      /**
       * The brand faces, fetchable by the sandbox frame.
       *
       * The preview is an iframe with `allow-scripts` and no
       * `allow-same-origin`, so it runs on an opaque origin and every
       * CORS-checked request it makes arrives as `Origin: null`. `@font-face`
       * fetches in CORS mode, which is why the frame could not load a face this
       * server sent and inlined all three as data URIs instead: 111,208 bytes
       * of a 292,825 byte `frame.css`.
       *
       * `*` rather than a list, because the value that has to be allowed is
       * `null` and there is no way to name it: an opaque origin matches no
       * origin. What is being allowed is reading three woff2 files that are
       * already public, by a document this site serves, and a font carries no
       * credentials and no user data.
       *
       * Immutable because the faces are replaced by hand and approximately
       * never. A content hash would give the same guarantee and the frame
       * cannot use one, having no way to learn a new hash.
       */
      {
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
        source: '/fonts/:file*',
      },
      /**
       * **`/email/fusion-mark.png` answers for good.** Every email Fusion sends
       * points at it, and an email already in somebody's inbox cannot be
       * changed: moving or removing the file breaks the mark in all of them.
       * To change the drawing, add a file under a new name and leave this one.
       */
      {
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
        source: '/email/:file*',
      },
      /**
       * The 3D models the Graph examples draw their notes on, fetchable by the
       * sandbox frame, for the reason the faces are: three.js reads a model
       * with `fetch`, which from an opaque origin is a CORS request. Models
       * this site made and already serves, and carry nothing of a reader's.
       */
      {
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
        source: '/media/models/:file*',
      },
      ...GALLERY_HEADERS,
    ]
  },

  /**
   * **The image service resizes the site's own pictures and nothing else.**
   * Only `components/app-shot` uses it, from this folder.
   */
  images: { localPatterns: [{ pathname: '/media/**', search: '' }] },

  /* No `X-Powered-By: Next.js`. It told every visitor which framework, and so
     which advisories, to try, and told a reader nothing. */
  poweredByHeader: false,

  reactStrictMode: true,

  /**
   * **`www.fusion.dev` redirects to the apex**, path and query kept, with a
   * 308 (architecture review F22, the owner's yes on AR9). It answered 200
   * with the same page, so the site had two addresses for every page.
   */
  async redirects() {
    return [
      {
        destination: `${SITE}/:path*`,
        has: [{ type: 'host', value: 'www.fusion.dev' }],
        permanent: true,
        source: '/:path*',
      },
      /* **The product pages moved to the products' names** (launch plan D9,
         December 11, 2026): Helix from `/design` to `/helix`, and Cortex with
         its docs from `/agents` to `/cortex`. The pages under `/design` stay
         where they are, and `/design` itself redirects from its own page, so
         the links that name it count as links to a page. */
      { destination: '/cortex', permanent: true, source: '/agents' },
      { destination: '/maps', permanent: true, source: '/design/maps' },
      { destination: '/cortex/:path*', permanent: true, source: '/agents/:path*' },
    ]
  },

  /**
   * **Any other name under fusion.dev answers the site's 404, status 404**
   * (AR9, the owner's answer of December 9, 2026). `*.fusion.dev` is a domain
   * of this project, and every name another project claims, such as tiles,
   * console or demos, still reaches that project, because Vercel sends a
   * named domain before the wildcard. `www` is redirected above, before this
   * runs. The host is matched whole, so `fusion.dev` itself and a name that
   * only contains it are untouched.
   *
   * Before the files, so no page, route or public file answers on such a
   * name, but the 404's own scripts, styles and faces still load. The target
   * is an address no route serves, so the answer is `global-not-found.tsx`,
   * rendered on the server and static; its links go to the site's address
   * (`components/home-links/home-links.tsx`). A page that threw `notFound()` was tried
   * first and dropped: under the root `loading.tsx` its HTML held only the
   * loading mark. Measured with `next start` on Next 16.4.6.
   *
   * **Expo Go asks the gallery's base address for a manifest**, and names its
   * platform in the `expo-platform` header, so that request is answered with
   * `ios.json` or `android.json` from `public/design/app`. A browser sends no
   * such header and gets the page at `app/(site)/design/app`. Before the
   * files, because the page is one.
   *
   * **The proof app's website is one page for every route**, the
   * `index.html` its web export writes, which reads the route from the
   * address. After the files, so its scripts and assets are served as they
   * are.
   */
  async rewrites() {
    return {
      afterFiles: [
        { destination: '/design/app/proof/index.html', source: '/design/app/proof' },
        { destination: '/design/app/proof/index.html', source: '/design/app/proof/:path*' },
      ],
      beforeFiles: [
        {
          destination: '/unknown-host',
          has: [{ type: 'host', value: '.+\\.fusion\\.dev' }],
          source: '/:path((?!_next/|fonts/).*)',
        },
        {
          destination: '/design/app/:platform.json',
          has: [{ key: 'expo-platform', type: 'header', value: '(?<platform>ios|android)' }],
          source: '/design/app',
        },
      ],
      fallback: [],
    }
  },

  // Helix ships ESM from workspace packages; Next has to compile it rather
  // than treat it as prebuilt CommonJS. Production resolves `dist` through
  // package `exports`, which is what a consumer installs.
  transpilePackages: [
    '@fusion.dev/helix-core',
    '@fusion.dev/helix-headless',
    '@fusion.dev/helix-map',
    '@fusion.dev/helix-sandbox',
    '@fusion.dev/helix-workbench',
    '@fusion.dev/helix',
  ],

  /**
   * Turbopack, not webpack.
   *
   * Nothing chose webpack: it is what `next dev` defaults to on 15. Turbopack
   * is the default from Next 16 on, and a `config.webpack` hook is ignored
   * there without an error, so anything written for webpack would quietly stop
   * applying.
   *
   * The dev server reads Helix from `dist`, not source, so a component edit
   * needs a build before it shows. Aliasing to source would fix that, but the
   * sources import with the `.js` extension TypeScript emits, and mapping that
   * back to `.ts` is `resolve.extensionAlias`, which is webpack only. Turbopack
   * has no equivalent, so source resolution and Turbopack cannot both be had
   * here. `bun run watch` rebuilds `dist` on change instead.
   *
   * **One warning is ignored, and it is Turbopack's mistake rather than ours.**
   * Its CSS parser does not know `::highlight()`, the Custom Highlight API's
   * pseudo-element, which every browser Helix supports does, and it says so on
   * every compile of the one rule in Helix's base layer that uses it. Matched
   * on that file and that sentence, so a real parse failure anywhere else, or a
   * different one in the same file, is still reported.
   */
  turbopack: {
    ignoreIssue: [
      {
        description: /'highlight' is not recognized as a valid pseudo-element/,
        path: /helix\/styles\/dist\/base\.css$/,
      },
    ],
  },

  /**
   * **The types are checked by `typecheck`, so the build does not check them
   * again.** `next build` ran its own TypeScript pass over the same
   * `tsconfig.json`, 11 seconds of the `site` job on CI, the last job of a run
   * to finish. `typecheck` writes the route types with `next typegen` first,
   * which is what the build's pass read and `tsc` alone did not, and `verify`
   * holds every pull request to it before anything reaches `main`.
   */
  typescript: { ignoreBuildErrors: true },
}

export default config
