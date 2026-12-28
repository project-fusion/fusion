/**
 * Draft C's copy, as data.
 *
 * **Helix first, and services as the way you get it.** Leading with the company,
 * and listing substrates and offers as peers, asks a reader to care about Fusion
 * before they have been told what Fusion has. Nearly everything here is about
 * the design system, and the engagements are framed as how it arrives rather
 * than as a separate menu.
 *
 * **The shape is borrowed and the voice is not.** Supernova opens on the
 * reader's problem, answers it with three mechanisms, then names capabilities
 * one at a time with proof under each. That structure works because it earns
 * each claim before making the next. What is not borrowed is the register: no
 * superlatives, no "powerful", no "seamless", and every number here is one the
 * build produces.
 */

import type { CopyItem } from '@/content/copy/copy'

/** One capability, stated the way the feature blocks state them. */
export interface Capability {
  /** A fact a reader can check, for the card and the band under it. */
  bullets: readonly string[]
  claim: string
  /** The short name in the eyebrow above the claim. */
  name: string
}

export const HERO = {
  /**
   * The phrase the heading turns over to the brand.
   *
   * **Split from the title rather than marked up inside it**, because the title
   * is also the page's `<title>` and its share text, where a `<span>` is not a
   * thing. Two fields keep one sentence in one place and let the page decide
   * which half is painted.
   */
  accent: 'Software with AI Agents',
  /** The longer form, for a search result and a link preview. */
  description:
    'Folio is a CMS for websites, Helix gives your agents one design system, Cortex gives them memory, and our engineers build with you.',
  install: 'bun add @fusion.dev/helix',
  /**
   * **One sentence, because the hero already says enough.** `Ship faster` is the
   * outcome and `because the system does the checking` is the mechanism, which
   * is the only honest way to promise speed: nothing here makes a person type
   * faster, it removes a review step they were doing by hand.
   *
   * The other claims are not wrong here, they are early: the bands below
   * evidence each one at the point a reader is asking for it, and `description`
   * still hands all three to a search result. What is left is the whole of what
   * someone needs before the buttons under it.
   *
   * **And no number in it.** A count in the hero is a fact with an owner, wrong
   * the day a component is added, and nothing checks it. The band below prints
   * the count from the built packages, where it is generated and cannot drift.
   */
  lede: 'Ship faster because the system does the checking.',
  /**
   * What Fusion is for, in words a stranger can read. Reads as one sentence with
   * `accent`.
   */
  title: 'The Foundation for Building',
  /**
   * What the package actually is, for a reader deciding whether it can be used
   * at all.
   *
   * **The framework question is the first one an engineer asks.** Everything
   * else in the hero is about what the system does; none of it says what you
   * install or whether it fits what you already have. Custom elements are the
   * answer to both, and Lit is the honest footnote: it is what they are built
   * with, and it is 5KB the consumer is also taking.
   */
  works: 'Works in React, Angular, Vue, Svelte, or no framework.',
} as const

/**
 * The problem, before the answer: AI writes screens quickly, and each agent makes
 * its own choices.
 */
export const PROBLEM = {
  /**
   * The cost of a first screen, a second brand, and a migration fell with AI, so
   * the section starts from what is left: agents that disagree with each other.
   * The title names only that, in five words; how fast AI writes a screen went,
   * the heading being "way too long" with it (the owner, December 14, 2026).
   * The lede names Helix, because the four cards under it start from that
   * subject.
   */
  lede: 'Helix gives every agent the same components and checks what each one writes.',
  title: 'Every Agent Writes a Different Screen',
} as const

/**
 * The four jobs Helix does for you, each with a fact you can check. The
 * fourth, agents, is the one you can verify by fetching a URL.
 */
export const MECHANISMS: readonly Capability[] = [
  {
    bullets: ['One theme sets the color, spacing, and corners of every component'],
    claim: 'Give Every Screen the Same Look',
    name: 'Theming',
  },
  {
    bullets: ['Custom elements that run in any framework, or in none'],
    claim: 'Use One System in Every Framework',
    name: 'Components',
  },
  {
    bullets: ['Contrast is measured on every release'],
    claim: 'Catch What an Agent Gets Wrong',
    name: 'Checks',
  },
  {
    /* Both are live URLs on this site rather than a roadmap. The manifest is
       what the reference and the typings are generated from, so an agent reading
       it is reading the same source the documentation was built from rather than
       a description of it. The CLI serves the same derivation over MCP and is
       deliberately not cited here: it does not publish yet. */
    bullets: ['Every tag, property, and event in one manifest at a URL'],
    claim: 'Give AI Agents the Reference You Read',
    name: 'Agents',
  },
]

export const DELIVERY = {
  lede: 'Every service runs two days a week, alongside your team.',
  /**
   * **What you buy, in words a stranger can read.** It said "One to eight
   * weeks", strung together from the services' own durations, which read as a
   * limit we do not have: an engagement runs as long as the work does. The lede
   * keeps the one fixed term, two days a week.
   */
  title: 'Hire Our Engineers',
} as const

/**
 * What working with us is like, in two lines under the services.
 *
 * **Two, where the band had four.** "The system is already built" and "The work
 * takes weeks" restated the services above them, which already say what the
 * work starts from and how long it runs. These two say what the services
 * cannot: who owns the result, and that we say what is unfinished. They sat in
 * a band of their own, "We build in your codebase", until it merged into the
 * services band.
 *
 * Typed here and imported by the Markdown mirror, so the page and the document
 * version of it cannot drift.
 */
export const ENGAGEMENT: readonly CopyItem[] = [
  {
    body: 'The work lands in your repository under your license.',
    name: 'You keep all of it',
  },
  {
    body: 'Every product shows whether it ships, is underway, or is planned.',
    name: 'We tell you what is not done',
  },
]
