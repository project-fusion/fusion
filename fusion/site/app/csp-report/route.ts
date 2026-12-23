import { after } from 'next/server'
import { perMinute, toEvents } from '@/utils/csp-report/csp-report'
import { SITE } from '@/utils/site/site'

/**
 * Where a browser sends what the content security policy would block, named
 * by the policy's `report-uri` and `report-to` in `next.config.ts`.
 *
 * **Forwarded to the console's error sink with a browser key.** Anyone can post
 * here, so what arrives is a browser's word, and the sink holds it to a
 * browser's bounds: 120 events a minute, 50 new groups an hour, a count of at
 * most 100, and groups marked as a browser's, apart from the servers' (console
 * `docs/plan/errors.md`). The key is registered for the origin
 * `https://fusion.dev`, which this route names as it forwards. It is
 * `FUSION_ERRORS_KEY` in the Vercel project's Production environment. With no
 * key, as on a preview, it records nothing.
 *
 * **Only the site's own pages**, and only the page's path and the blocked
 * origin, in `toEvents`.
 *
 * **Answered at once, and forwarded after.** A browser does nothing with the
 * answer, so the 204 goes before the sink is asked, and a slow sink holds no
 * reader's request.
 */
const SINK = process.env.FUSION_ERRORS_URL ?? 'https://console.fusion.dev/v1/errors'
const BODY_LIMIT = 64 * 1024

/** The most this instance forwards in a minute. */
const room = perMinute(60)

const done = () => new Response(null, { status: 204 })

export async function POST(request: Request): Promise<Response> {
  const key = process.env.FUSION_ERRORS_KEY
  if (!key || Number(request.headers.get('content-length') ?? '0') > BODY_LIMIT) {
    return done()
  }
  let body: unknown
  try {
    const raw = await request.text()
    if (new TextEncoder().encode(raw).length > BODY_LIMIT) {
      return done()
    }
    body = JSON.parse(raw)
  } catch {
    return done()
  }
  const events = toEvents(body, new Date().toISOString(), process.env.VERCEL_GIT_COMMIT_SHA)
  if (events.length > 0 && room()) {
    after(async () => {
      try {
        await fetch(SINK, {
          body: JSON.stringify({ events, key }),
          headers: { 'content-type': 'application/json', origin: SITE },
          method: 'POST',
          signal: AbortSignal.timeout(3000),
        })
      } catch {
        /* A sink that did not answer: nothing to tell anyone. */
      }
    })
  }
  return done()
}
