import 'maplibre-gl/dist/maplibre-gl.css'
import type { HelixMap } from '@fusion.dev/helix'
import { colorsReady, connectMap, fontReady, mapFontFrom } from '@fusion.dev/helix-map'
import { followTheme, mapLibreDriver, mapLibreStyle } from '@fusion.dev/helix-map/maplibre'
import type { WALK_VIEWS } from '@/content/maps/walk'
import { loadMapLibre } from '@/utils/maplibre/maplibre'

/**
 * Draws the live map in `box`, at the camera its picture was drawn from, and
 * answers with what takes it down. A module of its own, loaded when a reader
 * nears the map, so the home page's first load carries no map code.
 */
export const drawMap = async (
  host: HelixMap,
  box: HTMLElement,
  view: (typeof WALK_VIEWS)[keyof typeof WALK_VIEWS],
  live: () => boolean,
): Promise<() => void> => {
  const maplibregl = await loadMapLibre()
  await customElements.whenDefined('helix-map')
  const colors = await colorsReady(host)
  /* The theme's typeface, loaded before the map draws a label in it. */
  await fontReady(mapFontFrom(host))
  if (!live()) {
    return () => undefined
  }
  const language = document.documentElement.lang || 'en'
  const style = (from: typeof colors) =>
    mapLibreStyle(from, { font: mapFontFrom(host), language }) as never
  const map = new maplibregl.Map({
    attributionControl: false,
    center: [view.center.lng, view.center.lat],
    container: box,
    style: style(colors),
    zoom: view.zoom,
  })
  const connection = connectMap(host, mapLibreDriver(map))
  const theme = followTheme(map, host, style)
  return () => {
    theme.stop()
    connection.disconnect()
    map.remove()
  }
}
