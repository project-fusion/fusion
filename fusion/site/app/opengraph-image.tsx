import { SITE_CARD_ALT, SITE_CARD_LINE, SITE_CARD_TITLE } from '@/utils/metadata/metadata'
import { shareCard } from '@/utils/share-card/share-card'

/**
 * The card every page falls back to, drawn rather than stored.
 *
 * **Its words are the hero's**, read from the landing copy, so the card a link
 * unfurls with says what the page it opens says. Written here as literals, it
 * kept the October hero after the page moved on.
 */
export const alt = SITE_CARD_ALT
export const size = { height: 630, width: 1200 }
export const contentType = 'image/png'

export default function Image() {
  return shareCard(SITE_CARD_TITLE, SITE_CARD_LINE)
}
