import { ImageResponse } from 'next/og'
import { MARK } from '@/utils/brand-mark/brand-mark'

/**
 * The icon a phone shows for the site on its home screen, and the square some
 * link previews take.
 *
 * The SVG icon covers browser tabs, and iOS takes no SVG for this. Drawn on the
 * card's black, square, because iOS rounds the corners itself.
 */
export const size = { height: 180, width: 180 }
export const contentType = 'image/png'

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        alignItems: 'center',
        background: '#000000',
        display: 'flex',
        height: '100%',
        justifyContent: 'center',
        width: '100%',
      }}
    >
      {/* biome-ignore lint/performance/noImgElement: this draws in Satori, where next/image does not exist */}
      <img alt="" height={120} src={MARK} width={120} />
    </div>,
    size,
  )
}
