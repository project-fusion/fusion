import { OUTAGE_EMAILS } from '@/utils/site/site'

/** What came of a request: it was done, or why it was not. */
export type Answer = 'address' | 'closed' | 'done' | 'failed' | 'link' | 'network' | 'paused'

const REASONS: ReadonlySet<string> = new Set(['address', 'closed', 'link', 'network', 'paused'])

/**
 * Sends to one of the console's outage email routes. The address or the secret
 * goes in the body, never in a URL.
 *
 * @param route - Which one
 * @param body - What it takes
 * @param fetcher - `fetch`, or a stub in a spec
 */
export async function send(
  route: 'confirm' | 'leave' | 'subscribe',
  body: { email: string } | { token: string },
  fetcher: typeof fetch = fetch,
): Promise<Answer> {
  try {
    const response = await fetcher(
      `${process.env.NEXT_PUBLIC_OUTAGE_EMAILS_URL ?? OUTAGE_EMAILS}/${route}`,
      {
        body: JSON.stringify(body),
        credentials: 'omit',
        headers: { 'content-type': 'application/json' },
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
      },
    )
    if (response.ok) {
      return 'done'
    }
    const { error } = (await response.json()) as { error?: string }
    return error && REASONS.has(error) ? (error as Answer) : 'failed'
  } catch {
    return 'failed'
  }
}
