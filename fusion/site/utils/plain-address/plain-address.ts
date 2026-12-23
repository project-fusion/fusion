/**
 * Whether an address was asked for with no query of its own.
 *
 * A host may hand Next a route's parts as a query too, `z` as `nxtPz`, which
 * Next takes out. One left in counts as none where it says what the path does.
 *
 * @param url - The request's address
 * @param params - The route's parts, by name
 */
export const isPlainAddress = (url: string, params: Record<string, string>): boolean =>
  [...new URL(url).searchParams].every(
    ([name, value]) => name.startsWith('nxtP') && params[name.slice(4)] === value,
  )
