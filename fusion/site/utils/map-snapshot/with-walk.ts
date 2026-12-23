import { distancesAlong } from '@fusion.dev/helix-map'
import { cameraOf, type MapView, type ScreenPoint, worldOf } from '@fusion.dev/helix-map/snapshot'
import type { Path } from '@/content/maps/routes'

/**
 * A walk's path on the screen, cut in two where `part` of its length is
 * behind the walker: the points behind, and the points ahead.
 */
export const walkOn = (view: MapView, path: Path, part: number): [ScreenPoint[], ScreenPoint[]] => {
  const camera = cameraOf(view)
  const places = path.map(([lat, lng]) => ({ lat, lng }))
  const along = distancesAlong(places)
  const covered = (along.at(-1) ?? 0) * part
  const behind: ScreenPoint[] = []
  const ahead: ScreenPoint[] = []
  places.forEach((place, at) => {
    const on = camera.toScreen(worldOf(place, camera.size))
    if (!on) {
      return
    }
    const last = behind.at(-1)
    const before = along[at - 1] ?? 0
    const here = along[at] ?? 0
    if (here <= covered) {
      behind.push(on)
      return
    }
    if (ahead.length === 0 && last) {
      const share = (covered - before) / (here - before)
      const cut: ScreenPoint = [
        last[0] + (on[0] - last[0]) * share,
        last[1] + (on[1] - last[1]) * share,
      ]
      behind.push(cut)
      ahead.push(cut)
    }
    ahead.push(on)
  })
  return [behind, ahead]
}

/** Points as path commands in whole pixels, each a step from the last. */
const drawn = (points: ScreenPoint[]): string => {
  let [x, y] = [0, 0]
  return points
    .map(([across, down], at) => {
      const [toX, toY] = [Math.round(across), Math.round(down)]
      const step = `${at === 0 ? 'M' : 'l'}${toX - x} ${toY - y}`
      const still = at > 0 && toX === x && toY === y
      ;[x, y] = [toX, toY]
      return still ? '' : step
    })
    .join('')
}

/** A line's width at a zoom, from its width at 4 and at 14, as the live map widens a route. */
const wide = (zoom: number, at4: number, at14: number): number =>
  +(at4 + ((at14 - at4) * (Math.min(Math.max(zoom, 4), 14) - 4)) / 10).toFixed(2)

/**
 * A snapshot's picture with a walk drawn over its streets, as the live map
 * draws a route: in the primary color, on an edge in the surface's.
 *
 * **The walk is the strongest line on the map**, and a picture without it
 * showed it arriving. `mapSnapshot` draws the tiles and not what a page adds.
 * The part behind the walker is marked `data-walk="behind"`, for the page to
 * quiet where the walker opens partway.
 */
export const withWalk = (picture: string, view: MapView, path: Path, part: number): string => {
  const [behind, ahead] = walkOn(view, path, part).map(drawn)
  const line = (name: string, points = '', token: string, width: number): string =>
    `<path data-walk="${name}" style="fill:none;stroke:var(--helix-color-${token});stroke-width:${width}px;stroke-linecap:round;stroke-linejoin:round" d="${points}"/>`
  const [edge, width] = [wide(view.zoom, 5.5, 9), wide(view.zoom, 2.5, 5)]
  return picture.replace(
    '</svg>',
    `${line('behind', behind, 'surface', edge)}${line('ahead', ahead, 'surface', edge)}${line('behind', behind, 'primary', width)}${line('ahead', ahead, 'primary', width)}</svg>`,
  )
}
