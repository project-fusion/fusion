import { PRICING } from '@/content/pricing/pricing'
import { shareCard } from '@/utils/share-card/share-card'

/** The picture a shared link to Pricing shows, in the words of the page's hero. */
const TITLE = `Fusion ${PRICING.title}`

export const alt = TITLE
export const size = { height: 630, width: 1200 }
export const contentType = 'image/png'

export default function Image() {
  return shareCard(TITLE, PRICING.lede)
}
