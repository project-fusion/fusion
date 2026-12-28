/*
 * The home page's section on the three products together: one request, and
 * what each of them does with it. The session itself is
 * `content/hartley/sessions.ts`.
 */

export const REQUEST = {
  lede: 'Hartley does the work, Helix draws the screen, and Cortex keeps the record.',
  title: 'One Request, Start to Finish',
} as const

/** The three parts, in the order the request reaches them. */
export const PARTS = {
  cortex: { href: '/cortex', link: 'Explore Cortex', title: 'Cortex Keeps the Record' },
  hartley: { href: '/hartley', link: 'Explore Hartley', title: 'Hartley Does the Work' },
  helix: { href: '/helix', link: 'Explore Helix', title: 'Helix Draws the Screen' },
} as const

/** The table's name, and the check that ran over it. */
export const SCREEN = {
  check: 'helix scan',
  found: 'found no errors',
  title: 'Refunds',
} as const

/** The rows of the table the request asked for. */
export const REFUND_ROWS = [
  { amount: '$42.00', order: '1048', sent: true },
  { amount: '$18.50', order: '1051', sent: false },
  { amount: '$120.00', order: '1057', sent: true },
] as const
