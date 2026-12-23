import type { MapView } from '@fusion.dev/helix-map/snapshot'

/** How wide the home page's map can be: a phone's column or a wider one. */
export type WalkLayout = 'narrow' | 'wide'

/** The narrowest map the wide camera frames every place in, in pixels. */
const WIDE_FROM = 560

/** The camera for a map this many pixels wide. */
export const walkLayoutFor = (width: number): WalkLayout => (width < WIDE_FROM ? 'narrow' : 'wide')

/**
 * **Where the home page's map opens**, one camera for each layout, which the
 * server draws the picture from and the live map is then given, so the streets
 * stay where they are as one fades into the other. A center and a zoom, so a
 * smaller box shows less of the same picture. Each stands the places a little
 * left of the middle, clear of the frame's controls, and is as wide as the
 * widest map its layout holds. `walk.pure.spec.ts` holds them to it.
 */
export const WALK_VIEWS = {
  narrow: { center: { lat: 30.2725, lng: -97.7482 }, height: 560, width: 560, zoom: 11.85 },
  wide: { center: { lat: 30.2725, lng: -97.7492 }, height: 560, width: 960, zoom: 12.9 },
} as const satisfies Record<WalkLayout, MapView>
