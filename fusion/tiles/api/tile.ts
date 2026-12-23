import { withServer } from '../src/server.js'
import { coordinate, holdsOnly, notFound } from '../src/tiles.js'

/** `/basemap/<version>/{z}/{x}/{y}.mvt`, rewritten here by `vercel.json`. */
export function GET(request: Request): Response | Promise<Response> {
  const query = new URL(request.url).searchParams
  if (!holdsOnly(query, ['version', 'z', 'x', 'y'])) {
    return notFound()
  }
  return withServer((server) =>
    server.tile(
      query.get('version') ?? '',
      coordinate(query.get('z')),
      coordinate(query.get('x')),
      coordinate(query.get('y')),
    ),
  )
}
