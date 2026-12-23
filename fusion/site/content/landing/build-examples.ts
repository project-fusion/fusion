import type { HelixGraph } from '@fusion.dev/helix'
import type { RadialSource } from '@fusion.dev/helix-graph/radial'

/** One note, as the frame takes it. */
export type GraphNode = HelixGraph['nodes'][number]

/**
 * The home page's section on building with Helix and Cortex: its words, and
 * the made-up company its two charts draw. No one here is a real person.
 */
export const BUILD = {
  lede: 'Helix draws the interface. Cortex keeps what your AI systems know and where they learned it.',
  title: 'Build Your Product on Helix and Cortex',
} as const

/** The three examples, in the order they are listed. */
export const EXAMPLES = [
  {
    body: 'Put your locations, routes, and live positions on a map in your product.',
    href: '/maps',
    link: 'Explore Maps',
    title: 'A Map of Your Places',
  },
  {
    body: 'Show who leads each team in a radial chart. Press a person to see what they are responsible for.',
    href: '/design/graph',
    link: 'Explore Graph',
    title: 'A Leadership Chart',
  },
  {
    body: 'Show what your AI systems remember, where each fact came from, and who can read it.',
    href: '/cortex',
    link: 'Explore Cortex',
    title: 'A Memory and Security Chart',
  },
] as const

/**
 * Each leader's name and team, and what they are responsible for. The chart
 * writes the first name and the team, so every name fits on a phone, and the
 * line under it writes the whole name.
 */
const LEADERS = [
  { duties: ['Company strategy', 'The board'], name: 'Maya Okafor', team: 'CEO' },
  {
    duties: ['Platform', 'Security', 'Mobile apps', 'Reliability'],
    name: 'Daniel Reyes',
    team: 'Engineering',
  },
  { duties: ['Hiring', 'Onboarding', 'Benefits'], name: 'Elena Rossi', team: 'People' },
  {
    duties: ['Budget', 'Payroll', 'Audits', 'Vendor contracts'],
    name: 'Grace Kim',
    team: 'Finance',
  },
  {
    duties: ['Help center', 'Service levels', 'Customer training'],
    name: 'Omar Haddad',
    team: 'Support',
  },
  {
    duties: ['Roadmap', 'Customer research', 'Design', 'Product launches'],
    name: 'Priya Nair',
    team: 'Product',
  },
  {
    duties: ['Renewals', 'Partners', 'New accounts', 'Sales training'],
    name: 'Tom Lindqvist',
    team: 'Sales',
  },
] as const

/** What the chart calls a leader. */
const called = ({ name, team }: (typeof LEADERS)[number]): string =>
  `${name.split(' ')[0]}, ${team}`

/** Who leads the company, in the middle of the leadership chart. */
export const CHIEF = called(LEADERS[0])

export const LEADERSHIP: readonly GraphNode[] = LEADERS.flatMap((leader) =>
  leader.duties.map((label) => ({
    group: called(leader),
    id: `${leader.name}: ${label}`,
    label,
  })),
)

/** The facts everyone can read, in the middle of the memory chart. */
export const EVERYONE = 'Everyone'

/** One thing the example's AI systems remember, and where they learned it. */
interface Fact {
  fact: string
  from: string
}

/** What is remembered, by who can read it. */
const REMEMBERED: Readonly<Record<string, readonly Fact[]>> = {
  Engineering: [
    { fact: 'Deploys stop on Fridays', from: 'Engineering handbook' },
    { fact: 'The mobile app supports iOS 18', from: 'Release notes' },
    { fact: 'Backups run every hour', from: 'Engineering handbook' },
  ],
  [EVERYONE]: [
    { fact: 'The fiscal year starts in February', from: 'Finance calendar' },
    { fact: 'The Denver office opens in March', from: 'All-hands notes' },
  ],
  Finance: [
    { fact: 'Travel over $2,000 needs approval', from: 'Expense policy' },
    { fact: 'Invoices are due in 30 days', from: 'Vendor contract' },
    { fact: 'The audit starts on May 4', from: 'Finance calendar' },
  ],
  People: [
    { fact: 'New hires start on Mondays', from: 'Hiring guide' },
    { fact: 'Parental leave is 16 weeks', from: 'Benefits plan' },
  ],
  Sales: [
    { fact: 'Renewals are quoted 60 days ahead', from: 'Sales playbook' },
    { fact: 'Discounts over 15% need approval', from: 'Call on December 3' },
    { fact: 'Partners get a 10% fee', from: 'Partner agreement' },
  ],
  Support: [
    { fact: 'Urgent tickets get a reply in one hour', from: 'Service agreement' },
    { fact: 'Refunds are approved by a lead', from: 'Support handbook' },
    { fact: 'Chat closes at 8 PM Central', from: 'Support handbook' },
  ],
}

export const MEMORY: readonly GraphNode[] = Object.entries(REMEMBERED).flatMap(([group, facts]) =>
  facts.map(({ fact }) => ({ group, id: fact, label: fact })),
)

/** Where each fact came from, by the fact. */
const FROM = new Map(
  Object.values(REMEMBERED).flatMap((facts) =>
    facts.map(({ fact, from }) => [fact, from] as const),
  ),
)

/** The documents and calls the facts came from, each once, with the facts it backs. */
export const SOURCES: readonly RadialSource[] = [...new Set(FROM.values())].map((label) => ({
  backs: [...FROM].filter(([, from]) => from === label).map(([fact]) => fact),
  id: `source: ${label}`,
  label,
  tone: 'accent',
}))

/** The source a fact came from, by its `id` in `SOURCES`. */
export const sourceOf = (fact: string): string | undefined =>
  FROM.has(fact) ? `source: ${FROM.get(fact)}` : undefined

/** What is said under the memory chart about a fact: where it came from, and who can read it. */
export const aboutFact = (fact: string): string | undefined => {
  const group = MEMORY.find((node) => node.id === fact)?.group
  return group === undefined
    ? undefined
    : `“${fact}” was learned from “${FROM.get(fact)}”, and ${group === EVERYONE ? 'everyone' : `only ${group}`} can read it.`
}

/** What is said under the leadership chart about a person, by what the chart calls them. */
export const aboutLeader = (group: string): string | undefined => {
  const leader = LEADERS.find((one) => called(one) === group)
  return leader
    ? `${leader.name} is responsible for ${new Intl.ListFormat('en').format(leader.duties.map((duty) => duty.charAt(0).toLowerCase() + duty.slice(1)))}.`
    : undefined
}
