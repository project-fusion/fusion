import type { PageCopy } from '@/content/copy/copy'
import type { Proof, Shot } from '@/content/hartley/hartley'
import { APP } from '@/utils/site/site'

/*
 * The Folio page, as data: the words the page lays out and its `.md`
 * renders, and the pictures beside them.
 *
 * **The pictures are an invented studio's, and never a client's.** They are
 * the app's own screens over sample content for Sedge Row Studio, two
 * architects: Home in the hero, a service's form for the content claim, and a
 * page with a draft for the changes claim. Every action
 * goes to app.fusion.dev, the one app (launch plan D8).
 */

/** The page's one ask, while new workspaces wait for a place. */
export const START = { href: APP, label: 'Join the Waitlist' }

/** Home, which the hero shows: the live site, what waits on you, and the latest changes. */
export const HOME: Shot = {
  alt: 'Home in Folio for an architecture studio: a card with the live site, a page waiting for review, the recent changes, and the site’s health, which says everything is working.',
  height: 1400,
  name: 'home',
  width: 2240,
}

export const PROOFS: readonly Proof[] = [
  {
    body: 'Each kind of content has its own list and its own form: people, questions, services, and pages.',
    claim: 'A list and a form for each kind of content.',
    id: 'content',
    name: 'Content',
    shots: [
      {
        alt: 'The form for a service in Folio, with its name, page address, summary, price, photo, and body. The sidebar lists the site’s content: Announcements, Pages, People, Questions, Services, and Site Details.',
        height: 1400,
        name: 'form',
        width: 2240,
      },
    ],
    title: 'Edit Your Content in Forms',
  },
  {
    body: 'A change waits as a draft until someone publishes it. Folio keeps who published what, and when.',
    claim: 'Drafts, and a record of what was published.',
    id: 'changes',
    name: 'Changes',
    shots: [
      {
        alt: 'A studio’s home page open in Folio, marked Draft, with Before and After above it, Page Settings beside it, and a Publish button.',
        height: 1400,
        name: 'pages',
        width: 2240,
      },
    ],
    title: 'Publish When It Is Ready',
  },
]

/** The hero, as the page and its `.md` both say it. */
export const FOLIO_HERO = {
  accent: 'for your website.',
  lede: 'Edit your site in forms, publish when it is ready, and see every change.',
  /** The line under the actions. */
  note: 'Invitation-only from mid-January.',
  title: 'A smart, easy CMS',
}

/** Folio's docs, beside the action in the closing card. */
export const FOLIO_MORE = { href: '/folio/docs', label: 'Folio Docs' }

/** The home page's band. */
export const FOLIO_BAND = {
  lede: 'Edit your site in forms, and publish when it is ready.',
  title: 'A Smart, Easy CMS for Your Website',
}

/** The close: where to start. */
export const FOLIO_CLOSE = {
  lede: 'New workspaces open a few at a time. Join the waitlist, and we email you when yours is ready.',
  title: 'Start at app.fusion.dev',
}

export const FOLIO_PAGE: PageCopy = {
  blocks: [
    {
      items: PROOFS.map((proof) => ({ body: proof.claim, name: proof.name })),
      title: 'What Folio Does',
    },
    ...PROOFS.map((proof) => ({ body: [proof.body], kicker: proof.name, title: proof.title })),
    { body: [`${FOLIO_CLOSE.lede} ${APP}`], title: FOLIO_CLOSE.title },
  ],
  lede: FOLIO_HERO.lede,
  source: 'content/folio/folio.ts, which the page also renders from',
  title: 'Folio',
}
