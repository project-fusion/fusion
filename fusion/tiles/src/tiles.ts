import { AwsClient } from 'aws4fetch'
import { PMTiles, type RangeResponse, SharedPromiseCache, type Source } from 'pmtiles'

/** Gzips with the web's CompressionStream, so the function needs no Node types to build. */
async function gzip(data: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}

/** The process environment, read without Node's types for the same reason. */
const processEnv =
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}

/** A year: every tile URL names its planet version, so a tile never changes. */
export const IMMUTABLE = 'public, max-age=31536000, immutable'

/** What the map must show beside OpenFreeMap's tiles, whatever the archive says. */
export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'

const CORS = { 'access-control-allow-origin': '*' }

/**
 * What every Fusion API host names itself with, at its root, on `/health` and
 * in every error (console `docs/plan/39-architecture-review.md`, F22).
 */
export const SERVICE = 'fusion-tiles'
export const DOCS = 'https://fusion.dev/maps'

/** The commit this build is from, as Vercel exposes it, or `dev` off Vercel. */
export function release(env: Record<string, string | undefined> = processEnv): string {
  return env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || 'dev'
}

/** The root: which service this is, that it is up, its build and its docs. */
export function about(version: string = release()): Response {
  return json(200, { docs: DOCS, service: SERVICE, status: 'ok', version })
}

/** Any address the server does not serve. */
export function notFound(): Response {
  return problem(404, 'not_found', 'Nothing is served at this address.')
}

/** Any answer that needs storage, `/health` among them, when the server cannot be configured: nothing is read and nothing is said of why. */
export function unconfigured(version: string = release()): Response {
  return json(503, { docs: DOCS, service: SERVICE, status: 'unconfigured', version })
}

export interface TilesConfig {
  /** The public origin tiles are served from, without a trailing slash. */
  base: string
  /** Opens the archive of one planet version. */
  source: (version: string) => Source
  /**
   * The store's domain, such as `tigris.dev`, which `/health` names: two stores
   * holding one planet answer the same bytes, so nothing else tells them apart.
   * The domain alone, since the rest of a host can name an account.
   */
  store: string
  /** The planet versions this server will read, such as `2026-11-22`. */
  versions: readonly string[]
}

/**
 * One coordinate of a tile's address, or `NaN` for anything but a plain whole
 * number, so each tile has one address. `Number` reads `05`, `5.0`, `0x5` and
 * nothing at all as numbers too.
 */
export const coordinate = (text: string | null): number =>
  text !== null && /^(0|[1-9]\d{0,7})$/.test(text) ? Number(text) : Number.NaN

/**
 * Whether a query holds each of these names once and no other. `vercel.json`
 * writes a request's path as a query, so these are the names it writes, and an
 * address with a query of its own is not one this server gives out.
 */
export const holdsOnly = (query: URLSearchParams, names: readonly string[]): boolean =>
  [...query].length === names.length && names.every((name) => query.has(name))

/** How long one read from storage may take, its body included, in milliseconds. */
const READ_TIMEOUT = 5000

/**
 * How many times a read is tried, and the wait before each try. The last wait
 * outlasts a short burst of 429 or 503, and is less than a map takes to look
 * broken.
 */
const READ_WAITS = [0, 100, 400, 1500]

/** No try starts later than this after the first, in milliseconds, so a store that stalls is not waited on four times. */
const READ_LIMIT = 8000

/**
 * Reads a planet PMTiles from an S3 store, one signed range at a time.
 *
 * **It takes exactly the bytes it asked for and nothing else.** A store that
 * ignores `Range` answers 200 with the whole planet, 88 GB, so any status but
 * 206 is refused before its body is read. A read that fails or stalls is tried
 * again; one the store refuses, such as a wrong key, is not.
 */
export class S3Source implements Source {
  constructor(
    private readonly client: AwsClient,
    private readonly url: string,
  ) {}

  getKey(): string {
    return this.url
  }

  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    let failure: unknown
    const began = Date.now()
    for (const pause of READ_WAITS) {
      if (Date.now() - began + pause > READ_LIMIT) {
        break
      }
      if (pause > 0) {
        await new Promise((done) => setTimeout(done, pause))
      }
      signal?.throwIfAborted()
      try {
        const timeout = AbortSignal.timeout(READ_TIMEOUT)
        /* `fetch` asks for `accept-encoding: identity` itself with a range, so
           the length is the file's. Named here too, it would be sent twice,
           and not as it was signed. */
        const response = await this.client.fetch(this.url, {
          headers: { range: `bytes=${offset}-${offset + length - 1}` },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        })
        const said = Number(response.headers.get('content-length') ?? length)
        if (response.status !== 206 || said !== length) {
          await response.body?.cancel()
          failure = new Error(
            `Storage answered ${response.status} with ${said} bytes for ${offset}+${length}`,
          )
          if (response.status < 500 && response.status !== 429 && response.status !== 408) {
            break
          }
          continue
        }
        const data = await response.arrayBuffer()
        if (data.byteLength !== length) {
          failure = new Error(`Storage sent ${data.byteLength} bytes for ${offset}+${length}`)
          continue
        }
        const etag = response.headers.get('etag')
        return etag ? { data, etag } : { data }
      } catch (error) {
        failure = error
      }
    }
    throw failure
  }
}

/**
 * The configuration from the environment. The store is any that speaks S3 with
 * the bucket in the path; the planet lives at `basemap/planet-<version>.pmtiles`.
 */
export function configFromEnv(env: Record<string, string | undefined> = processEnv): TilesConfig {
  const need = (name: string): string => {
    const value = env[name]
    if (!value) {
      throw new Error(`${name} is not set`)
    }
    return value
  }
  const client = new AwsClient({
    accessKeyId: need('TILES_S3_ACCESS_KEY_ID'),
    region: env.TILES_S3_REGION ?? 'us-west-2',
    /* `S3Source` tries again itself, within its own time. */
    retries: 0,
    secretAccessKey: need('TILES_S3_SECRET_ACCESS_KEY'),
    service: 's3',
  })
  const endpoint = need('TILES_S3_ENDPOINT').replace(/\/$/, '')
  const bucket = env.TILES_BUCKET ?? 'tiles'
  return {
    base: need('TILES_BASE_URL').replace(/\/$/, ''),
    source: (version) =>
      new S3Source(client, `${endpoint}/${bucket}/basemap/planet-${version}.pmtiles`),
    store: new URL(endpoint).hostname.split('.').slice(-2).join('.'),
    versions: need('TILES_VERSIONS')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  }
}

/**
 * One archive per version for the life of the instance: Fluid compute reuses
 * an instance across requests, so the header and directories it has read stay
 * in the shared cache and most misses cost one range read, the tile itself.
 */
export function createServer(config: TilesConfig) {
  const archives = new Map<string, PMTiles>()
  // A failed read is forgotten, so a request after an outage or before the
  // planet lands reads storage again instead of replaying the cached failure.
  // Each version has its own cache, dropped with it: the shared cache keeps a
  // rejected header promise, and its invalidate re-reads storage at once.
  const forget = (version: string): void => {
    archives.delete(version)
  }
  const archive = (version: string): PMTiles | undefined => {
    if (!config.versions.includes(version)) {
      return undefined
    }
    let found = archives.get(version)
    if (!found) {
      found = new PMTiles(config.source(version), new SharedPromiseCache(400))
      archives.set(version, found)
    }
    return found
  }

  return {
    /**
     * The root's answer plus the store's domain and each planet's state: its
     * header read from storage, which the archive keeps, so a warm instance answers without a
     * read. 503 when any planet cannot be read.
     */
    async health(version: string = release()): Promise<Response> {
      const storage: Record<string, 'ok' | 'unavailable'> = {}
      for (const planet of config.versions) {
        try {
          await archive(planet)?.getHeader()
          storage[planet] = 'ok'
        } catch (error) {
          forget(planet)
          console.error(`${SERVICE}: planet ${planet} could not be read:`, error)
          storage[planet] = 'unavailable'
        }
      }
      const ok = Object.values(storage).every((state) => state === 'ok')
      return json(ok ? 200 : 503, {
        docs: DOCS,
        service: SERVICE,
        status: ok ? 'ok' : 'degraded',
        storage,
        store: config.store,
        version,
      })
    },
    async tile(version: string, z: number, x: number, y: number): Promise<Response> {
      const pm = archive(version)
      if (!pm) {
        return problem(404, 'unknown_version', 'This server holds no planet of that version.')
      }
      if (
        ![z, x, y].every(Number.isInteger) ||
        z < 0 ||
        z > 22 ||
        x < 0 ||
        y < 0 ||
        x >= 2 ** z ||
        y >= 2 ** z
      ) {
        return problem(400, 'bad_coordinates', 'No tile has those coordinates.')
      }
      try {
        const found = await pm.getZxy(z, x, y)
        if (!found) {
          return new Response(null, {
            headers: { ...CORS, 'cache-control': IMMUTABLE },
            status: 204,
          })
        }
        const body = await gzip(found.data)
        return new Response(new Uint8Array(body), {
          headers: {
            ...CORS,
            'cache-control': IMMUTABLE,
            'content-encoding': 'gzip',
            'content-type': 'application/vnd.mapbox-vector-tile',
          },
        })
      } catch (error) {
        forget(version)
        return storageFailed(error)
      }
    },

    async tileJson(version: string): Promise<Response> {
      const pm = archive(version)
      if (!pm) {
        return problem(404, 'unknown_version', 'This server holds no planet of that version.')
      }
      try {
        const tileJson = (await pm.getTileJson(`${config.base}/basemap/${version}`)) as Record<
          string,
          unknown
        >
        tileJson.attribution = ATTRIBUTION
        return new Response(JSON.stringify(tileJson), {
          headers: { ...CORS, 'cache-control': IMMUTABLE, 'content-type': 'application/json' },
        })
      } catch (error) {
        forget(version)
        return storageFailed(error)
      }
    },
  }
}

/** Storage's own words stay in the log: the public learns only that it failed. */
function storageFailed(error: unknown): Response {
  console.error(`${SERVICE}: storage read failed:`, error)
  return problem(502, 'storage_unavailable', 'The tile storage did not answer. Try again shortly.')
}

function problem(status: number, error: string, message: string): Response {
  return json(status, { docs: DOCS, error, message, service: SERVICE })
}

function json(status: number, body: Record<string, unknown>): Response {
  // Nothing here is cached, so a storage hiccup does not stick at the edge.
  return new Response(JSON.stringify(body), {
    headers: { ...CORS, 'cache-control': 'no-store', 'content-type': 'application/json' },
    status,
  })
}
