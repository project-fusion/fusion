import { ImageResponse } from 'next/og'
import { MARK } from '@/utils/brand-mark/brand-mark'
import { SITE_CARD_ALT, SITE_CARD_LINE, SITE_CARD_TITLE } from '@/utils/metadata/metadata'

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
  return new ImageResponse(
    <div
      style={{
        background: '#000000',
        color: '#f7f8f8',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        justifyContent: 'space-between',
        padding: 80,
        width: '100%',
      }}
    >
      <div
        style={{ alignItems: 'center', display: 'flex', fontSize: 40, fontWeight: 500, gap: 16 }}
      >
        {/* biome-ignore lint/performance/noImgElement: this draws in Satori, where next/image does not exist */}
        <img alt="" height={52} src={MARK} width={52} />
        Fusion
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ fontSize: 72, lineHeight: 1.05 }}>{SITE_CARD_TITLE}</div>
        <div style={{ color: '#9aa4b2', fontSize: 32 }}>{SITE_CARD_LINE}</div>
      </div>
    </div>,
    size,
  )
}
