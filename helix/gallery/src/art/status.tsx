import type { CSSProperties, ReactNode } from 'react'

/**
 * Three states in a list, each a dot and a word: one filled, one a ring for a
 * state that has not begun, and one quiet.
 *
 * The dots are the only marks at full weight, since the dot is what the eye
 * runs down a list for.
 */
export const statusArt: ReactNode = (
  <>
    <g className="artMotion artRow" style={{ '--art-i': 0 } as CSSProperties}>
      <circle className="artSolid" cx="116" cy="68" r="7" />
      <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="72" x="136" y="64" />
    </g>
    <g className="artMotion artRow" style={{ '--art-i': 1 } as CSSProperties}>
      <circle className="artSolid" cx="116" cy="100" r="7" />
      <circle className="artPage" cx="116" cy="100" r="4" />
      <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="56" x="136" y="96" />
    </g>
    <g className="artMotion artRow" style={{ '--art-i': 2 } as CSSProperties}>
      <circle className="artInk" cx="116" cy="132" fillOpacity="0.28" r="7" />
      <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="64" x="136" y="128" />
    </g>
  </>
)
