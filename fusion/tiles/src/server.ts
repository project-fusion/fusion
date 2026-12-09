import { configFromEnv, createServer, unconfigured } from './tiles.js'

type Server = ReturnType<typeof createServer>

/** The one server per instance, made on first use so a missing variable fails the request, not the build. */
let server: Server | undefined
export function getServer(): Server {
  server ??= createServer(configFromEnv())
  return server
}

/**
 * Answers with the server, or, where a variable is missing, as a preview
 * deployment has none, with the service's own 503 in place of Vercel's
 * unbranded 500. Which variable is logged, never shown.
 */
export function withServer(answer: (server: Server) => Promise<Response>): Promise<Response> {
  let found: Server
  try {
    found = getServer()
  } catch (error) {
    console.error('fusion-tiles: not configured:', error)
    return Promise.resolve(unconfigured())
  }
  return answer(found)
}
