import type { PageCopy } from '@/content/copy/copy'
import type { Proof, Shot } from '@/content/hartley/hartley'
import { FOLIO } from '@/utils/site/site'

/*
 * The Fusion Folio page, as data: the words the page lays out and its `.md`
 * renders, and the pictures beside them.
 *
 * **Every claim here is in a picture beside it.** The pictures are the app at
 * a pull request's preview, signed in as the preview robot (products,
 * `workbench/README.md`, "Pictures of a preview"), on Camp Hollymont's
 * workspace: Home, Changes, and one of its collections. "Fusion Folio" until
 * the trademark search clears the bare name (launch plan D12), and every
 * action goes to folio.fusion.dev (D8).
 */

/** The page's one ask, while new workspaces wait for a place. */
export const START = { href: FOLIO, label: 'Join the Waitlist' }

/** Home, which the hero shows: the live site, what waits on you, and the latest changes. */
export const HOME: Shot = {
  alt: 'Home in Fusion Folio for Camp Hollymont. A Live Site card shows a picture of hollymont.com and its last change, beside cards for what is waiting on you, the recent changes, and the site’s health.',
  height: 1400,
  name: 'home',
  width: 2240,
}

export const PROOFS: readonly Proof[] = [
  {
    body: 'Each kind of content has its own list and its own form: sessions, people, questions, and pages.',
    claim: 'A list and a form for each kind of content.',
    id: 'content',
    name: 'Content',
    shots: [
      {
        alt: 'The Sessions list in Fusion Folio, with six sessions such as Classic session and Starter session, who each is for, and that each is published. The sidebar lists the site’s other content, from Alumni to Staff Roles.',
        height: 1400,
        name: 'sessions',
        width: 2240,
      },
    ],
    title: 'Edit Your Content in Forms',
  },
  {
    body: 'A change waits as a draft until someone publishes it. Changes keeps who published what, and when.',
    claim: 'Drafts, and a record of every change.',
    id: 'changes',
    name: 'Changes',
    shots: [
      {
        alt: 'Changes in Fusion Folio. No changes are open, and the changes published in the last 30 days are listed with who published each and when.',
        height: 1400,
        name: 'changes',
        width: 2240,
      },
    ],
    title: 'Publish When It Is Ready',
  },
  {
    body: 'Home shows your live site, what is waiting on you, and the latest changes.',
    claim: 'Your site, and what is waiting on you.',
    id: 'home',
    name: 'Home',
    shots: [HOME],
    title: 'Your Site at a Glance',
  },
]

/** The hero, as the page and its `.md` both say it. */
export const FOLIO_HERO = {
  accent: 'for your website.',
  /** The stage's line, beside the stage. */
  kicker: 'New workspaces open a few at a time',
  lede: 'Edit your site in forms, publish when it is ready, and see every change.',
  title: 'A smart, easy CMS',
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
