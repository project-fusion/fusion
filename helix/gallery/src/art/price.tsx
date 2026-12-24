import type { ReactNode } from 'react'

/** A price in heavy ink, the price it was struck beside it, and a faint line of terms under both. */
export const priceArt: ReactNode = (
  <>
    <rect className="artInk" fillOpacity="0.55" height="24" rx="6" width="104" x="56" y="76" />
    <rect className="artInk" fillOpacity="0.2" height="16" rx="5" width="72" x="176" y="82" />
    <rect className="artInk" height="2" width="84" x="170" y="89" />
    <rect className="artInk" fillOpacity="0.2" height="8" rx="4" width="136" x="56" y="116" />
  </>
)
