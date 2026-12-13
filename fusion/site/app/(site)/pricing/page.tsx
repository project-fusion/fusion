import Link from 'next/link'
import { PageHero } from '@/components/page-hero/page-hero'
import {
  COLUMNS,
  COMPARE_NOTE,
  CONTACT_PLANS,
  FOLIO,
  FOLIO_PLANS,
  LIMITS,
  OFFERS,
  PLANS,
  PRICING,
  QUESTIONS,
  SIGN_UP,
} from '@/content/pricing/pricing'
import { showsState, stateAppearance } from '@/content/products/products'
import { pageMetadata } from '@/utils/metadata/metadata'
import styles from './page.module.css'

export const metadata = pageMetadata({
  description: 'What each Fusion product costs: Folio’s plans, Hartley, Helix, Maps, and Cortex.',
  path: '/pricing',
  title: 'Pricing',
})

/** The column the page leads with, which the table marks as the cards do. */
const LEAD = PLANS.findIndex((plan) => plan.lead)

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
          <a href="#folio">{FOLIO_PLANS.name}</a>
          {OFFERS.map((offer) => (
            <a href={`#${offer.href.slice(1)}`} key={offer.href}>
              {offer.name}
            </a>
          ))}
        </nav>
      </PageHero>

      <section aria-labelledby="folio" className={styles.folio}>
        <div className={styles.folioInner} data-shell>
          <header className={styles.folioHead}>
            <helix-flex align-items="center" gap="sm" wrap>
              <helix-text as="h2" class={styles.folioName} id="folio">
                {FOLIO_PLANS.name}
              </helix-text>
              <helix-tag tone={stateAppearance(FOLIO_PLANS.state)}>{FOLIO_PLANS.state}</helix-tag>
            </helix-flex>
            <helix-text as="p" emphasis="muted">
              {FOLIO_PLANS.stateNote && `${FOLIO_PLANS.stateNote}. `}
              {FOLIO_PLANS.lede}
            </helix-text>
          </header>

          <div className={styles.plans}>
            {PLANS.map((plan) => (
              <article
                aria-labelledby={`plan-${plan.name}`}
                className={styles.plan}
                data-lead={plan.lead ? '' : undefined}
                data-material="glass"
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
                  href={FOLIO}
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
                </div>
              </article>
            ))}
          </div>

          {/* **Agency and Enterprise, one panel under the cards.** They are
              Folio plans too, sold by conversation, so they close the plans
              rather than open a section of their own. */}
          <div className={styles.contact} data-material="glass" data-substrate>
            {CONTACT_PLANS.map((plan) => (
              <div className={styles.contactPlan} key={plan.name}>
                <div>
                  <helix-text as="h3" class={styles.contactName}>
                    {plan.name}
                  </helix-text>
                  <helix-text as="p" emphasis="muted">
                    {plan.about}
                  </helix-text>
                </div>
                <Link data-button="outlined" data-button-tone="primary" href="/contact">
                  Contact Us
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="limits" className={styles.band}>
        <div className={styles.stack} data-shell>
          <div className={styles.sectionHead}>
            <helix-text as="h2" data-section-title id="limits">
              Compare Every Folio Limit
            </helix-text>
            <helix-text as="p" emphasis="muted">
              {COMPARE_NOTE}
            </helix-text>
          </div>

          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls sideways takes focus, so a keyboard can scroll it. */}
          <section aria-label="Every limit" className={styles.tableScroll} tabIndex={0}>
            <table className={styles.table}>
              <colgroup>
                <col className={styles.labelColumn} />
                {COLUMNS.map((name, index) => (
                  <col
                    className={index < PLANS.length ? styles.pricedColumn : styles.contactColumn}
                    key={name}
                  />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <td />
                  {COLUMNS.map((name, index) => (
                    <th data-lead={index === LEAD ? '' : undefined} key={name} scope="col">
                      <span className={styles.columnName}>{name}</span>
                      <span className={styles.columnPrice}>
                        {PLANS[index] ? quoted(index) : 'Contact us'}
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

          {/* **On a phone, one plan at a time.** The five columns do not
              fit 390 pixels, so a row of choices picks the plan and the list
              shows its value for every limit. Radios and `:has()`, so it needs
              no script, and the lead plan is chosen first. */}
          <div className={styles.picker}>
            <fieldset className={styles.pickerChoices}>
              <legend className={styles.hidden}>Plan</legend>
              {COLUMNS.map((name, index) => (
                <label key={name}>
                  <input
                    defaultChecked={index === LEAD}
                    name="limits-plan"
                    type="radio"
                    value={index}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
            <dl className={styles.pickerList}>
              <div className={styles.pickerPrice}>
                <dt>Price</dt>
                {COLUMNS.map((name, index) => (
                  <dd data-plan={index} key={name}>
                    {PLANS[index] ? quoted(index) : 'Contact us'}
                  </dd>
                ))}
              </div>
              {LIMITS.map((limit) => (
                <div key={limit.name}>
                  <dt>{limit.name}</dt>
                  {limit.values.map((value, index) => (
                    <dd data-plan={index} key={COLUMNS[index]}>
                      {value}
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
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
                <div className={styles.offerPrice}>
                  <p className={styles.offerAmount}>{offer.price}</p>
                  <helix-text as="p" emphasis="muted">
                    {offer.terms}
                  </helix-text>
                </div>
                <div className={styles.later}>
                  {offer.later && (
                    <>
                      <p className={styles.laterLabel}>{offer.later.label}</p>
                      <helix-text as="p" emphasis="muted">
                        {offer.later.value.replace(/\.$/, '')}. Coming soon.
                      </helix-text>
                    </>
                  )}
                </div>
                {offer.action.href.startsWith('/') ? (
                  <Link
                    data-button="outlined"
                    data-button-tone="primary"
                    data-button-width="full"
                    href={offer.action.href}
                  >
                    {offer.action.label}
                  </Link>
                ) : (
                  <a
                    data-button="outlined"
                    data-button-tone="primary"
                    data-button-width="full"
                    href={offer.action.href}
                  >
                    {offer.action.label}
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
                <helix-text as="p" emphasis="muted">
                  {question.body}
                </helix-text>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="sign-up" className={styles.closing}>
        <div data-shell>
          <div className={styles.signUp}>
            <helix-text as="h2" data-section-title id="sign-up">
              {SIGN_UP.title}
            </helix-text>
            <helix-text as="p" class={styles.signUpBody} emphasis="muted">
              {SIGN_UP.body}
            </helix-text>
            <a data-button="solid" data-button-tone="primary" href={FOLIO}>
              {SIGN_UP.action}
            </a>
          </div>
        </div>
      </section>
    </>
  )
}
