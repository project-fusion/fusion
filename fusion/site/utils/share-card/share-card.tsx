import { ImageResponse } from 'next/og'
import { MARK } from '@/utils/brand-mark/brand-mark'

/** The size every share picture is drawn at. */
export const SHARE_CARD_SIZE = { height: 630, width: 1200 }

/**
 * A page's picture for a shared link: the Fusion mark, a title, and a line.
 * The words are the page's own, passed in from its copy module.
 */
export function shareCard(title: string, line: string) {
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
        <div style={{ fontSize: 72, lineHeight: 1.05 }}>{title}</div>
        <div style={{ color: '#9aa4b2', fontSize: 32 }}>{line}</div>
      </div>
    </div>,
    SHARE_CARD_SIZE,
  )
}
