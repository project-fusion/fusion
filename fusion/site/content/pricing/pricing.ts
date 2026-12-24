import type { PageCopy } from '@/content/copy/copy'
import { JOIN } from '@/content/hartley/hartley'
import { PRODUCTS, type ProductState } from '@/content/products/products'
import { APP } from '@/utils/site/site'
import TABLE from './pricing.json'

/*
 * The pricing page, as data.
 *
 * **Every number comes from `pricing.json`**, the copy of the table the
 * control plane bills with, which `scripts/fetch-pricing.mjs` refreshes. The
 * words around the numbers live here. A plan's price or limit is never typed
 * into this module, so the page cannot quote a price the bill does not charge.
 */

export { APP }

/** One plan from the table, as the file holds it. */
type Plan = (typeof TABLE.plans)[number]

/** A plan's AI usage, in either shape the table writes. */
interface Usage {
  dailyMicros?: number
  monthlyMicros?: number
  monthlyMostMicros?: number
}

const GIB = 1024 ** 3

/** Dollars from millionths of a dollar: `$5`, or `$0.20` where there are cents. */
const dollars = (micros: number) => {
  const value = micros / 1_000_000
  return Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`
}

/** Gigabytes from bytes, as the billing doc counts them, 1,024 megabytes each. */
const gigabytes = (bytes: number) => `${(bytes / GIB).toLocaleString('en-US')} GB`

const count = (value: number) => value.toLocaleString('en-US')

const plural = (value: number, one: string, many: string) =>
  `${count(value)} ${value === 1 ? one : many}`

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']

/** The plan's price, without the interval: `$0`, `$19`. */
const price = (plan: Plan) => `$${count(plan.monthlyCents / 100)}`

/**
 * What the plan's AI usage is, with `noun` after the first amount: "Up to $0.20
 * of AI usage a day, at most $3 a month", where the noun belongs with the first
 * figure. It is a limit, since all free accounts share a daily one.
 */
const usage = (plan: Plan, noun = '') => {
  const ai: Usage = plan.ai
  if (ai.dailyMicros !== undefined) {
    const most =
      ai.monthlyMostMicros === undefined ? '' : `, at most ${dollars(ai.monthlyMostMicros)} a month`
    return `Up to ${dollars(ai.dailyMicros)}${noun} a day${most}`
  }
  return `${dollars(ai.monthlyMicros ?? 0)}${noun} a month`
}

/** Where a plan's sites are served, with the free address named or described. */
const where = (plan: Plan, free = 'on fusionsites.app') => {
  if (!plan.customDomains) {
    return free
  }
  return plan.sites > 1 ? 'on your own domains' : 'on your own domain'
}

/** A plan with a price, as its card draws it. */
export interface PricedPlan {
  /** One line under the name. */
  about: string
  /** The plan the page leads with, which takes the one solid action. */
  lead: boolean
  name: string
  /** A condition of the plan, the last row of its list, marked as one. */
  note?: string
  /** Whether the plan's sites show the "Made with Fusion" badge, as a line. */
  badgeLine: string
  points: string[]
  price: string
  /** `a month`, or nothing for a plan with no price. */
  per: string
}

export const PLANS: PricedPlan[] = TABLE.plans.map((plan) => ({
  about: `${WORDS[plan.sites] ?? count(plan.sites)} ${plan.sites === 1 ? 'site' : 'sites'} ${where(
    plan,
    'on a Fusion address',
  )}.`,
  lead: plan.plan === 'site',
  name: plan.name,
  per:
    plan.monthlyCents === 0 ? '' : TABLE.interval === 'month' ? 'a month' : `a ${TABLE.interval}`,
  points: [
    `${plural(plan.sites, 'site', 'sites')} ${where(plan)}`,
    plural(plan.editors, 'editor', 'editors'),
    usage(plan, ' of AI usage'),
    // Pages, media, bandwidth and approvals are in the comparison under the
    // cards, so a card holds the limits that tell the plans apart.
    ...(plan.badge ? [] : ['No "Made with Fusion" badge']),
  ],
  ...(plan.badge ? { note: 'A small "Made with Fusion" badge' } : {}),
  badgeLine: plan.badge ? 'A small "Made with Fusion" badge' : 'No "Made with Fusion" badge',
  price: price(plan),
}))

/** What each plan sold by conversation is for. */
const CONTACT_ABOUT: Record<string, string> = {
  agency: 'Your clients’ workspaces on one bill, at wholesale prices.',
  enterprise: 'Limits set for you, and a contract with an agreed spend.',
}

/** A plan with no listed price, as the band under the cards draws it. */
export interface ContactPlan {
  about: string
  name: string
}

export const CONTACT_PLANS: ContactPlan[] = TABLE.contactUs.map((plan) => ({
  about: CONTACT_ABOUT[plan.plan] ?? '',
  name: plan.name,
}))

/** One row of the comparison: a limit, and its value on each plan in order. */
export interface LimitRow {
  name: string
  values: string[]
  /** What a phone's card says where the table's value leaves something out. */
  card?: string[]
}

/** A feature a plan does not have. */
const NONE = 'No'

/** A feature the table gives a plan, and Folio does not have yet. */
const LATER = 'Coming later'

const row = (name: string, value: (plan: Plan) => string): LimitRow => ({
  name,
  values: TABLE.plans.map(value),
})

/** AI usage as the table says it, by the month alone, so each plan is one line. */
const monthlyUsage = (plan: Plan) => {
  const ai: Usage = plan.ai
  return ai.monthlyMostMicros === undefined
    ? usage(plan)
    : `Up to ${dollars(ai.monthlyMostMicros)} a month`
}

/** Every limit of the priced plans. Agency's and Enterprise's are agreed with each. */
export const LIMITS: LimitRow[] = [
  row('Sites', (plan) => count(plan.sites)),
  row('Your own domain', (plan) => (plan.customDomains ? 'Yes' : NONE)),
  row('Editors', (plan) => count(plan.editors)),
  // The daily limit is on the wide card. A phone's card hides that list, so
  // its row says the whole of it.
  { ...row('AI usage', monthlyUsage), card: TABLE.plans.map((plan) => usage(plan)) },
  row('Pages for each site', (plan) => count(plan.pagesPerSite)),
  row('Media for each site', (plan) => gigabytes(plan.mediaBytesPerSite)),
  row(
    'Bandwidth for each site',
    (plan) => `${gigabytes(plan.bandwidthBytesPerSiteMonthly)} a month`,
  ),
  // Folio reads no `approvalSteps` yet: every plan has approvals with one
  // step. Say `Yes` here on the day it does.
  row('Approvals with several steps', (plan) => (plan.approvalSteps ? LATER : NONE)),
]

/** The line under the comparison's heading. */
export const COMPARE_NOTE =
  'Prices are monthly. Editors include owners and admins, and viewers and clients are free. Nonprofits get a discount on every paid plan.'

export const QUESTIONS = [
  {
    body: 'No. You add a credit card when you first need one: when free AI usage runs out, when a site goes live on your own domain, or when you pass a plan’s limit.',
    name: 'Do I Need a Credit Card to Start?',
  },
  {
    body: 'Anyone who can change a site, and that includes owners and admins. Viewers and clients are free on every plan, and a client can approve changes.',
    name: 'Who Counts as an Editor?',
  },
  {
    body: 'It is priced in dollars, from one balance for every Fusion product. A plan’s included AI usage resets each month.',
    name: 'How Does AI Usage Work?',
  },
  {
    body: 'Past its monthly bandwidth, a site on the Free plan stays open for 7 more days, or until it has served 30\u00a0GB. On a paid plan it closes at its limit. A closed site shows a temporarily unavailable page until the 1st, and the studio keeps working. Past its pages or media, a site takes no more until you change plans.',
    name: 'What Happens at a Limit?',
  },
  {
    body: 'Nonprofits get a discount on every paid plan. Contact us to set it up.',
    name: 'Do Nonprofits Get a Discount?',
  },
]

export const SIGN_UP = {
  action: 'Join the Waitlist',
  body: 'New workspaces open a few at a time. Join the waitlist, and we email you when yours is ready.',
  title: 'Start at app.fusion.dev',
}

/** A product's own name and state, from the products registry. */
const named = (href: string) => {
  const product = PRODUCTS.find((entry) => entry.href === href)
  return {
    name: product?.name ?? '',
    state: (product?.state ?? 'Coming Soon') as ProductState,
    stateNote: product?.stateNote,
  }
}

/** The Folio section's heading, state and line. */
export const FOLIO_PLANS = {
  ...named('/folio'),
  lede: 'Each plan includes AI usage, which every Fusion product spends from. Paid plans come later.',
}

/**
 * The other products, each with what it costs today and nothing more.
 *
 * **Only the owner's recorded decisions**: Hartley is free at launch, and Pro
 * at $20 a month waits for hosted Hartley (launch plan D5); Helix is free under
 * MIT; Maps is free during its beta, its price set later; Cortex's local
 * memory is free, and Cortex for Teams is free during its beta, which
 * opened by invitation on December 13, 2026, with per-person pricing set
 * before it ends (the owner, December 13, 2026). No other price or date is given.
 */
export interface ProductOffer {
  action: { href: string; label: string }
  href: string
  /** What it costs today, at the size of a plan's price. */
  price: string
  /** One line under the price: the terms the price holds on. */
  terms: string
  /**
   * A paid part with a state of its own, with what it costs: Coming Soon where
   * it is not open yet, Beta where it is open and not finished. Its name links
   * to its page where it has one.
   */
  later?: { href?: string; label: string; state: 'Beta' | 'Coming Soon'; value: string }
  name: string
  state: ProductState
}

export const OFFERS: ProductOffer[] = [
  {
    ...named('/hartley'),
    action: { href: JOIN, label: 'Join the Alpha' },
    href: '/hartley',
    later: {
      label: 'Hartley Pro',
      state: 'Coming Soon',
      value: '$20 a month, with hosted Hartley',
    },
    price: 'Free',
    terms: 'During the alpha, on macOS',
  },
  {
    ...named('/helix'),
    action: { href: '/design/docs/installation', label: 'Install Helix' },
    href: '/helix',
    price: 'Free',
    terms: 'Open source, under the MIT license',
  },
  {
    ...named('/maps'),
    action: { href: '/maps', label: 'Read About Maps' },
    href: '/maps',
    price: 'Free',
    terms: 'During the beta, tiles included',
  },
  {
    ...named('/cortex'),
    action: { href: '/cortex', label: 'Read About Cortex' },
    href: '/cortex',
    later: {
      href: '/cortex/teams',
      label: 'Cortex for Teams',
      state: 'Beta',
      value: 'Free during its invitation-only beta. Per-person pricing comes before the beta ends.',
    },
    price: 'Free',
    terms: 'Local memory',
  },
]

export const PRICING: PageCopy = {
  blocks: [
    {
      body: [FOLIO_PLANS.lede],
      items: PLANS.map((plan) => ({
        body: `${plan.price}${plan.per ? ` ${plan.per}` : ''}. ${plan.about} ${[...plan.points, ...(plan.note ? [plan.note] : [])].join('. ')}.`,
        name: plan.name,
      })),
      title: 'Folio',
    },
    ...OFFERS.map((offer) => ({
      items: [
        { body: `${offer.price}. ${offer.terms}.`, name: offer.name },
        ...(offer.later
          ? [
              {
                body: `${offer.later.value.replace(/\.$/, '')}.${offer.later.state === 'Coming Soon' ? ' Coming soon.' : ''}`,
                name: offer.later.label,
              },
            ]
          : []),
      ],
      title: offer.state === 'Released' ? offer.name : `${offer.name}, ${offer.state}`,
    })),
    {
      items: CONTACT_PLANS.map((plan) => ({ body: `${plan.about} Contact us.`, name: plan.name })),
      title: 'For Agencies and Larger Teams',
    },
    {
      body: [COMPARE_NOTE],
      items: LIMITS.map((limit) => ({
        body: limit.values.map((value, index) => `${PLANS[index]?.name}: ${value}`).join('. '),
        name: limit.name,
      })),
      title: 'Compare Every Folio Limit',
    },
    { items: QUESTIONS, title: 'Questions' },
    { body: [`${SIGN_UP.body} ${APP}`], title: SIGN_UP.title },
  ],
  lede: 'Every product starts free. Folio’s paid plans are for each workspace.',
  source: 'pricing.json, the price table the page also renders from',
  title: 'Pricing',
}
