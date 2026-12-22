import Link from 'next/link'
import { PageHero } from '@/components/page-hero/page-hero'
import {
  APP,
  COLUMNS,
  COMPARE_NOTE,
  CONTACT_PLANS,
  FOLIO_PLANS,
  LIMITS,
  type LimitRow,
  OFFERS,
  PLANS,
  PRICING,
  QUESTIONS,
  SET_FOR_YOU,
  SIGN_UP,
} from '@/content/pricing/pricing'
import { showsState, stateAppearance } from '@/content/products/products'
import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'

export const metadata = pageMetadata({
  description: 'What each Fusion product costs: Folio’s plans, Hartley, Helix, Maps, and Cortex.',
  image: false,
  path: '/pricing',
  title: 'Pricing',
})

/** The column the page leads with, which the table marks as the cards do. */
const LEAD = PLANS.findIndex((plan) => plan.lead)

/** The plans sold by conversation, as the comparison's one column for both. */
const CONTACT_COLUMN = CONTACT_PLANS.map((plan) => plan.name).join(' and ')

/**
 * **Agency and Enterprise share a column.** They differ on one limit, how many
 * sites, and read "Set for you" on the rest; two columns of it were most of the
 * table. Where they differ, the cell names each plan's value.
 */
const contactCell = (limit: LimitRow) => {
  const values = limit.values.slice(PLANS.length)
  if (values.every((value) => value === values[0])) {
    return values[0]
  }
  return (
    <span className={styles.contactValues}>
      {values
        .map(
          (value, index) =>
            `${CONTACT_PLANS[index]?.name}: ${value.charAt(0).toLowerCase()}${value.slice(1)}`,
        )
        .join(' · ')}
    </span>
  )
}

/** A priced plan's price as one phrase: `$19 a month`. */
const quoted = (index: number) =>
  `${PLANS[index]?.price ?? ''}${PLANS[index]?.per ? ` ${PLANS[index].per}` : ''}`

export default function Page() {
  return (
    <>
      <PageHero className={styles.hero}>
        <helix-text as="h1" data-section-title>
          {PRICING.title}
        </helix-text>
        <helix-text as="p" class={styles.lede} emphasis="muted">
          {PRICING.lede}
        </helix-text>
        <nav aria-label="Products" className={styles.jump}>
          <a href="#folio">
            {FOLIO_PLANS.name}
            <helix-icon name="arrow-down" />
          </a>
          {OFFERS.map((offer) => (
            <a href={`#${offer.href.slice(1)}`} key={offer.href}>
              {offer.name}
              <helix-icon name="arrow-down" />
            </a>
          ))}
        </nav>
      </PageHero>

      <section aria-labelledby="folio" className={styles.folio}>
        <div className={styles.folioInner} data-shell>
          <header className={styles.folioHead}>
            <helix-flex align-items="center" gap="sm" wrap>
              <helix-text as="h2" data-section-title id="folio">
                {FOLIO_PLANS.name}
              </helix-text>
              <helix-tag tone={stateAppearance(FOLIO_PLANS.state)}>{FOLIO_PLANS.state}</helix-tag>
            </helix-flex>
            <helix-text as="p" class={styles.caption} emphasis="muted">
              {FOLIO_PLANS.stateNote && `${FOLIO_PLANS.stateNote}. `}
              {FOLIO_PLANS.lede}
            </helix-text>
          </header>

          {/* **On a phone, one plan at a time.** A row of choices picks the
              card, and the card holds every limit, so the plans and the
              comparison are one thing to read. Radios and `:has()`, so it
              needs no script, and the lead plan is chosen first. */}
          <fieldset className={styles.switcher}>
            <legend className={styles.hidden}>Plan</legend>
            {PLANS.map((plan, index) => (
              <label key={plan.name}>
                <input
                  defaultChecked={index === LEAD}
                  name="folio-plan"
                  type="radio"
                  value={index}
                />
                {plan.name}
              </label>
            ))}
          </fieldset>

          <div className={styles.plans}>
            {PLANS.map((plan, index) => (
              <article
                aria-labelledby={`plan-${plan.name}`}
                className={styles.plan}
                data-lead={plan.lead ? '' : undefined}
                data-material="glass"
                data-plan={index}
                data-substrate
                key={plan.name}
              >
                <div className={styles.planHead}>
                  <helix-text as="h3" class={styles.planName} id={`plan-${plan.name}`}>
                    {plan.name}
                  </helix-text>
                  <helix-text as="p" emphasis="muted">
                    {plan.about}
                  </helix-text>
                </div>
                <p className={styles.price}>
                  <span className={styles.amount}>{plan.price}</span>
                  {plan.per && <span className={styles.per}>{plan.per}</span>}
                </p>
                {/* The one solid action is the plan the page leads with. Three
                    solid buttons in a row are three equal asks. */}
                <a
                  data-button={plan.lead ? 'solid' : 'outlined'}
                  data-button-tone="primary"
                  data-button-width="full"
                  href={APP}
                >
                  {SIGN_UP.action}
                </a>
                <div className={styles.included}>
                  <ul className={styles.points}>
                    {plan.points.map((point) => (
                      <li key={point}>
                        <helix-icon class={styles.check} name="check" />
                        <span>{point}</span>
                      </li>
                    ))}
                    {plan.note && (
                      <li className={styles.note}>
                        <helix-icon class={styles.check} name="info" />
                        <span>{plan.note}</span>
                      </li>
                    )}
                  </ul>
                  {/* Every limit, for the phone, where this card is the
                      comparison. */}
                  <dl className={styles.planLimits}>
                    {LIMITS.map((limit) => (
                      <div key={limit.name}>
                        <dt>{limit.name}</dt>
                        <dd>{limit.values[index]}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className={styles.planNote}>{plan.badgeLine}</p>
                </div>
              </article>
            ))}
          </div>

          <helix-text as="p" class={`${styles.caption} ${styles.phoneNote}`} emphasis="muted">
            {COMPARE_NOTE}
          </helix-text>

          {/* **Agency and Enterprise, one panel under the cards.** They are
              Folio plans too, sold by conversation, so they close the plans
              rather than open a section of their own. */}
          <div className={styles.contact} data-material="glass" data-substrate>
            {CONTACT_PLANS.map((plan) => (
              <div className={styles.contactPlan} key={plan.name}>
                <helix-text as="h3" class={styles.contactName}>
                  {plan.name}
                </helix-text>
                <helix-text as="p" class={styles.caption} emphasis="muted">
                  {plan.about}
                </helix-text>
              </div>
            ))}
            {/* One action for both, in the third column, under Team's. */}
            <div className={styles.contactAction}>
              <Link
                data-button="outlined"
                data-button-tone="primary"
                data-button-width="full"
                href="/contact"
              >
                Contact Us
              </Link>
            </div>
          </div>

          {/* **The comparison is Folio's**, so it sits in Folio's section under
              a heading a step below Folio's own. On a phone the cards above
              hold it. */}
          <div className={styles.compare}>
            <helix-text as="h3" class={styles.compareTitle} id="limits">
              Compare Every Folio Limit
            </helix-text>
            <div className={styles.tableFrame}>
              <table aria-labelledby="limits" className={styles.table}>
                <colgroup>
                  <col className={styles.labelColumn} />
                  {PLANS.map((plan) => (
                    <col className={styles.planColumn} key={plan.name} />
                  ))}
                  <col className={styles.contactColumn} />
                </colgroup>
                {/* **The names alone stay in view**: with the prices and the
                    actions in the same row, the header covered 107px of the
                    rows it names. */}
                <thead>
                  <tr>
                    <td />
                    {PLANS.map((plan, index) => (
                      <th data-lead={index === LEAD ? '' : undefined} key={plan.name} scope="col">
                        <span className={styles.columnName}>{plan.name}</span>
                      </th>
                    ))}
                    <th scope="col">
                      <span className={styles.columnName}>{CONTACT_COLUMN}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className={styles.prices}>
                    <td className={styles.cornerNote}>{COMPARE_NOTE}</td>
                    {PLANS.map((plan, index) => (
                      <td data-lead={index === LEAD ? '' : undefined} key={plan.name}>
                        <span className={styles.columnPrice}>{quoted(index)}</span>
                        <a
                          className={styles.columnAction}
                          data-button={plan.lead ? 'solid' : 'outlined'}
                          data-button-tone="primary"
                          data-button-width="full"
                          href={APP}
                        >
                          {SIGN_UP.action}
                        </a>
                      </td>
                    ))}
                    <td>
                      <span className={styles.columnPrice}>Contact us</span>
                      <Link
                        className={styles.columnAction}
                        data-button="outlined"
                        data-button-tone="primary"
                        data-button-width="full"
                        href="/contact"
                      >
                        Contact Us
                      </Link>
                    </td>
                  </tr>
                  {LIMITS.map((limit) => (
                    <tr key={limit.name}>
                      <th scope="row">{limit.name}</th>
                      {limit.values.slice(0, PLANS.length).map((value, index) => (
                        <td data-lead={index === LEAD ? '' : undefined} key={COLUMNS[index]}>
                          {value}
                        </td>
                      ))}
                      <td data-muted={contactCell(limit) === SET_FOR_YOU ? '' : undefined}>
                        {contactCell(limit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="products" className={styles.band}>
        <div className={styles.stack} data-shell>
          <helix-text as="h2" data-section-title id="products">
            Hartley, Helix, Maps, and Cortex
          </helix-text>
          <div className={styles.offers} data-material="glass" data-substrate>
            {OFFERS.map((offer) => (
              <section
                aria-labelledby={offer.href.slice(1)}
                className={styles.offer}
                key={offer.href}
              >
                <helix-flex align-items="center" gap="sm" wrap>
                  <helix-text as="h3" class={styles.planName} id={offer.href.slice(1)}>
                    {offer.name}
                  </helix-text>
                  {showsState(offer.state) && (
                    <helix-tag tone={stateAppearance(offer.state)}>{offer.state}</helix-tag>
                  )}
                </helix-flex>
                <dl className={styles.offerTerms}>
                  <div className={styles.term}>
                    <dt>{offer.price}</dt>
                    <dd>{offer.terms}</dd>
                  </div>
                  {offer.later && (
                    <div className={styles.term}>
                      <dt>
                        {offer.later.href ? (
                          <Link href={offer.later.href}>{offer.later.label}</Link>
                        ) : (
                          offer.later.label
                        )}
                      </dt>
                      <dd>
                        {offer.later.value.replace(/\.$/, '')}.
                        {offer.later.state === 'Coming Soon' && ' Coming soon.'}
                      </dd>
                    </div>
                  )}
                </dl>
                {offer.action.href.startsWith('/') ? (
                  <Link className={styles.offerAction} href={offer.action.href}>
                    {offer.action.label}
                    <helix-icon name="arrow-right" />
                  </Link>
                ) : (
                  <a className={styles.offerAction} href={offer.action.href}>
                    {offer.action.label}
                    <helix-icon name="arrow-right" />
                  </a>
                )}
              </section>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="questions" className={styles.band}>
        <div className={styles.stack} data-shell>
          <helix-text as="h2" data-section-title id="questions">
            Questions
          </helix-text>
          <div className={styles.questions}>
            {QUESTIONS.map((question) => (
              <div className={styles.question} key={question.name}>
                <helix-text as="h3" class={styles.questionName}>
                  {question.name}
                </helix-text>
                <helix-text as="p">{question.body}</helix-text>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="sign-up" className={styles.closing}>
        <div className={styles.signUp} data-shell>
          <helix-text as="h2" class={styles.signUpTitle} id="sign-up">
            {SIGN_UP.title}
          </helix-text>
          <helix-text as="p" class={styles.signUpBody} emphasis="muted">
            {SIGN_UP.body}
          </helix-text>
          <div className={styles.signUpActions}>
            <a data-button="solid" data-button-tone="primary" href={APP}>
              {SIGN_UP.action}
            </a>
            <Link data-button="outlined" data-button-tone="primary" href="/contact">
              Contact Us
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
