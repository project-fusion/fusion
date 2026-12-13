import { permanentRedirect } from 'next/navigation'

/**
 * Helix's page moved to `/helix` (launch plan D9, December 11, 2026), and the
 * pages under `/design` keep their addresses. This answers the old address
 * with a permanent redirect, so the links that already name it, in Helix's
 * own READMEs and examples, still reach the page.
 */
export default function Page() {
  permanentRedirect('/helix')
}
