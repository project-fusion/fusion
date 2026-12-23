import { FOLIO_HERO } from '@/content/folio/folio'
import { shareCard } from '@/utils/share-card/share-card'

/** The picture a shared link to Folio shows, in the words of the page's hero. */
const TITLE = `Folio: ${FOLIO_HERO.title} ${FOLIO_HERO.accent}`

export const alt = TITLE
export const size = { height: 630, width: 1200 }
export const contentType = 'image/png'

export default function Image() {
  return shareCard(TITLE, FOLIO_HERO.lede)
}
