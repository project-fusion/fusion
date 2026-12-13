import type { PageCopy } from '@/content/copy/copy'
import type { Proof } from '@/content/hartley/hartley'
import { FOLIO } from '@/utils/site/site'

/*
 * The Fusion Folio page, as data: the words the page lays out and its `.md`
 * renders, and the pictures beside them.
 *
 * **No pictures yet, and never a client's.** The app's pictures come from a
 * pull request's preview signed in as the preview robot (products,
 * `workbench/README.md`, "Pictures of a preview"), and only from a demo
 * workspace with sample content; a client's workspace is never shown on the
 * public site. Until the robot has one, each claim has its words alone. "Fusion Folio" until
 * the trademark search clears the bare name (launch plan D12), and every
 * action goes to folio.fusion.dev (D8).
 */

/** The page's one ask, while new workspaces wait for a place. */
export const START = { href: FOLIO, label: 'Join the Waitlist' }

export const PROOFS: readonly Proof[] = [
  {
    body: 'Each kind of content has its own list and its own form: sessions, people, questions, and pages.',
    claim: 'A list and a form for each kind of content.',
    id: 'content',
    name: 'Content',
    shots: [],
    title: 'Edit Your Content in Forms',
  },
  {
    body: 'A change waits as a draft until someone publishes it. Changes keeps who published what, and when.',
    claim: 'Drafts, and a record of every change.',
    id: 'changes',
    name: 'Changes',
    shots: [],
    title: 'Publish When It Is Ready',
  },
]

/** The hero, as the page and its `.md` both say it. */
export const FOLIO_HERO = {
  accent: 'for your website.',
  /** The stage's line, beside the stage. */
  kicker: 'Invitation-only from mid-January',
  lede: 'Edit your site in forms, publish when it is ready, and see every change.',
  title: 'A smart, easy CMS',
}

/** The home page's band. */
export const FOLIO_BAND = {
  lede: 'Edit your site in forms, and publish when it is ready.',
  title: 'A Smart, Easy CMS for Your Website',
}

/** The close: where to start. */
export const FOLIO_CLOSE = {
  lede: 'New workspaces open a few at a time. Join the waitlist, and we email you when yours is ready.',
  title: 'Start at folio.fusion.dev',
}

export const FOLIO_PAGE: PageCopy = {
  blocks: [
    {
      items: PROOFS.map((proof) => ({ body: proof.claim, name: proof.name })),
      title: 'What Fusion Folio Does',
    },
    ...PROOFS.map((proof) => ({ body: [proof.body], kicker: proof.name, title: proof.title })),
    { body: [`${FOLIO_CLOSE.lede} ${FOLIO}`], title: FOLIO_CLOSE.title },
  ],
  lede: FOLIO_HERO.lede,
  source: 'content/folio/folio.ts, which the page also renders from',
  title: 'Fusion Folio',
}
