import type { ReactNode } from 'react'

/**
 * Three blocks of a page, the middle one chosen: a firm outline around it,
 * its name on a tag in the top left corner, a strip of tools in the top right
 * corner, and a round add button on its lower edge.
 */
export const editOverlayArt: ReactNode = (
  <>
    <rect className="artSunken" height="36" rx="4" width="232" x="44" y="28" />
    <rect className="artInk" fillOpacity="0.22" height="8" rx="4" width="96" x="112" y="42" />
    <rect className="artSurface" height="60" width="232" x="44" y="70" />
    <rect className="artInk" fillOpacity="0.6" height="8" rx="4" width="64" x="60" y="94" />
    <rect className="artInk" fillOpacity="0.22" height="6" rx="3" width="112" x="60" y="110" />
    <rect className="artSunken" height="36" rx="4" width="232" x="44" y="136" />
    <rect className="artInk" fillOpacity="0.22" height="8" rx="4" width="120" x="60" y="150" />
    <rect className="artStroke" fill="none" height="60" strokeWidth="2" width="232" x="44" y="70" />
    <rect className="artSolid" height="12" width="34" x="44" y="70" />
    <g filter="url(#helixArtShadow)">
      <rect className="artOverlay" height="16" rx="4" width="56" x="214" y="76" />
    </g>
    <rect className="artInk" fillOpacity="0.5" height="6" rx="2" width="6" x="222" y="81" />
    <rect className="artInk" fillOpacity="0.5" height="6" rx="2" width="6" x="234" y="81" />
    <rect className="artInk" fillOpacity="0.5" height="6" rx="2" width="6" x="246" y="81" />
    <rect className="artInk" fillOpacity="0.5" height="6" rx="2" width="6" x="258" y="81" />
    <circle className="artSolid" cx="160" cy="130" r="8" />
  </>
)
