import { unstable_cache } from 'next/cache'
import { INCIDENTS, type Incident } from '@/content/status/incidents'
import { INCIDENT_SOURCE } from '@/utils/site/site'

/*
 * The incidents the status page and its feed show: those staff posted in the
 * console, and those written in `content/status/incidents.ts`.
 */

const iso = (at: string) => new Date(at).toISOString()

/**
 * The incidents the console answered with, or an error when it did not.
 *
 * @param fetcher - `fetch`, or a stub in a spec
 */
export async function fetchIncidents(fetcher: typeof fetch = fetch): Promise<Incident[]> {
  const response = await fetcher(process.env.FUSION_INCIDENTS_URL ?? INCIDENT_SOURCE, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    throw new Error(`The incidents answered ${response.status}.`)
  }
  const { incidents } = (await response.json()) as { incidents: Incident[] }
  return incidents.map(({ resolved, started, updates, ...incident }) => ({
    ...incident,
    ...(resolved ? { resolved: iso(resolved) } : {}),
    started: iso(started),
    updates: updates.map(({ at, body }) => ({ at: iso(at), body })),
  }))
}

/* **Its last answer stays while the console is down.** A run that throws is
   not kept, and Next serves the one before it, so an open incident does not
   leave the page because the console failed with everything else. */
const kept = unstable_cache(() => fetchIncidents(), ['status-incidents'], { revalidate: 60 })

/** The posted incidents, or null when they have never been read. */
export async function readIncidents(): Promise<Incident[] | null> {
  try {
    return await kept()
  } catch {
    return null
  }
}

/**
 * The posted incidents and the written ones, newest first. A written one takes
 * the place of a posted one with its id.
 *
 * @param posted - What the console gave
 * @param written - The repository's own
 */
export function everyIncident(
  posted: readonly Incident[] | null,
  written: readonly Incident[] = INCIDENTS,
): Incident[] {
  const ids = new Set(written.map(({ id }) => id))
  return [...written, ...(posted ?? []).filter(({ id }) => !ids.has(id))].sort(
    (a, b) => Date.parse(b.started) - Date.parse(a.started),
  )
}
