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
 */
export const CONTENT_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tiles.fusion.dev https://s3.amazonaws.com",
  "font-src 'self' data:",
  "connect-src 'self' https://tiles.fusion.dev https://s3.amazonaws.com",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'report-uri /csp-report',
  'report-to csp',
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
