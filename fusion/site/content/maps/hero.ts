import type { MapView } from '@fusion.dev/helix-map/snapshot'
import type { Trim } from '@/utils/map-snapshot/trimmed'

/** The hero's layouts, each with a camera of its own: a phone's, a tablet's, and a desktop's. */
export type HeroLayout = 'middle' | 'narrow' | 'wide'

/** One layout's camera, and how far the page sees to each side of it. */
export interface HeroView {
  /** How far the picture reaches each way from the camera's center, in pixels at `view.height`. */
  reach: { left: number; right: number }
  view: MapView
}

/**
 * Places on the opening view, in the order a reader walks them with the arrow
 * keys: down from the university through downtown to the river, then west
 * along it to the springs, which is an order someone could follow on foot
 * rather than one sorted by name. Coordinates are OpenStreetMap's.
 */
export const PLACES = [
  { label: 'UT Tower', lat: 30.28607, lng: -97.73935 },
  { label: 'Texas Capitol', lat: 30.27469, lng: -97.74051 },
  { label: 'Franklin Barbecue', lat: 30.27014, lng: -97.73128 },
  { label: 'Rainey Street', lat: 30.259, lng: -97.73869 },
  { label: 'Congress Avenue Bridge', lat: 30.26139, lng: -97.74529 },
  { label: 'Terry Black’s Barbecue', lat: 30.25976, lng: -97.75487 },
  { label: 'Barton Springs Pool', lat: 30.26384, lng: -97.77014 },
] as const

/** The places' own middle, which stands where the words leave the map clear. */
const MIDDLE = { lat: 30.2745, lng: -97.7507 }

/**
 * **The one camera the Maps hero opens at in each layout**, which the server
 * draws the picture from and the live map is then given, so neither guesses
 * the other. The live map was once fitted to the reader's screen while the
 * picture held a camera measured at 1440 by 900, and on any other screen the
 * streets jumped as one faded into the other.
 *
 * **`height` is the height the camera is for**, and `cameraFor` carries it to
 * any other. The page stands the center at `--_maps-anchor` in
 * `maps.module.css`, which also says which layout is on. The picture is wider
 * than the hero, which crops it: `reach` covers the wide layout to 2560
 * pixels, and past that the streets fade into the ground.
 *
 * Each zoom keeps the places clear of the words and the bar at the layout's
 * narrowest and tallest, which `hero.pure.spec.ts` holds it to. **The wide one
 * stays under 13 in windows up to 1440**, since the tiles change there: one
 * that crossed it drew the live map from other tiles than the picture, whose
 * streets are up to 3 pixels away in places. A wider window has larger type
 * and so a taller hero, and there it does cross.
 */
export const HERO_VIEWS = {
  middle: {
    reach: { left: 820, right: 420 },
    view: { center: MIDDLE, height: 727, pitch: 45, width: 1640, zoom: 12.42 },
  },
  narrow: {
    reach: { left: 470, right: 470 },
    view: {
      center: { lat: 30.27802, lng: -97.75071 },
      height: 483,
      pitch: 45,
      width: 940,
      zoom: 12.377,
    },
  },
  wide: {
    reach: { left: 1280, right: 720 },
    /* **Do not round the zoom.** At 12.91 the first place's edge fell within a
       sixtieth of a pixel of a whole one in the visual check's window, and
       full-page pictures of one page drew it on either row. */
    view: { center: MIDDLE, height: 727, pitch: 45, width: 2560, zoom: 12.903 },
  },
} as const satisfies Record<HeroLayout, HeroView>

/**
 * How much of the walk is behind the walker for a reader who asked for less
 * motion, who sees it stand partway and not on the first place.
 */
export const STANDS = 0.35

/** The smallest patch of ground and the shortest hairline the pictures keep, in pixels. */
const LEAST = 24

/** What of a layout's picture the page shows. */
export const trimOf = ({ reach, view }: HeroView): Trim => ({
  from: view.width / 2 - reach.left,
  least: LEAST,
  to: view.width / 2 + reach.right,
})
