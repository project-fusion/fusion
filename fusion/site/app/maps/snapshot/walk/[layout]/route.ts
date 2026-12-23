import { WALK_VIEWS } from '@/content/maps/walk'
import { snapshotOf } from '@/utils/map-snapshot/map-snapshot'

/**
 * The home page's map drawn on the server for one of its layouts, as JSON, as
 * `/maps/snapshot/points` answers for the Maps page: asked for when a reader
 * nears the map, so the page carries none of it, and kept for a day only where
 * it was drawn whole.
 */
export async function GET(_: Request, { params }: { params: Promise<{ layout: string }> }) {
  const { layout } = await params
  if (layout !== 'narrow' && layout !== 'wide') {
    return new Response(null, { status: 404 })
  }
  const { credit, picture } = await snapshotOf(WALK_VIEWS[layout])
  return Response.json(
    { credit, picture },
    picture === ''
      ? { headers: { 'cache-control': 'no-store' }, status: 504 }
      : { headers: { 'cache-control': 'public, max-age=3600, s-maxage=86400' } },
  )
}
