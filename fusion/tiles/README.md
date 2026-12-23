# Tiles

The basemap tile server at `tiles.fusion.dev`. It serves OpenMapTiles-schema
vector tiles read by range from a planet PMTiles in an S3 store, so the
Map's tiles come from Fusion's own domain.

| Route | Answer |
| --- | --- |
| `/basemap/<version>.json` | TileJSON, with the OpenFreeMap, OpenMapTiles and OpenStreetMap attribution |
| `/basemap/<version>/{z}/{x}/{y}.mvt` | One gzipped vector tile; 204 where the planet holds none |
| `/` | `200 {"service": "fusion-tiles", "status": "ok", "version", "docs"}`, the version being the commit |
| `/health` | The same, plus `store` with the storage service's domain and `storage` with each planet's state; 503 when a planet cannot be read |
| Any other address | `404 {"error": "not_found", "message", "service", "docs"}` |

Every Fusion API host answers its root, `/health` and unknown addresses this
way (console `docs/plan/39-architecture-review.md`, F22). Errors are JSON in
the same shape, and a storage failure is logged, never shown: the public sees
`storage_unavailable` and no word of storage's own answer. A deployment
missing a variable, as every preview is, answers 503 with `status`
`unconfigured` and logs which one.

Every answer that names a version is cached for a year, because a version's
file is never overwritten. Errors are never cached.

## How it reads the planet

The planet is `basemap/planet-<version>.pmtiles` in a private bucket. The
functions read it through the store's S3 endpoint with signed range requests,
never whole: a planet is about 88 GB. Any S3 store works, with the bucket in
the path. Each instance keeps the archive's header and directories in memory,
so a tile the edge has not cached usually costs one range read.

A read takes exactly the bytes it asked for: any status but 206 is refused
before its body is read, so a store that ignored `Range` could not send the
whole planet. Each read has 5 seconds, and one that fails is tried up to three times more,
within 8 seconds.

## Environment

| Variable | Value |
| --- | --- |
| `TILES_S3_ENDPOINT` | `https://fly.storage.tigris.dev` |
| `TILES_S3_REGION` | `auto` for Tigris; `us-west-2` when it is not set |
| `TILES_S3_ACCESS_KEY_ID`, `TILES_S3_SECRET_ACCESS_KEY` | The bucket's access key |
| `TILES_VERSIONS` | The versions served, comma-separated, such as `2026-11-22` |
| `TILES_BUCKET` | Optional; `tiles` by default |
| `TILES_BASE_URL` | The public origin, such as the `tiles.fusion.dev` address with its scheme |

## A new planet

1. On a cloud machine, run `scripts/copy-planet.mjs` with the OpenFreeMap run
   name (from `https://btrfs.openfreemap.com/files.txt`) and a new version.
   It never overwrites, carries on where it stopped, and completes the file
   only once its hash is the one OpenFreeMap publishes.
2. Add the version to `TILES_VERSIONS` and redeploy.
3. Point the Map at the new version's TileJSON.
4. A month later, remove the version before it from `TILES_VERSIONS` and
   delete its file.
