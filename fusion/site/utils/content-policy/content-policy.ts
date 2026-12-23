/**
 * The content security policy every page is sent with, enforced. One
 * directive to a line. A browser posts what it blocks to `/csp-report`, which
 * forwards it to the console's error sink.
 *
 * **Enforced since December 17, 2026**, after a crawl of every kind of page at
 * 1440 and 390 under the report-only policy found nothing it would block. It
 * was report-only from December 13. The name in the phone menu, read from
 * app.fusion.dev, needs script from any other origin stopped, and data kept
 * from leaving for any origin `connect-src` does not name.
 *
 * **`'unsafe-inline'` stays in `script-src`.** Next writes its payload as
 * inline scripts, and taking it out needs a nonce, which needs a fresh one on
 * every response and so makes every page dynamic. The steward accepted the
 * remaining risk in writing the same day. Helix sets inline styles, so
 * `style-src` keeps it too.
 *
 * **`'unsafe-eval'` under `next dev` alone.** React's development build
 * evaluates code to rebuild a server error's stack in the browser, which
 * Next's own guide to the policy says needs it in development and never in
 * production. `next start`, the visual check and Vercel all run production,
 * so the policy they test is the one readers get.
 */
export function contentPolicy(development = process.env.NODE_ENV === 'development'): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tiles.fusion.dev https://s3.amazonaws.com/elevation-tiles-prod/",
    "font-src 'self' data:",
    /* app.fusion.dev for the account's name in the menu, from `/auth/presence`
       (`components/site-account`), and nothing else of the app's.
       console.fusion.dev takes the outage email form on `/status`
       (`OUTAGE_EMAILS`).
       tiles.openfreemap.org is where Helix reads the map from when
       tiles.fusion.dev fails (`OPENFREEMAP_TILES`). basemap.nationalmap.gov
       has the photographs Satellite and Hybrid draw (`IMAGERY`), which
       MapLibre fetches, so `img-src` does not name it.
       s3.amazonaws.com is named with the terrain's own bucket. `bun run map-layers`
       turns on every layer and fails when one is blocked. */
    `connect-src 'self' https://tiles.fusion.dev https://tiles.openfreemap.org https://s3.amazonaws.com/elevation-tiles-prod/ https://basemap.nationalmap.gov https://app.fusion.dev https://console.fusion.dev${development ? ' http://localhost:3001' : ''}`,
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    'report-uri /csp-report',
    'report-to csp',
  ].join('; ')
}

/** The policy this server sends. */
export const CONTENT_POLICY = contentPolicy()

/**
 * The policy of the sandbox's frame, for our examples and what a reader types.
 *
 * It runs code the reader means to run, so it may load from anywhere. A form
 * in it still raises `submit`, which our examples listen for, and never sends:
 * its page would replace the preview.
 */
export const FRAME_POLICY = "frame-ancestors 'self'; form-action 'none'"

/**
 * Where our own examples load their pictures and films from, beyond this site.
 * A pure test compares these with the examples.
 */
const EXAMPLE_MEDIA = [
  'https://i.pravatar.cc',
  'https://images.unsplash.com',
  'https://interactive-examples.mdn.mozilla.net',
  'https://mdn.github.io',
].join(' ')

/**
 * The policy of the sandbox's frame where the example is not one of ours, such
 * as one a link carries.
 *
 * The example runs and can load what our examples load, so an edit of one of
 * them draws as it did for the person who made it. Its requests go to this
 * site and to the hosts named here, and a form in it does not send. `webrtc`
 * is refused too, in a browser that knows the directive.
 */
export const RESTRICTED_FRAME_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://tiles.fusion.dev https://s3.amazonaws.com/elevation-tiles-prod/ ${EXAMPLE_MEDIA}`,
  `media-src 'self' data: blob: ${EXAMPLE_MEDIA}`,
  "font-src 'self' data:",
  "connect-src 'self' https://tiles.fusion.dev https://tiles.openfreemap.org https://s3.amazonaws.com/elevation-tiles-prod/ https://basemap.nationalmap.gov",
  "worker-src 'self' blob:",
  'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "webrtc 'block'",
].join('; ')

/** The policy's directives by name, each with its sources. */
export function directivesOf(policy: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    if (name) {
      out.set(name, sources)
    }
  }
  return out
}
