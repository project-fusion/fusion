import { pageMetadata } from '@/utils/metadata/metadata'
import { DayBars } from './day-bars'
import { everyIncident, readIncidents } from './incidents'
import { OutageForm } from './outage-form'
import styles from './page.module.css'
import {
  dayState,
  duration,
  emptyHistory,
  headline,
  lastDays,
  longDay,
  MONTH,
  readStatus,
  recentIncidents,
  uptime,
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
  const [status, posted] = await Promise.all([readStatus(), readIncidents()])
  const now = status ? Date.parse(status.at) : Date.now()
  const incidents = recentIncidents(everyIncident(posted), now)
  const open = incidents.filter((incident) => !incident.resolved)

  return (
    <>
      <section className={styles.top} data-band>
        <helix-flex data-shell direction="column" gap="lg">
          <helix-flex direction="column" gap="md">
            <helix-text emphasis="muted" scale="label">
              Status
            </helix-text>
            <helix-text as="h1" data-measure data-section-title>
              {open.length > 0 ? `${open[0]?.title}` : headline(status)}
            </helix-text>
          </helix-flex>
          <helix-text as="p" class={styles.lede} data-measure emphasis="muted">
            We check each service every five minutes.
            {status ? ` Updated ${when(status.at)}.` : ' Try again in a few minutes.'}
          </helix-text>
          {posted?.emails ? (
            <OutageForm />
          ) : (
            <helix-flex data-density="lg" gap="sm" wrap>
              <a data-button="outlined" href="/status/feed.xml">
                Subscribe in a Feed Reader
              </a>
            </helix-flex>
          )}
        </helix-flex>
      </section>

      {status ? (
        <section className={styles.board} data-band>
          <div data-shell>
            <div className={styles.list} data-material="glass" data-substrate>
              {status.components.map((component) => {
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
                    <DayBars
                      days={lastDays(component.days, now).map((day) => {
                        const state = dayState(day)
                        return {
                          day: day.day,
                          label: `${longDay(day.day)}: ${DAY_LABEL[state]}`,
                          state,
                        }
                      })}
                      name={component.name}
                    >
                      <span className={styles.wide}>{uptime(component.days, now)}</span>
                      <span className={styles.phone}>{uptime(component.days, now, MONTH)}</span>
                    </DayBars>
                  </div>
                )
              })}
            </div>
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
              {emptyHistory(status, now, posted !== null)}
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
