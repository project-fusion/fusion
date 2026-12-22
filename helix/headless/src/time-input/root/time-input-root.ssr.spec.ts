import { describe, expect, test } from 'bun:test'
import { hasPart, partTag, rendered, ssr } from '@fusion.dev/helix-testing/ssr'
import { html } from 'lit'
import '../index.js'

describe('time input server output', () => {
  test('the placeholder and the autofill token reach the control together', () => {
    /* Both are the browser's to act on and neither is read here. The
       placeholder is painted into the empty field before anything upgrades, and
       the token decides what a password manager offers; forwarded at hydration
       each arrives after the pass that used it. */
    const markup = partTag(
      ssr(
        html`<helix-headless-time-input
          label="Start"
          placeholder="hh:mm"
          autocomplete="off"
        ></helix-headless-time-input>`,
      ),
      'control',
    )
    expect(markup).toContain('placeholder="hh:mm"')
    expect(markup).toContain('autocomplete="off"')
  })

  test('the clock trigger is named, its content being a glyph', () => {
    // A phrase the component does not default to: `triggerLabel` holds "Choose
    // a time", so asserting that would pass against a template literal.
    expect(
      partTag(
        ssr(
          html`<helix-headless-time-input
            label="Start"
            trigger-label="Pick from a clock"
          ></helix-headless-time-input>`,
        ),
        'trigger',
      ),
    ).toContain('aria-label="Pick from a clock"')
  })

  test('`default-open` serves the surface showing and the trigger saying so', () => {
    const open = ssr(
      html`<helix-headless-time-input label="Start" default-open></helix-headless-time-input>`,
    )
    expect(partTag(open, 'surface')).not.toMatch(/\shidden[\s=>]/)
    expect(partTag(open, 'trigger')).toContain('aria-expanded="true"')

    const shut = ssr(html`<helix-headless-time-input label="Start"></helix-headless-time-input>`)
    expect(partTag(shut, 'surface')).toMatch(/\shidden[\s=>]/)
    expect(partTag(shut, 'trigger')).toContain('aria-expanded="false"')
  })

  test('`segmented` serves a segment for each part of the time, holding the value', () => {
    const markup = ssr(
      html`<helix-headless-time-input
        label="Start"
        segmented
        locale="en-US"
        value="14:30"
      ></helix-headless-time-input>`,
    )
    const shadow = rendered(markup, 'helix-headless-time-input')
    expect(partTag(markup, 'segments')).toContain('role="group"')
    expect(shadow).toContain('data-segment="dayPeriod"')
    expect(shadow).toContain('aria-valuetext="PM"')
    expect(partTag(markup, 'control')).toBe('')
  })
})

test('a closed field is served without its list, and an open one with it', () => {
  const shut = ssr(html`<helix-headless-time-input label="Start"></helix-headless-time-input>`)
  expect(hasPart(shut, 'picker')).toBe(false)
  const open = ssr(
    html`<helix-headless-time-input label="Start" default-open></helix-headless-time-input>`,
  )
  expect(hasPart(open, 'picker')).toBe(true)
})
