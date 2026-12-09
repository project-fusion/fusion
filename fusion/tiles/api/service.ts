import { withServer } from '../src/server.js'
import { about, notFound } from '../src/tiles.js'

/**
 * The root, `/health`, and every address nothing else serves, rewritten here
 * by `vercel.json` with `route` set to `root`, `health` or `missing`.
 */
export function GET(request: Request): Response | Promise<Response> {
  switch (new URL(request.url).searchParams.get('route')) {
    case 'root':
      return about()
    case 'health':
      return withServer((server) => server.health())
    default:
      return notFound()
  }
}
