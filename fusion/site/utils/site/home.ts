import { SITE } from './site'

/**
 * Where a 404's links go from a page on `hostname`: the site's own address on
 * any other name under fusion.dev, where every path is the 404 again
 * (`next.config.ts`), and this origin everywhere else, previews and
 * development included.
 */
export function homeFor(hostname: string): string {
  return hostname !== 'fusion.dev' && hostname.endsWith('.fusion.dev') ? SITE : ''
}
