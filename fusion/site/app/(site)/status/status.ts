import { STATUS_SOURCE } from '@/utils/site/site'

/*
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

/** How many days the page draws. A phone shows the last 30 of them. */
export const WINDOW = 90

/**
 * The days a phone draws, and the fewest the console answers with once its
 * checks are that old.
 */
export const MONTH = 30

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
 * The last UTC days, oldest first, each with its probes or none, so a day
 * with no probes shows as a gap.
 *
 * @param days - The component's days
 * @param now - Milliseconds now
 * @param span - How many days
 */
export function lastDays(
  days: readonly Day[],
  now: number,
  span = WINDOW,
): (Day | { day: string })[] {
  const byDay = new Map(days.map((day) => [day.day, day]))
  return Array.from({ length: span }, (_, index) => {
    const day = new Date(now - (span - 1 - index) * 86_400_000).toISOString().slice(0, 10)
    return byDay.get(day) ?? { day }
  })
}

/**
 * The uptime figure with the time it covers, so two weeks of checks never read
 * as three months: "100% uptime since December 9" while the checks are younger
 * than the days the bars draw, "99.98% uptime over 90 days" after.
 *
 * The console may answer with 30 days or with 90. An answer that starts 30 days
 * back may have been cut there, so it reads "over 30 days", which is true
 * either way, and never names that day as the one the checks began.
 *
 * Each component answers for itself, since the console began checking them on
 * different days.
 *
 * @param days - The component's days
 * @param now - Milliseconds now
 * @param span - The days the bars draw, which the figure covers
 */
export function uptime(days: readonly Day[], now: number, span = WINDOW): string {
  const drawn = lastDays(days, now, span)
  const checked = drawn.filter((day): day is Day => 'total' in day && day.total > 0)
  const figure = share(checked)
  const first = checked[0]
  if (figure === null || first === undefined) {
    return 'No checks yet'
  }
  const measured =
    Math.round(
      (Date.parse(new Date(now).toISOString().slice(0, 10)) - Date.parse(first.day)) / 86_400_000,
    ) + 1
  /* A day before the window means the checks are older than it, even where the
     window opens on a day without one. */
  const opens = drawn[0]?.day ?? first.day
  if (days.some(({ day, total }) => total > 0 && day <= opens)) {
    return `${figure} uptime over ${span} days`
  }
  /* A window of 30 days, counted back from this moment, touches 31. */
  if (measured === MONTH || measured === MONTH + 1) {
    return `${figure} uptime over ${MONTH} days`
  }
  /* Without the year, since the day is always one of the last 90. */
  const since = new Date(`${first.day}T00:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  return `${figure} uptime since ${since}`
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

/**
 * The first UTC day any component has probes for, or null with none. The page
 * says when the checks began, so a short history does not read as a quiet one.
 *
 * @param status - The whole answer
 */
export function checksBegan(status: Status): string | null {
  const days = status.components.flatMap((component) =>
    component.days.filter((day) => day.total > 0).map((day) => day.day),
  )
  return days.length > 0 ? (days.sort()[0] ?? null) : null
}

/**
 * What Incident History says with no report to show.
 *
 * **"No incidents" only where no check has failed.** A failed day stands in red
 * or amber over this line, whether or not anyone wrote a report of it, so then
 * the line speaks of reports alone. It does the same with no status to read.
 *
 * @param status - The whole answer, or null when the console gave none
 * @param now - Milliseconds now
 * @param read - Whether the console gave its incidents
 */
export function emptyHistory(status: Status | null, now: number, read: boolean): string {
  if (!read) {
    return 'The incident reports could not be read. Try again in a few minutes.'
  }
  const failed = status?.components.some(({ days }) =>
    lastDays(days, now).some((day) => ['down', 'partial'].includes(dayState(day))),
  )
  const began = status ? checksBegan(status) : null
  if (failed || !began) {
    return `No incident reports in the last ${WINDOW} days.`
  }
  const opens = new Date(now - (WINDOW - 1) * 86_400_000).toISOString().slice(0, 10)
  return began <= opens
    ? `No incidents in the last ${WINDOW} days.`
    : `No incidents since checks began on ${longDay(began)}.`
}

/**
 * The incidents that started in the last `span` days or are still ongoing,
 * newest first.
 *
 * @param incidents - Every incident
 * @param now - Milliseconds now
 * @param span - How many days back
 */
export function recentIncidents<T extends { resolved?: string; started: string }>(
  incidents: readonly T[],
  now: number,
  span = 90,
): T[] {
  const since = now - span * 86_400_000
  return incidents
    .filter((incident) => !incident.resolved || Date.parse(incident.started) >= since)
    .sort((a, b) => Date.parse(b.started) - Date.parse(a.started))
}

/**
 * How long an incident lasted, in the largest whole units that say it: "45
 * minutes", "2 hours 10 minutes", "3 days".
 *
 * @param started - ISO 8601 start
 * @param resolved - ISO 8601 end
 */
export function duration(started: string, resolved: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(resolved) - Date.parse(started)) / 60_000))
  const unit = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`
  if (minutes < 60) {
    return unit(minutes, 'minute')
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 48) {
    const rest = minutes % 60
    return rest === 0 ? unit(hours, 'hour') : `${unit(hours, 'hour')} ${unit(rest, 'minute')}`
  }
  return unit(Math.round(hours / 24), 'day')
}

/**
 * A UTC time as the page prints it: "December 13, 2026 at 6:51 AM UTC".
 *
 * @param at - ISO 8601 time
 */
export function when(at: string): string {
  return `${new Date(at).toLocaleString('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  })} UTC`
}

/**
 * A UTC day as the page prints it: "December 9, 2026".
 *
 * @param day - `YYYY-MM-DD`
 */
export function longDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  })
}
