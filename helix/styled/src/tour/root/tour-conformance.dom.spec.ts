import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, test } from 'bun:test'
import { keyOf, SCENARIOS, type Step } from '@fusion.dev/helix-testing/conformance'
import { run } from '@fusion.dev/helix-testing/conformance/web'
import { hasLayout, registerDom } from '@fusion.dev/helix-testing/dom'

/* The web half of Tour's conformance scenarios, which the comparison holds
   to the React Native half. `helix/testing/src/conformance` has the format.
   A press lands where a finger lands, and each stop's panel stands in the
   top layer, so this half runs where there is a browser. */

/** What these elements did in this page in each Tour scenario that has run, by its key. */
export const conformance: { [scenario: string]: readonly Step[] } = {}

if (hasLayout()) {
  describe('tour conformance', () => {
    beforeAll(async () => {
      registerDom()
      /* From an empty page: a spec before this one in the family's page may
         leave its elements behind, still listening to the page. */
      document.body.replaceChildren()
      await import('../index.js')
      await import('../../button/index.js')
    })

    for (const scenario of SCENARIOS.tour) {
      test(scenario.name, async () => {
        conformance[keyOf(scenario)] = await run(scenario)
      })
    }
  })
}
