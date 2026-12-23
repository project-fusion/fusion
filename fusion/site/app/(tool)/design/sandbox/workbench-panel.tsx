import type { HelixActivateEvent, HelixSandboxConsole } from '@fusion.dev/helix'
import { type RefObject, useEffect, useState } from 'react'
import styles from './workbench.module.css'

/**
 * The panel under the preview: the console, and the family's own specs.
 *
 * Its tabs are `helix-tabs`, not a second tab set built into the sandbox: tabs
 * are the only behavior the region has, and that behavior already exists.
 *
 * **The specs load when the Specs tab is opened.** A family's bundle holds the
 * family and its tests, up to 1,058 KB sent, and the panel opens on the
 * console. Once opened, the results stay while the reader looks at the console,
 * and another family's specs run when the tab is opened again.
 */
export function WorkbenchPanel({
  family,
  output,
}: {
  family: string
  output: RefObject<HelixSandboxConsole | null>
}) {
  const [shown, setShown] = useState(false)
  /* The family whose specs were last asked for, or nothing yet. */
  const [asked, setAsked] = useState('')
  if (shown && asked !== family) {
    setAsked(family)
  }

  const everAsked = asked !== ''
  useEffect(() => {
    if (everAsked) {
      void import('@fusion.dev/helix-workbench/specs')
    }
  }, [everAsked])

  return (
    <helix-tabs
      class={styles.panelTabs}
      data-density="sm"
      defaultActive="console"
      label="Panel"
      onhelix-activate={(event: HelixActivateEvent) => setShown(event.detail.value === 'specs')}
      slot="panel"
    >
      <helix-tab value="console">Console</helix-tab>
      <helix-tab value="specs">Specs</helix-tab>
      <helix-tab-panel slot="panels" value="console">
        <helix-sandbox-console ref={output}></helix-sandbox-console>
      </helix-tab-panel>
      <helix-tab-panel slot="panels" value="specs">
        {/* The family, not the example: specs belong to a component, and every
            example of it runs the same ones. */}
        {everAsked && (
          <helix-sandbox-specs family={asked} src="/design/sandbox/specs"></helix-sandbox-specs>
        )}
      </helix-tab-panel>
    </helix-tabs>
  )
}
