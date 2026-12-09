import { withServer } from '../src/server.js'

/** `/basemap/<version>.json`, rewritten here by `vercel.json`. */
export function GET(request: Request): Promise<Response> {
  return withServer((server) =>
    server.tileJson(new URL(request.url).searchParams.get('version') ?? ''),
  )
}
