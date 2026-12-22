'use client'

import type { ReactNode } from 'react'
import { openPreferences } from '@/utils/preferences-event/preferences-event'

/** A button in a page that opens the Preferences drawer, which is in the site's header. */
export function PreferencesButton({ children }: { children: ReactNode }) {
  return (
    <button
      aria-haspopup="dialog"
      className="siteActions"
      data-button="outlined"
      onClick={openPreferences}
      type="button"
    >
      {children}
    </button>
  )
}
