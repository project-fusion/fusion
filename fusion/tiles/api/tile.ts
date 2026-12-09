import { withServer } from '../src/server.js'

/** `/basemap/<version>/{z}/{x}/{y}.mvt`, rewritten here by `vercel.json`. */
export function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams
  return withServer((server) =>
    server.tile(
      query.get('version') ?? '',
      Number(query.get('z')),
      Number(query.get('x')),
      Number(query.get('y')),
    ),
  )
}
