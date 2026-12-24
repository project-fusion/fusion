import type { CSSProperties, ReactNode } from 'react'

/**
 * A line of words with one phrase struck and the phrase that took its place
 * after it, on a wash.
 *
 * The words that stayed are the faint ones, so the change is what the eye
 * lands on, and the new phrase is the darker of the two.
 */
export const textDiffArt: ReactNode = (
  <>
    <rect className="artInk" fillOpacity="0.2" height="8" rx="4" width="72" x="48" y="72" />
    <g className="artMotion artRow" style={{ '--art-i': 0 } as CSSProperties}>
      <rect className="artInk" fillOpacity="0.28" height="8" rx="4" width="64" x="132" y="72" />
      <rect className="artInk" height="2" width="72" x="128" y="75" />
    </g>
    <g className="artMotion artRow" style={{ '--art-i': 1 } as CSSProperties}>
      <rect className="artSunken" height="24" rx="4" width="112" x="48" y="88" />
      <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="96" x="56" y="96" />
    </g>
    <rect className="artInk" fillOpacity="0.2" height="8" rx="4" width="96" x="172" y="96" />
    <rect className="artInk" fillOpacity="0.2" height="8" rx="4" width="136" x="48" y="120" />
  </>
)
