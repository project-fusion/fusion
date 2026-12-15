import type { CSSProperties, ReactNode } from 'react'

/**
 * A pane, and the bar across its top: a title at the start, two square
 * controls at the end, and a hairline where the bar ends and the pane begins.
 *
 * **Narrower than App Header's card, and over a pane**, which is the whole
 * difference between the two: App Header spans a page, and a pane bar sits
 * on one pane of several, with the pane's first lines under it.
 */
export const paneBarArt: ReactNode = (
  <>
    <rect className="artSurface" height="112" rx="8" width="176" x="72" y="44" />
    <rect className="artRule" height="1" width="176" x="72" y="80" />
    <g className="artMotion artRow" style={{ '--art-i': 0 } as CSSProperties}>
      <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="48" x="88" y="58" />
    </g>
    <g className="artMotion artRow" style={{ '--art-i': 1 } as CSSProperties}>
      <rect className="artSunken" height="16" rx="4" width="16" x="200" y="54" />
      <rect className="artSunken" height="16" rx="4" width="16" x="222" y="54" />
    </g>
    <rect className="artInk" fillOpacity="0.12" height="6" rx="3" width="120" x="88" y="100" />
    <rect className="artInk" fillOpacity="0.12" height="6" rx="3" width="96" x="88" y="116" />
  </>
)
