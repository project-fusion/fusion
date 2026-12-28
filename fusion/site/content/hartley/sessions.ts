/*
 * Two short sessions the site draws from parts instead of a picture: a request
 * on the home page, and an approval on Hartley's.
 *
 * **Written, with no model behind them, and as Hartley would show and record
 * them.** The tools carry the names the app gives them (`Read`, `Edit`,
 * `Shell`), and the question and its answers are the app's own words. A shell
 * command waits for the person in Ask when commands may reach the network.
 */

/** One call an agent made. */
export interface Step {
  /** What the call gave back, in a few words. */
  note?: string
  /** False for a call the person turned away. */
  ran?: boolean
  /** What it acted on: a file or a command. */
  target: string
  tool: string
}

/** The app's words for a call that waits. */
export const APPROVAL = {
  allow: 'Allow once',
  question: 'Allow the tool call?',
  refuse: 'Do not run the call',
} as const

/** The request the home page follows through the three products. */
export const REFUNDS = {
  asked: 'Add a refunds table to the orders page.',
  steps: [
    { target: 'orders.tsx', tool: 'Read' },
    { target: 'refunds.tsx', tool: 'Edit' },
  ],
  waits: 'bun test',
} as const satisfies { asked: string; steps: readonly Step[]; waits: string }

/**
 * What Cortex holds of that request once the person allowed the command.
 *
 * **The kinds are Trace's own** (`NodeKind` in `cortex/trace/src/lib.rs`), and
 * what each step becomes is what Hartley writes: the request a task, each call
 * a tool call, a file it changed an edit, and the reply an output. The write
 * itself is a tool call too, and the edit derives from it, so the edit stands
 * for both here.
 */
export const REFUNDS_RECORD = [
  { kind: 'Task', says: 'Add a refunds table to the orders page.' },
  { kind: 'Tool call', says: 'Read orders.tsx' },
  { kind: 'Edit', says: 'refunds.tsx' },
  { kind: 'Tool call', says: 'Shell bun test' },
  { kind: 'Output', says: 'The orders page has a refunds table.' },
] as const

/** The release a visitor answers for. */
export const RELEASE = {
  asked: 'Publish the 2.4 release once the tests pass.',
  command: 'gh release create v2.4.0 --notes-file CHANGELOG.md',
  mode: 'Ask',
  said: 'The tests pass, and the notes are ready. Publishing makes the release public, so I need your answer first.',
  steps: [
    { note: '212 passed', target: 'bun test', tool: 'Shell' },
    { target: 'CHANGELOG.md', tool: 'Read' },
  ],
  title: 'Prepare the 2.4 release',
} as const satisfies { steps: readonly Step[] } & Record<string, unknown>

/** Each answer, with the step it leaves and what Hartley says after it. */
export const RELEASE_ENDINGS = {
  allowed: {
    said: 'Version 2.4.0 is published. The record holds the command and your approval.',
    step: { target: 'gh release create v2.4.0', tool: 'Shell' },
  },
  refused: {
    said: 'Nothing was published. The notes stay in CHANGELOG.md.',
    step: { note: 'Not run', ran: false, target: 'gh release create v2.4.0', tool: 'Shell' },
  },
} as const satisfies Record<string, { said: string; step: Step }>
