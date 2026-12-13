/**
 * Helix's page moved to `/helix` (launch plan D9, December 11, 2026), and the
 * pages under `/design` keep their addresses. This answers the old address
 * with a permanent redirect, so the links that already name it, in Helix's
 * own READMEs and examples, still reach the page.
 *
 * **A route handler and not a page**, because the site's link check counts a
 * handler as an address the site serves and does not count a page that only
 * redirects.
 */
export function GET(request: Request) {
  return Response.redirect(new URL('/helix', request.url), 308)
}
