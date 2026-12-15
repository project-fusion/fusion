import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('settings section server output', () => {
  const served = ssr(
    html`<helix-settings-section heading="Name" description="Shown to everyone in the workspace."><input aria-label="Workspace name"></helix-settings-section>`,
  )

  test('serves a section named by its heading, so a reader lists it before it upgrades', () => {
    expect(partTag(served, 'section')).toContain('aria-labelledby="heading"')
    expect(partTag(served, 'heading')).toContain('role="heading"')
    expect(partTag(served, 'heading')).toContain('aria-level="2"')
    expect(partTag(served, 'description')).not.toContain('hidden')
    expect(rendered(served, 'helix-settings-section')).toContain(
      'Shown to everyone in the workspace.',
    )
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-settings-section')).toEqual(['description', 'heading'])
  })
})
