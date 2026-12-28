'use client'

import { useEffect, useRef, useState } from 'react'
import { Asked, Steps, Waiting } from '@/components/agent-parts/agent-parts'
import { APPROVAL, RELEASE, RELEASE_ENDINGS } from '@/content/hartley/sessions'
import styles from './approval-demo.module.css'

type Ending = keyof typeof RELEASE_ENDINGS

const ENDINGS = Object.keys(RELEASE_ENDINGS) as Ending[]

/**
 * A session that waits on a release, and ends as the visitor answers it.
 *
 * **A script, with no model and no command behind it.** Nothing moves by
 * itself, so there is nothing to still where motion is reduced. The focus goes
 * to what an answer led to, and back to the question when it is played again,
 * because the button that was pressed is gone.
 */
export function ApprovalDemo() {
  const [ending, setEnding] = useState<Ending>()
  const endings = useRef<Partial<Record<Ending, HTMLDivElement | null>>>({})
  const allow = useRef<HTMLButtonElement>(null)
  const answered = useRef(false)

  /* After the first answer only: the page never takes the focus as it loads. */
  useEffect(() => {
    if (ending) {
      answered.current = true
      endings.current[ending]?.focus({ preventScroll: true })
    } else if (answered.current) {
      allow.current?.focus({ preventScroll: true })
    }
  }, [ending])

  return (
    <section aria-label="Answer for Hartley" className={styles.window}>
      <div className={styles.bar}>
        <span aria-hidden="true" className={styles.dots}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.name}>{RELEASE.title}</span>
        <span className={styles.mode}>{RELEASE.mode}</span>
      </div>

      <div className={styles.session}>
        <Asked>{RELEASE.asked}</Asked>
        <Steps steps={RELEASE.steps} />
        <p>{RELEASE.said}</p>

        <div className={styles.ending}>
          <div
            className={styles.state}
            data-shown={ending ? undefined : ''}
            inert={ending !== undefined}
          >
            <Waiting command={RELEASE.command} question={APPROVAL.question}>
              <button
                data-button="solid"
                data-button-tone="primary"
                onClick={() => setEnding('allowed')}
                ref={allow}
                type="button"
              >
                {APPROVAL.allow}
              </button>
              <button data-button="outlined" onClick={() => setEnding('refused')} type="button">
                {APPROVAL.refuse}
              </button>
            </Waiting>
          </div>

          {ENDINGS.map((one) => (
            // biome-ignore lint/a11y/useSemanticElements: what an answer led to, not a form's fields
            <div
              aria-label="Result"
              className={styles.state}
              data-shown={ending === one ? '' : undefined}
              inert={ending !== one}
              key={one}
              ref={(element) => {
                endings.current[one] = element
              }}
              role="group"
              tabIndex={-1}
            >
              <Steps steps={[RELEASE_ENDINGS[one].step]} />
              <p>{RELEASE_ENDINGS[one].said}</p>
              <button
                className={styles.again}
                data-button="outlined"
                onClick={() => setEnding(undefined)}
                type="button"
              >
                Play Again
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
