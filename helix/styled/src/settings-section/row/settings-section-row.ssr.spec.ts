import { describe, expect, test } from 'bun:test'
import { hostAttributes, partTag, rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('settings section row server output', () => {
  const served = ssr(
    html`<helix-settings-section-row label="Mentions" description="In comments."><button>On</button></helix-settings-section-row>`,
  )

  test('serves its words, its line, and the control', () => {
    const shown = rendered(served, 'helix-settings-section-row')
    expect(shown).toContain('Mentions')
    expect(shown).toContain('In comments.')
    expect(partTag(served, 'description')).not.toContain('hidden')
  })

  test('the host carries nothing the page did not write', () => {
    expect(hostAttributes(served, 'helix-settings-section-row')).toEqual(['description', 'label'])
  })
})
