import { INCIDENTS } from '@/content/status/incidents'
import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'
import {
  checksBegan,
  dayState,
  duration,
  headline,
  lastThirtyDays,
  longDay,
  readStatus,
  recentIncidents,
  share,
  when,
} from './status'

const meta = pageMetadata({
  description: 'Whether each Fusion service is answering now, its uptime, and its incidents.',
  path: '/status',
  title: 'Status',
})

/* The feed is announced in the head as well, so a feed reader given the page's
   address finds it. */
export const metadata = {
  ...meta,
  alternates: {
    ...meta.alternates,
    types: { 'application/atom+xml': [{ title: 'Fusion Status', url: '/status/feed.xml' }] },
  },
}

/* Read again at most once a minute: the probes come every five. */
export const revalidate = 60

const STATE_LABEL = {
  down: 'Not answering',
  unknown: 'Not checked recently',
  up: 'Answering',
} as const

const DAY_LABEL = {
  down: 'no check answered',
  none: 'no checks',
  partial: 'some checks failed',
  up: 'every check answered',
} as const

export default async function Page() {
  const status = await readStatus()
  const now = status ? Date.parse(status.at) : Date.now()
  const began = status ? checksBegan(status) : null
  const incidents = recentIncidents(INCIDENTS, now)
  const open = incidents.filter((incident) => !incident.resolved)
  /* The window the bars cover starts 29 days before today, so a first probe
     inside it means the history is shorter than the bars. */
  const windowStart = new Date(now - 29 * 86_400_000).toISOString().slice(0, 10)
  const since = began && began > windowStart ? began : null

  return (
    <>
      <section data-band>
        <helix-flex data-shell direction="column" gap="lg">
          <helix-text emphasis="muted" scale="label">
            Status
          </helix-text>
          <helix-text as="h1" data-measure data-section-title>
            {open.length > 0 ? `${open[0]?.title}` : headline(status)}
          </helix-text>
          <helix-text as="p" class={styles.lede} data-measure emphasis="muted">
            We check each service every five minutes.
            {status ? ` Updated ${when(status.at)}.` : ' Try again in a few minutes.'}
          </helix-text>
          <helix-flex data-density="lg" gap="sm" wrap>
            <a data-button="solid" data-button-tone="primary" href="/status/feed.xml">
              Subscribe to Incident Updates
            </a>
          </helix-flex>
        </helix-flex>
      </section>

      {status ? (
        <section className={styles.board} data-band>
          <div data-shell>
            <div className={styles.list} data-material="glass" data-substrate>
              {status.components.map((component) => {
                const days = lastThirtyDays(component.days, now)
                const total = share(component.days)
                return (
                  <div className={styles.row} key={component.name}>
                    <div className={styles.head}>
                      <helix-text as="h2" class={styles.name}>
                        {component.name}
                      </helix-text>
                      <span className={styles.state} data-state={component.state}>
                        <span aria-hidden="true" className={styles.dot} />
                        {STATE_LABEL[component.state]}
                      </span>
                    </div>
                    <ol aria-label={`${component.name}, last 30 days`} className={styles.days}>
                      {days.map((day) => {
                        const state = dayState(day)
                        const label = `${day.day}: ${DAY_LABEL[state]}`
                        return (
                          <li
                            aria-label={label}
                            className={styles.day}
                            data-day={state}
                            key={day.day}
                            title={label}
                          />
                        )
                      })}
                    </ol>
                    <div className={styles.foot}>
                      <helix-text emphasis="muted" scale="caption">
                        30 days ago
                      </helix-text>
                      <helix-text class={styles.uptime} scale="caption">
                        {total ? `${total} uptime` : 'No checks yet'}
                      </helix-text>
                      <helix-text emphasis="muted" scale="caption">
                        Today
                      </helix-text>
                    </div>
                  </div>
                )
              })}
            </div>
            {since ? (
              <helix-text as="p" class={styles.note} emphasis="muted" scale="caption">
                Checks began on {longDay(since)}. Days before that have no checks.
              </helix-text>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className={styles.board} data-band>
        <helix-flex data-shell direction="column" gap="xl">
          <helix-text as="h2" data-measure data-section-title id="history">
            Incident History
          </helix-text>
          {incidents.length === 0 ? (
            <helix-text as="p" class={styles.empty} emphasis="muted">
              {began
                ? `No incidents since checks began on ${longDay(began)}.`
                : 'No incidents in the last 90 days.'}
            </helix-text>
          ) : (
            <ol className={styles.incidents}>
              {incidents.map((incident) => (
                <li className={styles.incident} data-row id={incident.id} key={incident.id}>
                  <helix-flex direction="column" gap="sm">
                    <helix-flex align-items="center" gap="sm" wrap>
                      <helix-tag emphasis="subtle" tone={incident.resolved ? 'success' : 'warning'}>
                        {incident.resolved ? 'Resolved' : 'Ongoing'}
                      </helix-tag>
                      <helix-text emphasis="muted" scale="caption">
                        {incident.components.join(', ')}
                      </helix-text>
                    </helix-flex>
                    <helix-text as="h3" class={styles.incidentTitle}>
                      {incident.title}
                    </helix-text>
                    <helix-text emphasis="muted" scale="caption">
                      {incident.resolved
                        ? `${when(incident.started)}, for ${duration(incident.started, incident.resolved)}`
                        : `Since ${when(incident.started)}`}
                    </helix-text>
                    <ol className={styles.updates}>
                      {incident.updates.map((update) => (
                        <li className={styles.update} key={update.at}>
                          <helix-text emphasis="muted" scale="caption">
                            {when(update.at)}
                          </helix-text>
                          <helix-text as="p">{update.body}</helix-text>
                        </li>
                      ))}
                    </ol>
                  </helix-flex>
                </li>
              ))}
            </ol>
          )}
        </helix-flex>
      </section>
    </>
  )
}
