import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/* The scrollbar thumb holds 3:1 on every rung a scroller sits on, nested two
   deep included. At `neutral-500` in both modes it measured 2.96 on a filled
   card in a light sunken region (#dfdfdf) and 2.84 on an elevated card inside
   an elevated one in dark (#3b3b3b), in round 19. Two hundredths darker in
   light and three lighter in dark hold at least 3.22 and 3.20, measured in
   Chromium over every rung (`.local/style/kit/r19/runner/thumb.mjs`). Held
   here as written; the token layer resolves `oklch(from …)` in a browser. */

const tokens = readFileSync(join(import.meta.dir, '../../../../styles/src/tokens.ts'), 'utf8')

describe('the scrollbar thumb', () => {
  test('steps off neutral-500 by the measured amount in each mode', () => {
    expect(tokens).toContain(
      "relative(primitive('neutral-500'), minus(lightness, 0.02), chroma, hue),\n      relative(primitive('neutral-500'), plus(lightness, 0.03), chroma, hue),",
    )
  })
})
