import { HARTLEY_HERO } from '@/content/hartley/hartley'
import { shareCard } from '@/utils/share-card/share-card'

/** The picture a shared link to Hartley shows, in the words of the page's hero. */
const TITLE = `Hartley: ${HARTLEY_HERO.title} ${HARTLEY_HERO.accent}`

export const alt = TITLE
export const size = { height: 630, width: 1200 }
export const contentType = 'image/png'

export default function Image() {
  return shareCard(TITLE, HARTLEY_HERO.lede)
}
