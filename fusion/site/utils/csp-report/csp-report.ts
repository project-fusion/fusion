/**
 * Content security policy reports, turned into events for the console's error
 * sink (console `docs/plan/errors.md`).
 *
 * A browser sends a report in one of two shapes: the older
 * `application/csp-report`, one violation under `csp-report`, and the Reporting
 * API's `application/reports+json`, a list of reports of any type. Both become
 * the same event.
 *
 * **Only what the policy needs, and nothing of the reader's.** The page is kept
 * as its path, with no query or fragment, and the blocked resource as its
 * origin or its keyword (`inline`, `eval`, `data`, `blob`), never its full
 * address, which can carry a token. The sink scrubs again.
 */

/** One event, in the sink's shape. */
export interface SinkEvent {
  at: string
  count: number
  level: 'error'
  location: string
  message: string
  release?: string
  type: string
}

/** One violation, read from either shape. */
interface Violation {
  blocked: string
  directive: string
  disposition: string
  document: string
}

const MAX_EVENTS = 50

/** The most one event counts, the sink's own cap for a browser key. */
const MAX_COUNT = 100

/** The only host whose pages are recorded. */
const SITE_HOST = 'fusion.dev'

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/**
 * Where a page is, as a path with no query or fragment, or null for a page
 * that is not on fusion.dev over HTTP(S). A report names any page its sender
 * likes, so one from elsewhere is not ours to record.
 *
 * @param address - The document's address
 */
export function pagePath(address: string): string | null {
  try {
    const url = new URL(address)
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.hostname !== SITE_HOST) {
      return null
    }
    return url.pathname.slice(0, 200) || '/'
  } catch {
    return null
  }
}

/**
 * What was blocked, as an origin or a keyword.
 *
 * @param address - The blocked URI as the browser reported it
 */
export function blockedSource(address: string): string {
  const value = address.trim()
  if (value === '' || value === 'inline' || value === 'eval' || value === 'wasm-eval') {
    return value || 'inline'
  }
  if (/^(data|blob|about|filesystem|mediastream):?$/.test(value) || /^(data|blob):/.test(value)) {
    return value.replace(/:.*$/, '')
  }
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'wss:'
      ? url.origin.slice(0, 100)
      : 'other'
  } catch {
    return 'other'
  }
}

/** The violations in one request body, from either shape. */
function violations(body: unknown): Violation[] {
  if (Array.isArray(body)) {
    return body
      .filter((report) => report && typeof report === 'object' && report.type === 'csp-violation')
      .map((report) => {
        const one = (report.body ?? {}) as Record<string, unknown>
        return {
          blocked: text(one.blockedURL),
          directive: text(one.effectiveDirective),
          disposition: text(one.disposition),
          document: text(one.documentURL) || text(report.url),
        }
      })
  }
  const one = (body as { 'csp-report'?: Record<string, unknown> } | null)?.['csp-report']
  if (!one || typeof one !== 'object') {
    return []
  }
  return [
    {
      blocked: text(one['blocked-uri']),
      directive:
        text(one['effective-directive']) || text(one['violated-directive']).split(' ')[0] || '',
      disposition: text(one.disposition),
      document: text(one['document-uri']),
    },
  ]
}

/**
 * The sink's events for one request body: one per distinct page, directive and
 * blocked source, with a count, at most fifty.
 *
 * @param body - The parsed request body
 * @param at - When the reports arrived, as an ISO time
 * @param release - The commit this build was made from
 */
export function toEvents(body: unknown, at: string, release?: string): SinkEvent[] {
  const events = new Map<string, SinkEvent>()
  for (const violation of violations(body)) {
    const directive = violation.directive.replace(/[^a-z-]/g, '').slice(0, 40) || 'unknown'
    const location = pagePath(violation.document)
    if (!location) {
      continue
    }
    const blocked = blockedSource(violation.blocked)
    const mode = violation.disposition === 'enforce' ? 'Blocked' : 'Would block'
    const key = `${directive}|${blocked}|${location}|${mode}`
    const seen = events.get(key)
    if (seen) {
      seen.count = Math.min(seen.count + 1, MAX_COUNT)
      continue
    }
    if (events.size >= MAX_EVENTS) {
      continue
    }
    events.set(key, {
      at,
      count: 1,
      level: 'error',
      location,
      message: `${mode} ${blocked} under ${directive}`,
      ...(release ? { release: release.slice(0, 40) } : {}),
      type: `csp ${directive}`,
    })
  }
  return [...events.values()]
}

/**
 * A count that starts again each minute: each call takes one place, and says
 * whether there was one left.
 *
 * @param most - The places in a minute
 */
export function perMinute(most: number): (now?: number) => boolean {
  let minute = -1
  let taken = 0
  return (now = Date.now()) => {
    const at = Math.floor(now / 60_000)
    if (at !== minute) {
      minute = at
      taken = 0
    }
    taken += 1
    return taken <= most
  }
}
