import type { ReactNode } from 'react'

/**
 * A frame holding a picture, a mountain and a sun, with a round play control
 * in its middle and no bar: until the press there is nothing from the
 * provider in it, only the poster and the way to start.
 */
export const videoEmbedArt: ReactNode = (
  <>
    <rect className="artInk" fillOpacity="0.12" height="128" rx="4" width="208" x="56" y="36" />
    <path
      className="artInk"
      d="M56 140l52-40 36 26 28-18 92 32v20a4 4 0 0 1-4 4H60a4 4 0 0 1-4-4z"
      fillOpacity="0.16"
    />
    <circle className="artInk" cx="226" cy="64" fillOpacity="0.2" r="10" />
    <circle className="artOverlay" cx="160" cy="100" r="22" />
    <path className="artInk" d="M153 89l19 11-19 11z" fillOpacity="0.7" />
  </>
)
