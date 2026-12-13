import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'
import { dayState, headline, lastThirtyDays, readStatus, share } from './status'

export const metadata = pageMetadata({
  description: 'Whether each Fusion service is answering now, and its last 30 days.',
  path: '/status',
  title: 'Status',
})

/* Read again at most once a minute: the probes come every five. */
export const revalidate = 60

const STATE_LABEL = {
  down: 'Not answering',
  unknown: 'Not checked recently',
  up: 'Answering',
} as const

const DAY_LABEL = {
  down: 'no probe answered',
  none: 'no probes',
  partial: 'some probes failed',
  up: 'every probe answered',
} as const

export default async function Page() {
  const status = await readStatus()
  const now = status ? Date.parse(status.at) : Date.now()
  const checked = status
    ? new Date(status.at).toLocaleString('en-US', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'UTC',
      })
    : null

  return (
    <>
      <section data-band>
        <helix-flex data-shell direction="column" gap="lg">
          <helix-text emphasis="muted" scale="label">
            Status
          </helix-text>
          <helix-text as="h1" data-measure data-section-title>
            {headline(status)}
          </helix-text>
          <helix-text as="p" class={styles.lede} data-measure emphasis="muted">
            We check each service every five minutes.
            {checked ? ` Updated ${checked} UTC.` : ' Try again in a few minutes.'}
          </helix-text>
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
                      <helix-text emphasis="muted" scale="caption">
                        {total ? `${total} answered` : 'No probes yet'}
                      </helix-text>
                      <helix-text emphasis="muted" scale="caption">
                        Today
                      </helix-text>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      ) : null}
    </>
  )
}
