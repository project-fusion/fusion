import { withServer } from '../src/server.js'
import { holdsOnly, notFound } from '../src/tiles.js'

/** `/basemap/<version>.json`, rewritten here by `vercel.json`. */
export function GET(request: Request): Response | Promise<Response> {
  const query = new URL(request.url).searchParams
  if (!holdsOnly(query, ['version'])) {
    return notFound()
  }
  return withServer((server) => server.tileJson(query.get('version') ?? ''))
}
