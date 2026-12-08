import { useEffect, useState } from 'react'
import type { ApiTier } from '@/hooks/use-api-tier/use-api-tier'

/**
 * The tier the address asked for with `?tier=`, or `undefined` where it asked
 * for none.
 *
 * Read after mount, so the server and the first client render agree on
 * `undefined` and a reference page can be built once and served from the
 * cache. The attribute itself is set before paint by the page's inline script;
 * this is for the links that carry the tier on to the sandbox.
 */
export function useAddressTier(): ApiTier | undefined {
  const [tier, setTier] = useState<ApiTier | undefined>(undefined)

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('tier')
    if (asked === 'headless' || asked === 'styled') {
      setTier(asked)
    }
  }, [])

  return tier
}

/**
 * A sandbox address with the tier the page was opened at, where the address
 * named one. An ordinary link stays `?e=family.slug`.
 */
export const withAddressTier = (href: string, tier: ApiTier | undefined): string =>
  tier ? `${href}&tier=${tier}` : href
