import Link from 'next/link'
import { PageHero } from '@/components/page-hero/page-hero'
import {
  APP,
  COLUMNS,
  CONTACT_PLANS,
  LIMITS,
  PLANS,
  PRICING,
  QUESTIONS,
  SIGN_UP,
} from '@/content/pricing/pricing'
import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'

export const metadata = pageMetadata({
  description: 'Free, Site, and Team plans for Fusion, and what each one includes.',
  path: '/pricing',
  title: 'Pricing',
})

/** The column the page leads with, which the table marks as the cards do. */
const LEAD = PLANS.findIndex((plan) => plan.lead)

export default function Page() {
  return (
    <>
      <PageHero>
        <helix-text as="h1" data-section-title>
          {PRICING.title}
        </helix-text>
        <helix-text as="p" class={styles.lede} data-measure emphasis="muted">
          {PRICING.lede}
        </helix-text>
      </PageHero>

      <section aria-label="Plans" className={styles.plansBand}>
        <helix-flex data-shell direction="column" gap="md">
          <div className={styles.plans}>
            {PLANS.map((plan) => (
              <helix-flex
                class={styles.plan}
                data-lead={plan.lead ? '' : undefined}
                data-material="glass"
                direction="column"
                gap="lg"
                key={plan.name}
              >
                <helix-flex direction="column" gap="xs">
                  <helix-text as="h2" class={styles.planName}>
                    {plan.name}
                  </helix-text>
                  <helix-text as="p" emphasis="muted">
                    {plan.about}
                  </helix-text>
                </helix-flex>
                <p className={styles.price}>
                  <span className={styles.amount}>{plan.price}</span>
                  {plan.per && <span className={styles.per}> {plan.per}</span>}
                </p>
                {/* The one solid action is the plan the page leads with. Three
                    solid buttons in a row are three equal asks, and the cards
                    already say the plans are not equal. */}
                <a
                  data-button={plan.lead ? 'solid' : 'outlined'}
                  data-button-tone="primary"
                  data-button-width="full"
                  href={APP}
                >
                  {SIGN_UP.action}
                </a>
                <ul className={styles.points}>
                  {plan.points.map((point) => (
                    <li key={point}>
                      <helix-icon class={styles.check} name="check" />
                      {point}
                    </li>
                  ))}
                </ul>
              </helix-flex>
            ))}
          </div>

          <div className={styles.contact} data-material="glass">
            {CONTACT_PLANS.map((plan) => (
              <div className={styles.contactPlan} key={plan.name}>
                <helix-flex direction="column" gap="xs">
                  <helix-text as="h2" class={styles.planName}>
                    {plan.name}
                  </helix-text>
                  <helix-text as="p" emphasis="muted">
                    {plan.about}
                  </helix-text>
                </helix-flex>
                <Link data-button="outlined" data-button-tone="primary" href="/contact">
                  Contact Us
                </Link>
              </div>
            ))}
          </div>
        </helix-flex>
      </section>

      <section data-band>
        <helix-flex data-shell direction="column" gap="xl">
          <helix-text as="h2" data-section-title>
            Compare Every Limit
          </helix-text>
          {/* A table, because it is one: a limit for each row and a plan for
              each column. On a phone it scrolls sideways inside its own box
              with the limit's name held at the start, so a row still reads as
              a row. */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls sideways takes focus, so a keyboard can scroll it. */}
          <section aria-label="Every limit" className={styles.tableScroll} tabIndex={0}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <td />
                  {COLUMNS.map((name, index) => (
                    <th data-lead={index === LEAD ? '' : undefined} key={name} scope="col">
                      {name}
                      <span className={styles.columnPrice}>
                        {PLANS[index]
                          ? `${PLANS[index].price}${PLANS[index].per ? ` ${PLANS[index].per}` : ''}`
                          : 'Contact us'}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LIMITS.map((limit) => (
                  <tr key={limit.name}>
                    <th scope="row">{limit.name}</th>
                    {limit.values.map((value, index) => (
                      <td
                        data-lead={index === LEAD ? '' : undefined}
                        data-muted={index >= PLANS.length ? '' : undefined}
                        key={COLUMNS[index]}
                      >
                        {value}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <helix-text as="p" emphasis="muted">
            Prices are monthly. Nonprofits and camps get a discount on every paid plan.
          </helix-text>
        </helix-flex>
      </section>

      <section data-band>
        <div className={styles.questions} data-shell>
          <helix-text as="h2" data-section-title>
            Questions
          </helix-text>
          <helix-flex direction="column">
            {QUESTIONS.map((question) => (
              <helix-flex data-row direction="column" gap="sm" key={question.name}>
                <helix-text as="h3" scale="body-strong">
                  {question.name}
                </helix-text>
                <helix-text as="p" data-measure emphasis="muted">
                  {question.body}
                </helix-text>
              </helix-flex>
            ))}
          </helix-flex>
        </div>
      </section>

      <section data-band>
        <helix-flex
          align-items="center"
          class={styles.signUp}
          data-shell
          gap="lg"
          justify-content="space-between"
          wrap
        >
          <helix-flex direction="column" gap="sm">
            <helix-text as="h2" data-section-title>
              {SIGN_UP.title}
            </helix-text>
            <helix-text as="p" data-measure emphasis="muted">
              {SIGN_UP.body}
            </helix-text>
          </helix-flex>
          <a data-button="solid" data-button-tone="primary" href={APP}>
            {SIGN_UP.action}
          </a>
        </helix-flex>
      </section>
    </>
  )
}
