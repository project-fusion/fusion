import { describe, expect, test } from 'bun:test'
import { hostTag, ssr, styles } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

const TAG = 'helix-toggle-group'

/* A visual axis is a property whose whole mechanism is a selector, so both
 * halves of that are asserted here and neither is visible from the component.
 *
 * **The reflection**, set as a *property* rather than as an attribute. Written
 * in markup the rule matches whether or not anything reflects, which is why
 * this half went unnoticed on four families at once: `avatar-group.max` folded
 * nothing and `breadcrumb.href` lost eight pixels from every crumb, each with
 * the property reading back exactly what was set. The attribute is what a
 * stylesheet can reach; a script and every React consumer by default set the
 * property. Lit SSR emits reflected attributes, so the server's own markup is
 * where the two can be read meeting.
 *
 * **And the rule on the other side of it**, through `styles` rather than the
 * whole document: a sheet that stopped describing a value leaves an attribute
 * nothing acts on, which is the same axis broken from the other end.
 *
 * What neither half is, is a picture. Whether the value looks right is
 * `check:spec:visual`'s question and wants a browser. */
describe('toggle visual axes', () => {
  test('separation reflects, which is the only channel the sheet has to it', () => {
    // separation: where the row of choices ends.
    const served = ssr(html`<helix-toggle-group .separation=${'plain'}></helix-toggle-group>`)
    expect(hostTag(served, TAG)).toContain('separation="plain"')
    expect(styles(served)).toContain(':not([separation])')
  })

  test('marker reflects, and the sheet draws the groove on it and joined segments without it', () => {
    // marker: how the chosen item is marked.
    const served = ssr(html`<helix-toggle-group .marker=${'segmented'}></helix-toggle-group>`)
    expect(hostTag(served, TAG)).toContain('marker="segmented"')
    expect(styles(served)).toContain(':host([marker="segmented"]:not([separation]))')
    expect(styles(served)).toContain(':host(:not([marker]))')
  })

  test('and one that asked for no axis carries none', () => {
    /* Undefaulted, which is the rule a reflected property comes with: one
       with a default writes its attribute onto every host anybody renders,
       and the sheet then has to describe the resting arrangement as well as
       the departure.
       The axes here are `marker` and `separation`. */
    const bare = hostTag(ssr(html`<helix-toggle-group></helix-toggle-group>`), TAG)
    expect(bare).not.toContain('separation=')
    expect(bare).not.toContain('marker=')
  })
})
