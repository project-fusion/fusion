import type { ReactNode } from 'react'

/**
 * A message box with a word begun in it, and the list over it. Combobox's card
 * has its list under the field. This one stands over, where the reader's hands
 * and the end of the message are not, and each row leads with a face.
 */
export const suggestionsArt: ReactNode = (
  <>
    <rect className="artSunken" height="44" rx="6" width="208" x="56" y="124" />
    <rect className="artEdge" height="43" rx="6" width="207" x="56.5" y="124.5" />
    <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="56" x="72" y="142" />
    <rect className="artSolid" height="8" rx="4" width="20" x="134" y="142" />
    <g className="artMotion artOpen" style={{ transformOrigin: 'center bottom' }}>
      <g filter="url(#helixArtShadow)">
        <rect className="artOverlay" height="92" rx="4" width="208" x="56" y="24" />
      </g>
      <rect className="artRaised" height="28" rx="4" width="192" x="64" y="28" />
      <circle className="artInk" cx="82" cy="42" fillOpacity="0.55" r="7" />
      <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="64" x="98" y="38" />
      <circle className="artInk" cx="82" cy="70" fillOpacity="0.28" r="7" />
      <rect className="artInk" fillOpacity="0.28" height="8" rx="4" width="48" x="98" y="66" />
      <circle className="artInk" cx="82" cy="98" fillOpacity="0.28" r="7" />
      <rect className="artInk" fillOpacity="0.28" height="8" rx="4" width="72" x="98" y="94" />
    </g>
  </>
)
