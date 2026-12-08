import type { Metadata } from 'next'
import { HERO } from '@/content/landing/helix-landing'
import { absolute, SITE } from '@/utils/site/site'

/**
 * One shape for a page's title, its description, and everything that follows.
 */
export interface PageMeta {
  /** What the page is about, in one sentence. Used as the description and the card's. */
  description: string
  /**
   * The card's image, absolute or rooted, or `false` to stand aside.
   *
   * **`false` is for a route that ships an `opengraph-image` file**, and it
   * exists because setting `images` at all is what silences that file: Next
   * fills the block in from the convention only when nothing else has. Naming
   * the file's own URL instead does not work and looks like it does. Next
   * appends a content hash to an image route, so the built path is
   * `/design/components/[family]/opengraph-image-1czn6t`, and a hand-written
   * `/design/components/accordion/opengraph-image` is a 404 that no page renders
   * and no test visits.
   */
  image?: string | false
  /** The canonical path, leading slash, no origin. */
  path: string
  /** The page's own title, without the site suffix the template adds. */
  title: string
  /**
   * `article` for a piece of writing with a date, `website` for everything else.
   *
   * The default is `website` because most of this site is pages rather than
   * posts, and calling a component reference an article would be a claim about
   * authorship that nothing here makes.
   */
  type?: 'article' | 'website'
}

/** The card every page falls back to. */
export const SITE_CARD = '/opengraph-image'

/** The site card's headline and the line under it: the landing page's hero. */
export const SITE_CARD_TITLE = `${HERO.title} ${HERO.accent}`
export const SITE_CARD_LINE = HERO.lede

/** What the site card shows, for a reader who cannot see it. */
export const SITE_CARD_ALT = `Fusion: ${SITE_CARD_TITLE}`

/**
 * The site card as an `images` entry, with its size and its alternative text,
 * which a link preview reads before it fetches the picture.
 */
const siteCard = (url: string) =>
  url === SITE_CARD ? { alt: SITE_CARD_ALT, height: 630, url, width: 1200 } : { url }

/** A page's metadata, from the two facts only that page knows. */
export const pageMetadata = ({
  description,
  image = SITE_CARD,
  path,
  title,
  type = 'website',
}: PageMeta): Metadata => {
  const url = absolute(path)
  /* Omitted entirely rather than set to something empty, which is the whole
     mechanism: an `images` key that is present, whatever it holds, is Next's
     signal that this page has already decided, and the `opengraph-image` file
     beside the route is never consulted. */
  const images = image === false ? {} : { images: [siteCard(image)] }
  return {
    alternates: { canonical: url },
    description,
    openGraph: { description, ...images, siteName: 'Fusion', title, type, url },
    title,
    twitter: { card: 'summary_large_image', description, ...images, title },
  }
}

/** The origin, for anything that needs it as a `URL` rather than a string. */
export const siteUrl = new URL(SITE)
