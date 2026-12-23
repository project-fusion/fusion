import type { PageCopy } from '@/content/copy/copy'
import { EMAIL, MAILTO } from '@/utils/site/site'

/*
 * The Hartley page, as data: the words the page lays out and its `.md`
 * renders, and the pictures beside them.
 *
 * **Every claim here is something Hartley does today**, checked against
 * `hartley/CONVENTIONS.md`, `hartley/THREATS.md`, and the desktop app: the model catalog and the
 * settings' own models, the subscription agents in the model picker, the
 * trace every step is written to, the search over it, `session_search` and
 * `session_read`, voice mode, the sandbox, Ask's hold on a call that cannot
 * be undone, the fetch tool (on by default, asking before each new host),
 * chats in a folder of their own, and plugins that run under their grant.
 *
 * **A subscription's agent is its maker's own, and the page says so.** Claude
 * Code, Codex, and Gemini CLI run unmodified, as the person and outside the
 * sandbox, and their sessions are recorded from what they send back
 * (`THREATS.md`). Google AI Pro and Ultra work only through Antigravity, which
 * is off by default for Google's terms, so the page names Gemini Code Assist.
 *
 * **An agent, never a coding agent.** It works in any folder, documents and
 * data as well as code, so one picture may show code work and the words do
 * not narrow it to that.
 */

/** A picture of the app, written by `scripts/capture-hartley.mjs`. */
export interface Shot {
  /** What the picture shows, for a reader who cannot see it. */
  alt: string
  /** Its pixels, which the layout reads as its shape. */
  height: number
  /** Its name under `public/media/hartley`, before `-light` or `-dark`. */
  name: string
  width: number
}

/** One of the three things the page argues, with the pictures that show it. */
export interface Proof {
  /** The paragraph under the heading in its own section. */
  body: string
  /** The short line in the row of three. */
  claim: string
  /** The anchor its section takes. */
  id: string
  /** The small line above the heading. */
  name: string
  shots: readonly Shot[]
  /** The section's heading. */
  title: string
}

/**
 * Where "Join the Alpha" goes: the contact address, with a subject that says
 * what the message is for. The contact page takes no topic, and the app's
 * updates are not signed yet, so there is nothing to download.
 */
export const JOIN = `${MAILTO}?subject=${encodeURIComponent('Hartley alpha')}`

/** The conversation the hero shows: a task, its steps, and the reply. */
export const CONVERSATION: Shot = {
  alt: 'A session in the Hartley desktop app. The person asks why the cart total is wrong when a discount code is applied twice. Hartley searches the code, reads src/cart/total.ts, edits it and its test, and replies with the cause and the fix.',
  height: 1400,
  name: 'conversation',
  width: 2240,
}

export const PROOFS: readonly Proof[] = [
  {
    body: 'Use an API key, a model on your computer, or your subscription to Claude, ChatGPT, or Gemini Code Assist.',
    claim: 'An API key, a local model, or your subscription.',
    id: 'models',
    name: 'Any model',
    shots: [
      {
        alt: 'The model picker in Hartley, open over a session. It lists Auto, Anthropic, Gemini 2.5 Pro, gpt-oss 20B, Qwen3 Coder 30B, and Your subscriptions, with sliders for effort and context.',
        height: 908,
        name: 'models',
        width: 1440,
      },
    ],
    title: 'Any Model, Local or Hosted',
  },
  {
    body: 'Cortex keeps each model call, tool call, and edit Hartley makes. For an agent you connect with a subscription, it keeps your messages, the agent’s tool calls, and its answers. Search opens the step that matched.',
    claim: 'What it said and did, kept in Cortex and searchable.',
    id: 'record',
    name: 'A record you can search',
    shots: [
      {
        alt: 'Search in Hartley. The word discount finds nine matches in the session Discount applied twice, among them the output of a tool, the session’s title, and a tool call.',
        height: 564,
        name: 'search',
        width: 1280,
      },
    ],
    title: 'Every Message and Tool Call, Searchable',
  },
  {
    body: 'Talk to Hartley and hear its replies. In Ask, a call that cannot be undone waits for you. Commands Hartley runs in its shell are sandboxed. An agent you connect with a subscription runs outside the sandbox, with your own access to your files and accounts.',
    claim: 'Voice, approvals, and a sandbox.',
    id: 'control',
    name: 'Voice and approvals',
    shots: [
      {
        alt: 'Voice mode in Hartley. Under the last reply, the voice panel says Catching that and shows the words as they are recognized: Run the cart tests and tell me whether they pass.',
        height: 802,
        name: 'voice',
        width: 1440,
      },
      {
        alt: 'An approval in Hartley. A shell command that creates a GitHub release waits under the question Allow the tool call, with the buttons Allow once, Allow shell for the session, and Do not run the call.',
        height: 1015,
        name: 'approval',
        width: 1440,
      },
    ],
    title: 'Voice, Approvals, and a Sandbox',
  },
]

/** The hero, as the page and its `.md` both say it. */
export const HARTLEY_HERO = {
  accent: 'shows its work.',
  /* True of every agent it runs: for one connected with a subscription, Cortex
     keeps the messages, the tool calls, and the answers. */
  lede: 'Use any model. Search what it said and did.',
  /** The line under the actions. */
  note: 'For macOS.',
  title: 'The agent that',
}

/** What it does, under the heading of the row of three. */
export const HARTLEY_DOES =
  'Hartley answers, researches, and works in your files, by text or voice.'

/** The home page's band, which `/index.md` renders too. */
export const HARTLEY_BAND = {
  lede: HARTLEY_HERO.lede,
  proofs: PROOFS.map((proof) => ({ body: proof.claim, name: proof.name })),
  title: 'The Agent That Shows Its Work',
}

/** The close: how to take part while there is nothing to download. */
export const ALPHA = {
  lede: 'Send us an email to join.',
  title: 'Hartley Is in Alpha on macOS',
}

export const HARTLEY: PageCopy = {
  blocks: [
    {
      body: [HARTLEY_DOES],
      items: PROOFS.map((proof) => ({ body: proof.claim, name: proof.name })),
      title: 'What Hartley Does',
    },
    ...PROOFS.map((proof) => ({ body: [proof.body], kicker: proof.name, title: proof.title })),
    { body: [`${ALPHA.lede} The address is ${EMAIL}.`], title: ALPHA.title },
  ],
  lede: HARTLEY_HERO.lede,
  source: 'content/hartley/hartley.ts, which the page also renders from',
  title: 'Hartley',
}
