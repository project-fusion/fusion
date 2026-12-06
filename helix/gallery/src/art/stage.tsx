import type { ReactNode } from 'react'

/**
 * A canvas with panels docked over it: a toolbar in the top start corner, a
 * list down the start edge, and a status line centered at the foot.
 *
 * **The canvas is somebody else's**, as Map's is, so it is a few lines at the
 * lightest ink there is. The panels are the family: three floating plates on
 * the overlay surface, each a step in from the edge and from each other, and
 * the space between them left clear.
 */
export const stageArt: ReactNode = (
  <>
    <rect className="artSurface" height="128" rx="8" width="224" x="48" y="36" />

    {/* The canvas, at the lightest ink there is. */}
    <g className="artStroke" strokeOpacity="0.12" strokeWidth="5">
      <path d="M48 112h224" />
      <path d="M172 36v128" />
    </g>
    <path
      className="artStroke"
      d="M120 164c18-30 60-34 92-58s34-48 60-54"
      strokeOpacity="0.28"
      strokeWidth="7"
    />

    {/* The panels, which are the family. */}
    <g className="artMotion artOpen">
      <g filter="url(#helixArtShadow)">
        <rect className="artOverlay" height="16" rx="4" width="52" x="56" y="44" />
        <rect className="artOverlay" height="68" rx="4" width="52" x="56" y="66" />
        <rect className="artOverlay" height="16" rx="4" width="80" x="120" y="140" />
      </g>
      <rect className="artInk" fillOpacity="0.55" height="6" rx="3" width="6" x="62" y="49" />
      <rect className="artInk" fillOpacity="0.28" height="6" rx="3" width="6" x="74" y="49" />
      <rect className="artInk" fillOpacity="0.28" height="6" rx="3" width="6" x="86" y="49" />
      <rect className="artInk" fillOpacity="0.55" height="6" rx="3" width="28" x="62" y="74" />
      <rect className="artInk" fillOpacity="0.28" height="6" rx="3" width="36" x="62" y="88" />
      <rect className="artInk" fillOpacity="0.28" height="6" rx="3" width="32" x="62" y="100" />
      <rect className="artInk" fillOpacity="0.28" height="6" rx="3" width="36" x="62" y="112" />
      <rect className="artInk" fillOpacity="0.28" height="6" rx="3" width="64" x="128" y="145" />
    </g>
  </>
)
