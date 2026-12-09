/**
 * The site's health, at the address every Fusion host answers it on
 * (console `docs/plan/39-architecture-review.md`, F22): which service this
 * is, that it is up, and the commit it was built from.
 *
 * **Built once per deployment**, like `robots.txt`: the answer names the
 * deployment serving it, so a probe that reads it learns which build is live,
 * and the edge serves it without running a function.
 */
export const dynamic = 'force-static'

export function GET() {
  return Response.json({
    service: 'fusion.dev',
    status: 'ok',
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || 'dev',
  })
}
