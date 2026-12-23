import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, test } from 'bun:test'
import { keyOf, SCENARIOS, type Step } from '@fusion.dev/helix-testing/conformance'
import { run } from '@fusion.dev/helix-testing/conformance/web'
import { hasLayout, registerDom } from '@fusion.dev/helix-testing/dom'

/* The web half of Outline's conformance scenarios, which React Native runs
   too, and the comparison holds the two records to each other.
   `helix/testing/src/conformance` has the format. The sections are found by
   where they are laid out, so this half runs where there is layout. */

/** What this element did in this page in each Outline scenario that has run, by its key. */
export const conformance: { [scenario: string]: readonly Step[] } = {}

if (hasLayout()) {
  describe('outline conformance', () => {
    beforeAll(async () => {
      registerDom()
      /* From an empty page: a spec before this one in the family's page may
         leave its elements behind, still listening to the page. */
      document.body.replaceChildren()
      await import('../index.js')
      await import('../../scroll-area/index.js')
    })

    for (const scenario of SCENARIOS.outline) {
      test(scenario.name, async () => {
        conformance[keyOf(scenario)] = await run(scenario)
      })
    }
  })
}
