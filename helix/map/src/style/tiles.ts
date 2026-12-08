/**
 * The map's tiles, served by Fusion at `tiles.fusion.dev`: OpenFreeMap's
 * planet in the OpenMapTiles schema, with no key and no per-view billing.
 * The version in the address is the planet's build, and a version's tiles
 * never change, so a browser keeps each tile it has read.
 */
export const FUSION_TILES = 'https://tiles.fusion.dev/basemap/2026-11-22.json'

/**
 * OpenFreeMap's tiles, the same planet in the same schema, with no key.
 * `/backup_planet` serves the same tiles as `/planet`, which the EasyPrivacy
 * filter list blocks. The default tiles move here when `FUSION_TILES` fails.
 */
export const OPENFREEMAP_TILES = 'https://tiles.openfreemap.org/backup_planet'
