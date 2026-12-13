/**
 * Every incident the status page reports, newest first.
 *
 * **Written by a person, in the repository.** The probes say that a service
 * stopped answering; only a person can say why, what it affected, and what
 * changed after. Each incident is one entry here, and its updates are added as
 * they are written. The page lists the last 90 days, and `/status/feed.xml`
 * publishes the same entries to anyone subscribed.
 *
 * An incident with no `resolved` time is ongoing: the page leads with it.
 */

/** One update, as it was posted. */
export interface IncidentUpdate {
  /** When it was posted, as an ISO 8601 time in UTC. */
  at: string
  /** What is known, in one or two sentences. */
  body: string
}

/** One incident. */
export interface Incident {
  /** The services it affected, by their names on the status page. */
  components: readonly string[]
  /** A stable slug, used as the anchor and the feed entry's id. */
  id: string
  /** When it ended, as an ISO 8601 time in UTC. Absent while it is ongoing. */
  resolved?: string
  /** When it started, as an ISO 8601 time in UTC. */
  started: string
  /** What happened, as a short sentence a customer understands. */
  title: string
  /** The updates, oldest first. */
  updates: readonly IncidentUpdate[]
}

export const INCIDENTS: readonly Incident[] = []
