'use client'

import type { HelixInput } from '@fusion.dev/helix'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { type Answer, send } from './outage-emails'
import styles from './outage-form.module.css'

const REFUSED: Record<Exclude<Answer, 'done'>, string> = {
  address: 'Enter an email address, such as you@company.com.',
  closed: 'We are not taking addresses for outage emails right now.',
  failed: 'It was not sent. Try again in a few minutes.',
  link: 'It was not sent. Try again in a few minutes.',
  network: 'Too many requests came from your network. Try again in an hour.',
  paused: 'The form is paused for today. Try again tomorrow.',
}

/**
 * Asks for outage emails. **It says the same thing whether or not the address
 * is already on the list**, so nobody can use it to find out.
 */
export function OutageForm() {
  const input = useRef<HelixInput>(null)
  const sent = useRef<HTMLParagraphElement>(null)
  const again = useRef(false)
  const [asked, setAsked] = useState('')
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<Exclude<Answer, 'done'>>()

  /* The control that had focus is gone, so focus goes to what took its place. */
  useEffect(() => {
    if (asked) {
      again.current = true
      sent.current?.focus()
    } else if (again.current) {
      /* The field is new, and takes no focus until it has drawn itself. */
      const field = input.current
      void field?.updateComplete.then(() => field.focus())
    }
  }, [asked])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending) {
      return
    }
    const email = input.current?.value.trim() ?? ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setRefused('address')
      input.current?.focus()
      return
    }
    setPending(true)
    setRefused(undefined)
    const answer = await send('subscribe', { email })
    setPending(false)
    if (answer === 'done') {
      setAsked(email)
    } else {
      setRefused(answer)
    }
  }

  if (asked) {
    return (
      <div className={styles.form}>
        <p className={styles.sent} ref={sent} tabIndex={-1}>
          <strong>Check your inbox.</strong> If {asked} is not on the list yet, we sent it a link to
          confirm. The link works for 3 days. An address gets at most one link a day.
        </p>
        <helix-button
          emphasis="outlined"
          onClick={() => {
            setAsked('')
          }}
          type="button"
        >
          Use Another Address
        </helix-button>
      </div>
    )
  }

  return (
    <form className={styles.form} noValidate onSubmit={submit}>
      <div className={styles.fields}>
        <helix-input
          autocomplete="email"
          class={styles.input}
          feedback={refused === 'address' ? REFUSED.address : undefined}
          inputmode="email"
          label="Email address"
          name="email"
          placeholder="you@company.com"
          ref={input}
          required
          type="email"
        />
        <helix-button emphasis="solid" pending={pending} pending-label="Sending" type="submit">
          Email Me About Outages
        </helix-button>
      </div>
      <p aria-live="polite" className={styles.refused} role="status">
        {refused && refused !== 'address' ? REFUSED[refused] : ''}
      </p>
      <helix-text as="p" emphasis="muted" scale="caption">
        One email when an incident starts, at each update, and when it ends. See the{' '}
        <a href="/legal/privacy">Privacy Policy</a>.
      </helix-text>
    </form>
  )
}
