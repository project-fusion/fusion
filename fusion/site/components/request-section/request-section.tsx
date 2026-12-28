import Link from 'next/link'
import type { ReactNode } from 'react'
import { Asked, Steps, Waiting } from '@/components/agent-parts/agent-parts'
import { Band, band } from '@/components/band/band'
import { Lede } from '@/components/lede/lede'
import { SectionTitle } from '@/components/section-title/section-title'
import { APPROVAL, REFUNDS, REFUNDS_RECORD } from '@/content/hartley/sessions'
import { PARTS, REFUND_ROWS, REQUEST, SCREEN } from '@/content/landing/one-request'
import styles from './request-section.module.css'

/** One product's part in the request: its place in the order, a drawing, and the way to its page. */
function Part({
  at,
  children,
  part,
}: {
  at: number
  children: ReactNode
  part: { href: string; link: string; title: string }
}) {
  return (
    <div className={`${band.bandCell} ${styles.cell}`}>
      <h3 className={styles.title}>
        <span className={styles.number}>{at}</span>
        {part.title}
      </h3>
      {children}
      <helix-text scale="caption">
        <Link className={styles.onward} data-link="quiet" href={part.href}>
          {part.link}
          <helix-icon name="arrow-right"></helix-icon>
        </Link>
      </helix-text>
    </div>
  )
}

/**
 * One request followed through the three products: the session that did it,
 * the table it made, and what Cortex holds of it.
 */
export function RequestSection() {
  return (
    <Band id="request">
      <helix-flex class={band.bandSection} direction="column" gap="md">
        <SectionTitle>{REQUEST.title}</SectionTitle>
        <Lede>{REQUEST.lede}</Lede>
      </helix-flex>

      <div className={`${band.bandRow} ${styles.cells}`}>
        <Part at={1} part={PARTS.hartley}>
          {/* A picture of a session, so its answers cannot be pressed. */}
          <div
            aria-label={`A session in Hartley. The person asks: ${REFUNDS.asked} Hartley reads ${REFUNDS.steps[0].target}, edits ${REFUNDS.steps[1].target}, and asks before it runs ${REFUNDS.waits}.`}
            className={styles.drawing}
            role="img"
          >
            <Asked>{REFUNDS.asked}</Asked>
            <Steps steps={REFUNDS.steps} />
            <Waiting command={REFUNDS.waits} question={APPROVAL.question}>
              <span data-button="solid" data-button-tone="primary" data-density="sm">
                {APPROVAL.allow}
              </span>
              <span data-button="outlined" data-density="sm">
                {APPROVAL.refuse}
              </span>
            </Waiting>
          </div>
        </Part>

        <Part at={2} part={PARTS.helix}>
          <div className={styles.drawing}>
            <h4 className={styles.screen}>{SCREEN.title}</h4>
            <helix-table label={SCREEN.title}>
              <helix-table-column>Order</helix-table-column>
              <helix-table-column>State</helix-table-column>
              <helix-table-column text-align="end">Amount</helix-table-column>
              {REFUND_ROWS.map((row) => (
                <helix-table-row key={row.order}>
                  <helix-table-cell header>{row.order}</helix-table-cell>
                  <helix-table-cell>
                    <helix-tag data-density="sm" tone={row.sent ? 'success' : 'neutral'}>
                      {row.sent ? 'Sent' : 'Waiting'}
                    </helix-tag>
                  </helix-table-cell>
                  <helix-table-cell>{row.amount}</helix-table-cell>
                </helix-table-row>
              ))}
            </helix-table>
            <p className={styles.checked}>
              <code>{SCREEN.check}</code> {SCREEN.found}
            </p>
          </div>
        </Part>

        <Part at={3} part={PARTS.cortex}>
          <div className={styles.drawing}>
            <dl className={styles.record}>
              {REFUNDS_RECORD.map((one) => (
                <div className={styles.entry} key={one.says}>
                  <dt>{one.kind}</dt>
                  <dd>{one.says}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Part>
      </div>
    </Band>
  )
}
