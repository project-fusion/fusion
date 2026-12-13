import { STATUS_SOURCE } from '@/utils/site/site'

/**
 * What the status page reads: the console's public `GET /v1/status`, which
 * judges each component from the uptime probes the console runs every five
 * minutes (console `utils/uptime/status.ts`).
 */

/**
 * Where the status comes from. `FUSION_STATUS_URL` points a local build at a
 * stand-in.
 */
export const STATUS_URL = process.env.FUSION_STATUS_URL ?? STATUS_SOURCE

/** One UTC day's answered and total probes. */
export type Day = { day: string; ok: number; total: number }

/** One component, as the console judges it. */
export type Component = {
  days: Day[]
  name: string
  state: 'down' | 'unknown' | 'up'
}

/** The whole answer. */
export type Status = { at: string; components: Component[] }

/**
 * The status, or null when the console did not answer with one.
 *
 * @param fetcher - `fetch`, or a stub in a spec
 */
export async function readStatus(fetcher: typeof fetch = fetch): Promise<Status | null> {
  try {
    const response = await fetcher(STATUS_URL, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    } as RequestInit)
    if (!response.ok) {
      return null
    }
    const body = (await response.json()) as Partial<Status>
    return Array.isArray(body.components) && typeof body.at === 'string' ? (body as Status) : null
  } catch {
    return null
  }
}

/**
 * The share of answered probes, as the page prints it: rounded down to two
 * places, so a miss never reads as 100%, or null with no probes.
 *
 * @param days - The days to count
 */
export function share(days: readonly Day[]): string | null {
  const ok = days.reduce((sum, day) => sum + day.ok, 0)
  const total = days.reduce((sum, day) => sum + day.total, 0)
  if (total === 0) {
    return null
  }
  if (ok === total) {
    return '100%'
  }
  return `${(Math.floor((ok / total) * 10_000) / 100).toFixed(2)}%`
}

/**
 * The last 30 UTC days, oldest first, each with its probes or none, so a day
 * with no probes shows as a gap.
 *
 * @param days - The component's days
 * @param now - Milliseconds now
 */
export function lastThirtyDays(days: readonly Day[], now: number): (Day | { day: string })[] {
  const byDay = new Map(days.map((day) => [day.day, day]))
  return Array.from({ length: 30 }, (_, index) => {
    const day = new Date(now - (29 - index) * 86_400_000).toISOString().slice(0, 10)
    return byDay.get(day) ?? { day }
  })
}

/**
 * How a day reads: every probe answered, some did not, or none came.
 *
 * @param day - One day
 */
export function dayState(day: Day | { day: string }): 'down' | 'none' | 'partial' | 'up' {
  if (!('total' in day) || day.total === 0) {
    return 'none'
  }
  if (day.ok === day.total) {
    return 'up'
  }
  return day.ok === 0 ? 'down' : 'partial'
}

/** The headline for the whole page. */
export function headline(status: Status | null): string {
  if (!status) {
    return 'The status could not be read.'
  }
  if (status.components.some(({ state }) => state === 'down')) {
    return 'Some services are not answering.'
  }
  if (status.components.some(({ state }) => state === 'unknown')) {
    return 'Some services have not been checked recently.'
  }
  return 'Every service is answering.'
}
