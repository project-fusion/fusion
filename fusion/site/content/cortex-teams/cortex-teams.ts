import type { PageCopy } from '@/content/copy/copy'
import type { Proof } from '@/content/hartley/hartley'

/*
 * The Cortex for Teams page, as data: the words the page lays out and its
 * `.md` renders. It is the hosted version of Cortex, on a page under Cortex
 * (the owner, December 22, 2026).
 *
 * **Every claim here holds in every case**, checked against `cortex/server`
 * and `cortex/cli`. A person approves each shared note. A source, such as an
 * organization's merged pull requests, is approved once, and its items then
 * enter without an approval each (`sources.rs`), so the page names both.
 */

/** The page's one ask, while the beta is by invitation. */
export const INVITATION = { href: '/contact', label: 'Ask for an Invitation' }

/** What the page is, for its metadata, search and the route list. */
export const CORTEX_TEAMS_SUMMARY =
  'The hosted version of Cortex: shared memory for your team and its agents.'

/** The hero, as the page and its `.md` both say it. */
export const CORTEX_TEAMS_HERO = {
  accent: 'for your team and its agents.',
  lede: 'Your organization’s facts in one place, each with its source.',
  note: 'In beta, by invitation. Free during the beta, then priced per person.',
  title: 'Shared memory',
}

export const CORTEX_TEAMS_CLAIMS: readonly Proof[] = [
  {
    body: '',
    claim: 'A person approves each note, or the source it comes from.',
    id: 'approval',
    name: 'Approval',
    shots: [],
    title: 'Approval',
  },
  {
    body: '',
    claim: 'Each fact comes with its source.',
    id: 'sources',
    name: 'Sources',
    shots: [],
    title: 'Sources',
  },
  {
    body: '',
    claim: 'Agents recall facts and suggest notes for a person to approve.',
    id: 'agents',
    name: 'Agents',
    shots: [],
    title: 'Agents',
  },
]

/** The heading over the three claims. */
export const CORTEX_TEAMS_CLAIMS_TITLE = 'People Decide What Is Kept'

/** The three commands that connect an agent, as `/cortex/docs/team-memory` gives them. */
export const CORTEX_TEAMS_SETUP = {
  code: 'npm i -g @fusion.dev/cortex-cli\ncortex login\nclaude mcp add cortex -- cortex mcp',
  label: 'Terminal',
  lede: 'Once your organization has Cortex for Teams, sign in from the terminal and add it to Claude Code, Cursor, or another agent that supports MCP.',
  name: 'Setup',
  title: 'Connect Your Agent',
}

/** The close: where to start. */
export const CORTEX_TEAMS_CLOSE = {
  lede: 'Tell us who will use it. We turn it on for your organization.',
  title: 'Start with One Team',
}

export const CORTEX_TEAMS_PAGE: PageCopy = {
  blocks: [
    {
      items: CORTEX_TEAMS_CLAIMS.map(({ claim, name }) => ({ body: claim, name })),
      title: CORTEX_TEAMS_CLAIMS_TITLE,
    },
    {
      body: [
        CORTEX_TEAMS_SETUP.lede,
        `\`\`\`sh\n${CORTEX_TEAMS_SETUP.code}\n\`\`\``,
        'The guide is at https://fusion.dev/cortex/docs/team-memory.',
      ],
      kicker: CORTEX_TEAMS_SETUP.name,
      title: CORTEX_TEAMS_SETUP.title,
    },
    {
      body: [`${CORTEX_TEAMS_HERO.note} ${CORTEX_TEAMS_CLOSE.lede}`],
      title: CORTEX_TEAMS_CLOSE.title,
    },
  ],
  lede: CORTEX_TEAMS_HERO.lede,
  source: 'content/cortex-teams/cortex-teams.ts, which the page also renders from',
  title: 'Cortex for Teams',
}
