import { toEvents } from '@/utils/csp-report/csp-report'

/**
 * Where a browser sends what the content security policy would block, named
 * by the policy's `report-uri` and `report-to` in `next.config.ts`.
 *
 * **Forwarded to the console's error sink**, as the site's own source, with a
 * server key the browser never sees: `FUSION_ERRORS_KEY`, set in the Vercel
 * project's Production environment (console `docs/plan/errors.md`). With no
 * key, as on a preview, it records nothing. The sink groups the reports, so the
 * owner can read on https://console.fusion.dev/errors what enforcing the policy
 * would break before choosing to.
 *
 * **Always 204**, whatever the body or the sink says: a browser does nothing
 * with the answer, and an error here would only be a second report.
 */
const SINK = process.env.FUSION_ERRORS_URL ?? 'https://console.fusion.dev/v1/errors'
const BODY_LIMIT = 64 * 1024

export async function POST(request: Request): Promise<Response> {
  const key = process.env.FUSION_ERRORS_KEY
  if (!key) {
    return new Response(null, { status: 204 })
  }
  try {
    const raw = await request.text()
    if (raw.length > BODY_LIMIT) {
      return new Response(null, { status: 204 })
    }
    const events = toEvents(
      JSON.parse(raw),
      new Date().toISOString(),
      process.env.VERCEL_GIT_COMMIT_SHA,
    )
    if (events.length > 0) {
      await fetch(SINK, {
        body: JSON.stringify({ events }),
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        method: 'POST',
        signal: AbortSignal.timeout(3000),
      })
    }
  } catch {
    /* A malformed body or a sink that did not answer: nothing to tell the browser. */
  }
  return new Response(null, { status: 204 })
}
