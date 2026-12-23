'use client'

import { chooseApiTier, useApiTier } from '@/hooks/use-api-tier/use-api-tier'
import type { ApiTier } from '@/utils/api-tier/api-tier'

/**
 * Presses the kept tier before the first paint, where the server drew Styled.
 * It runs as the parser reaches it, right after the control.
 */
const PRESS =
  "document.documentElement.dataset.apiTier==='headless'&&" +
  "document.currentScript.previousElementSibling.setAttribute('value','headless')"

/**
 * Which tier's API the Helix documentation shows.
 *
 * Headless first and styled second, the order the tiers are in: styled extends
 * headless. Styled is the one the pages start on.
 */
export function TierChoice({
  placement,
}: {
  /** `start` puts the label on the control's line. Without it, the label stands over the control. */
  placement?: 'start'
}) {
  const tier = useApiTier()
  return (
    <>
      <helix-toggle-group
        class="siteEven"
        label="API Reference"
        label-placement={placement}
        onChange={(event) => chooseApiTier(event.currentTarget.value as ApiTier)}
        suppressHydrationWarning
        value={tier}
      >
        <helix-toggle value="headless">Headless</helix-toggle>
        <helix-toggle value="styled">Styled</helix-toggle>
      </helix-toggle-group>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant this file wrote
        dangerouslySetInnerHTML={{ __html: PRESS }}
      />
    </>
  )
}
