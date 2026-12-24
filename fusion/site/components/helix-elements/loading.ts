import { FAMILIES, familyOf } from './families'

/**
 * The page a visit began on, which the server drew. Read as this module loads,
 * and every page loads it. None on the server.
 */
export const BEGAN = typeof window === 'undefined' ? undefined : window.location.pathname

/** The whole library, once it has been asked for. */
let library: Promise<void> | undefined

/**
 * Loads every family, once. It settles where the load fails too, and stays
 * settled: `ElementsReady` reads it as it draws, and a promise made anew after
 * each failure would hold a reader who is offline for good. What the page
 * draws is still asked for family by family.
 */
export function wholeLibrary(): Promise<void> {
  library ??= import('@fusion.dev/helix').then(
    () => undefined,
    () => undefined,
  )
  return library
}

/** Loads these families. A family already loaded costs nothing. */
export async function loadFamilies(families: Iterable<string>): Promise<void> {
  await Promise.allSettled([...families].map((family) => FAMILIES[family]?.()))
}

/** Loads the families of the Helix tags in the page that nothing has defined yet. */
export function loadUndefined(): Promise<void> {
  const tags = [...document.querySelectorAll(':not(:defined)')].map((element) => element.localName)
  return loadFamilies(new Set(tags.map(familyOf).filter((family) => family !== undefined)))
}
