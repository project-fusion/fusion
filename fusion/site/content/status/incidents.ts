/**
 * The second way to report an incident, for when the console cannot be reached.
 *
 * **Staff post an incident at console.fusion.dev/incidents**, which the status
 * page and `/status/feed.xml` read, and which emails the people who asked. An
 * entry here reaches the page and the feed with a deploy, and emails nobody. It
 * takes the place of a posted incident with the same `id`.
 *
 * Only a person writes one: the probes say that a service stopped answering,
 * and not why, what it affected, or what changed after.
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
