import { useSyncExternalStore } from 'react'
import { API_TIER_KEY, type ApiTier } from '@/utils/api-tier/api-tier'

const read = (): ApiTier =>
  document.documentElement.dataset.apiTier === 'headless' ? 'headless' : 'styled'

const subscribe = (changed: () => void): (() => void) => {
  const watching = new MutationObserver(changed)
  watching.observe(document.documentElement, {
    attributeFilter: ['data-api-tier'],
    attributes: true,
  })
  return () => watching.disconnect()
}

/**
 * The API tier preference, as a value React can render from.
 *
 * The layout's script puts the kept tier on the root of every page before the
 * first paint, so this only reads it.
 */
export const useApiTier = (): ApiTier => useSyncExternalStore(subscribe, read, () => 'styled')

/** Puts a tier on the document, where CSS acts on it, and keeps it. */
export const chooseApiTier = (tier: ApiTier): void => {
  if (tier === 'styled') {
    delete document.documentElement.dataset.apiTier
  } else {
    document.documentElement.dataset.apiTier = tier
  }
  try {
    window.localStorage.setItem(API_TIER_KEY, tier)
  } catch {
    // A private window. The page shows the tier for this visit.
  }
}
