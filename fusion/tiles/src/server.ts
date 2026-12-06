import { configFromEnv, createServer } from './tiles.js'

/** The one server per instance, made on first use so a missing variable fails the request, not the build. */
let server: ReturnType<typeof createServer> | undefined
export function getServer(): ReturnType<typeof createServer> {
  server ??= createServer(configFromEnv())
  return server
}
