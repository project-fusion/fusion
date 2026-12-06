import { getServer } from '../src/server.js'

/** `/basemap/<version>.json`, rewritten here by `vercel.json`. */
export function GET(request: Request): Promise<Response> {
  return getServer().tileJson(new URL(request.url).searchParams.get('version') ?? '')
}
