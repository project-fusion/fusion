import type { ReactNode } from 'react'
import type { Step } from '@/content/hartley/sessions'
import styles from './agent-parts.module.css'

/** What the person asked, on their side of the session. */
export function Asked({ children }: { children: ReactNode }) {
  return <p className={styles.asked}>{children}</p>
}

/** The calls an agent made, in order, each by its tool's name and what it acted on. */
export function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: Safari does not read a list with no markers as one
    <ul className={styles.steps} role="list">
      {steps.map((step) => (
        <li
          className={styles.step}
          data-turned-away={step.ran === false ? '' : undefined}
          key={`${step.tool} ${step.target}`}
        >
          {step.tool} <code>{step.target}</code> {step.note}
        </li>
      ))}
    </ul>
  )
}

/** A call that waits for the person, with the answers they can give under it. */
export function Waiting({
  children,
  command,
  question,
}: {
  children: ReactNode
  command: string
  question: string
}) {
  return (
    <div className={styles.waiting}>
      <p className={styles.question}>{question}</p>
      <p className={styles.command}>{command}</p>
      <div className={styles.answers}>{children}</div>
    </div>
  )
}
