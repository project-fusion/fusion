'use client'

import type { HelixText } from '@fusion.dev/helix'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type Answer, send } from './outage-emails'
import styles from './outage-form.module.css'
import pageStyles from './page.module.css'

/** What a page says: its title, a line, and a button's label or a link. */
type Words = { action?: ReactNode; line: string; title: string }

/**
 * The page an email's link opens: one button, which sends the secret in the
 * link. **Opening the page does nothing**, since mail scanners open links by
 * themselves. The secret is after the `#`, so no server is sent it but the
 * console, in a request's body.
 */
export function LinkAction({
  ask,
  button,
  done,
  gone,
  route,
}: {
  ask: Words
  button: string
  done: Words
  /** What it says of a link that is unknown or too old. */
  gone: Words
  route: 'confirm' | 'leave'
}) {
  const [answer, setAnswer] = useState<Answer>()
  const [pending, setPending] = useState(false)
  const title = useRef<HelixText>(null)

  const words = answer === 'done' ? done : answer === 'link' ? gone : ask

  /* The button is gone with the old words, so focus goes to the new ones. */
  useEffect(() => {
    if (answer === 'done' || answer === 'link') {
      title.current?.focus()
    }
  }, [answer])

  const press = async () => {
    if (pending) {
      return
    }
    setPending(true)
    setAnswer(await send(route, { token: window.location.hash.slice(1) }))
    setPending(false)
  }

  return (
    <section className={pageStyles.top} data-band>
      <helix-flex data-shell direction="column" gap="lg">
        <helix-text
          as="h1"
          class={styles.sent}
          data-measure
          data-section-title
          ref={title}
          tabIndex={-1}
        >
          {words.title}
        </helix-text>
        <helix-text as="p" class={pageStyles.lede} data-measure emphasis="muted">
          {words.line}
        </helix-text>
        <div className={styles.form}>
          {words === ask ? (
            <helix-button
              emphasis="solid"
              onClick={press}
              pending={pending}
              pending-label="Sending"
              type="button"
            >
              {button}
            </helix-button>
          ) : (
            words.action
          )}
          <p aria-live="polite" className={styles.refused} role="status">
            {answer && words === ask ? 'It did not go through. Try again in a few minutes.' : ''}
          </p>
        </div>
      </helix-flex>
    </section>
  )
}
