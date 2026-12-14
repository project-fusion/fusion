/**
 * The set at bold weight, the package's default until December 14, 2026.
 *
 * Heavier than the type it sits beside, which suits a consumer whose rows are
 * set in a medium or bold weight. Offered because a weight nobody can choose is
 * a decision this library took on their behalf.
 *
 * **No `icons` record here.** That record is what `<helix-icon name>` reads and
 * what no bundler can shake, so a copy per weight would be 17 kB of index for
 * every subpath. A consumer naming an icon in markup gets the default weight; a
 * consumer who wants this one imports the value and hands it over.
 */
export * from './bold.generated.js'
export type { HelixIcon } from './types.js'
