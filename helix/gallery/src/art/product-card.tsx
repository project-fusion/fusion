import type { ReactNode } from 'react'

/** A photo's tile with a shirt in it, over the product's name, its price, and its options. */
export const productCardArt: ReactNode = (
  <>
    <rect className="artSunken" height="96" rx="10" width="112" x="104" y="24" />
    <path
      className="artInk"
      d="M144 48l-20 11 7 18 11-5v32h36V72l11 5 7-18-20-11c-4 9-28 9-32 0Z"
      fillOpacity="0.4"
    />
    <rect className="artInk" fillOpacity="0.55" height="8" rx="4" width="64" x="104" y="132" />
    <rect className="artInk" fillOpacity="0.4" height="8" rx="4" width="28" x="104" y="148" />
    <rect className="artInk" fillOpacity="0.2" height="8" rx="4" width="48" x="140" y="148" />
  </>
)
