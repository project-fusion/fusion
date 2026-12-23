import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  formValue,
  hasLayout,
  mount,
  part,
  registerDom,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const marksOf = (host: HTMLElement): string[] =>
  [...((part(host, 'markers') as HTMLElement | null)?.children ?? [])].map((mark) =>
    (mark as HTMLElement).style.getPropertyValue('--slider-marker-at').trim(),
  )

describe('slider', () => {
  test('a control that was disabled can be enabled again', async () => {
    /* Re-enabling is the only way this shows. Reflecting `disabled` to the host
       attribute makes the UA call formDisabledCallback synchronously from
       inside Lit's update(), and a reactive write there is a change-in-update
       Lit does not re-render for, so `formDisabled` ran one update behind: the
       host went correct, `:disabled` stopped matching, and the inner control
       kept the attribute for good. Every form control in the library, and
       invisible to anything that only ever disables.

       **The callback is invoked here rather than awaited.** happy-dom does not
       implement form-associated disabling, so a spec that only sets `disabled`
       passes whether or not the bug is present. What the UA contributes is this
       call, so the spec makes it. */
    const host = (await mount(
      '<helix-slider label="A" max="1" min="0" step="0.05"></helix-slider>',
    )) as Updatable & { disabled: boolean; formDisabledCallback: (off: boolean) => void }
    const control = () => part(host, 'control') as HTMLInputElement

    host.disabled = true
    host.formDisabledCallback(true)
    await host.updateComplete
    expect(control().disabled).toBe(true)

    host.disabled = false
    await host.updateComplete
    expect(control().disabled).toBe(false)
  })

  test('and a fieldset still holds it down when it was never disabled itself', async () => {
    /* The other half of the same line: what the fieldset adds is still recorded,
       or the fix would be "ignore the platform" rather than "take only the part
       that is not already ours". */
    const host = (await mount(
      '<helix-slider label="A" max="1" min="0"></helix-slider>',
    )) as Updatable & { disabled: boolean; formDisabledCallback: (off: boolean) => void }
    const control = () => part(host, 'control') as HTMLInputElement

    host.formDisabledCallback(true)
    await host.updateComplete
    expect(control().disabled).toBe(true)

    host.formDisabledCallback(false)
    await host.updateComplete
    expect(control().disabled).toBe(false)
  })

  test('an unset range starts in the middle, where the platform puts the thumb', async () => {
    /* Seeded before the first render so the value the form would submit matches
       the thumb from the start rather than from the first drag. */
    const host = await mount('<helix-slider label="A" max="100" min="0" name="q"></helix-slider>')
    expect(formValue(host)).toBe('50')
  })

  test('the fill is written as a fraction, on the control rather than the host', async () => {
    /* Arithmetic the component can do exactly, where a measurement of the thumb
       would be a guess at where the platform drew it.

       On the control and not the host, and never from `updated()`: Lit SSR
       never calls that hook, so a server-rendered slider ships with no fill at
       all until it hydrates. A custom property set in the render inherits into
       `::-webkit-slider-runnable-track` and `::-moz-range-track` just the same,
       so the stylesheet needs no change. */
    const host = await mount(
      '<helix-slider label="A" max="200" min="0" default-value="50"></helix-slider>',
    )
    const control = part(host, 'control') as HTMLElement | null
    expect(control?.style.getPropertyValue('--slider-fraction')).toBe('0.25')
    expect(host.style.getPropertyValue('--slider-fraction')).toBe('')
  })
})

describe('slider markers', () => {
  test('every mark lands on a step, even when that makes them uneven', async () => {
    /* Evenly spaced and on a step are two different things: four marks across a
       hundred in twenty-fives wants them at 0, 33.3, 66.7 and 100, and two of
       those are places the thumb cannot go. A mark the thumb can never sit on
       is the one thing a mark must not be, so the spacing gives way. */
    const host = await mount(
      '<helix-slider label="A" markers="4" max="100" min="0" step="25"></helix-slider>',
    )
    expect(marksOf(host)).toEqual(['0%', '25%', '75%', '100%'])
  })

  test('marks that snap onto each other become one', async () => {
    // Two marks in one place read as one drawn badly.
    const host = await mount(
      '<helix-slider label="A" markers="5" max="10" min="0" step="5"></helix-slider>',
    )
    expect(marksOf(host)).toEqual(['0%', '50%', '100%'])
  })

  test('fewer than two marks draws none, because one says nothing about a range', async () => {
    const host = await mount('<helix-slider label="A" markers="1"></helix-slider>')
    expect(part(host, 'markers')).toBeNull()
  })

  test('a labeled mark says the value it stands at', async () => {
    const host = (await mount(
      '<helix-slider label="A" marker-labels markers="3" max="100" min="0" step="50"></helix-slider>',
    )) as Updatable
    const labels = [
      ...(part(host, 'markers') as HTMLElement).querySelectorAll('[part="marker-label"]'),
    ]
    expect(labels.map((label) => label.textContent?.trim())).toEqual(['0', '50', '100'])
  })
})

describe('slider seeding', () => {
  test('a range with no value starts in the middle and still moves', async () => {
    /* The seed is a write to `defaultValue`, never to `value`: "no value given"
       is a fact about the markup, and `defaultValue` is where the markup's
       intent lives. Seeding `value` would make the element's own midpoint
       indistinguishable from one a consumer asked for. */
    const host = (await mount(
      '<helix-slider label="Level" max="10" min="0"></helix-slider>',
    )) as HTMLElement & { updateComplete: Promise<boolean>; value: string }
    await host.updateComplete
    expect(host.value).toBe('5')

    const range = host.shadowRoot?.querySelector('input') as HTMLInputElement
    range.value = '8'
    range.dispatchEvent(new Event('input', { bubbles: true }))
    await host.updateComplete
    expect(host.value).toBe('8')
  })
})

describe('slider bounds', () => {
  test('a value above 100 survives, because the bounds are written first', async () => {
    /* Lit commits bindings in template order and a range clamps to the bounds it
       holds at that moment, so with `.value` written before `max` a hue slider
       given 225 took the default max of 100 and kept 100. The fill went on
       reading 62.5 per cent, because that is arithmetic on this element's own
       property rather than on the input's, which is what made a value bug look
       like a drawing one. */
    const host = (await mount(
      '<helix-slider label="Hue" max="360" min="0" default-value="225"></helix-slider>',
    )) as HTMLElement & { updateComplete: Promise<boolean>; value: string }
    await host.updateComplete
    const range = host.shadowRoot?.querySelector('input') as HTMLInputElement
    expect(range.max).toBe('360')
    expect(range.value).toBe('225')
    expect(host.value).toBe('225')
  })

  test('and it survives the bounds widening after the fact', async () => {
    // The same ordering has to hold on every update, not only the first.
    const host = (await mount(
      '<helix-slider label="Hue" max="100" min="0" default-value="50"></helix-slider>',
    )) as HTMLElement & { max: number; updateComplete: Promise<boolean>; value: string }
    await host.updateComplete
    host.max = 360
    host.value = '300'
    await host.updateComplete
    const range = host.shadowRoot?.querySelector('input') as HTMLInputElement
    expect(range.value).toBe('300')
  })

  test('and the fill keeps up with the value rather than trailing a render', async () => {
    /* The fill must be arithmetic on this element's value, never on the
       *control's*: the `style` binding carrying it commits before the `.value`
       binding below it, so a read of the control inside `render()` returns the
       value the same render is about to replace, and on the first pass returns
       the seeded midpoint and stays there. Measured: host `1`, control `1`,
       fraction `0.5`. Half a track out, and stable, which is why it reads as a
       drawing bug. A 0-to-1 slider is the cheapest reproduction because the
       seeded midpoint and the wrong answer are the same number. */
    const host = (await mount(
      '<helix-slider label="Pointer" max="1" min="0" step="0.05"></helix-slider>',
    )) as HTMLElement & { updateComplete: Promise<boolean>; value: string }
    await host.updateComplete

    const fill = () =>
      host.shadowRoot?.querySelector('input')?.style.getPropertyValue('--slider-fraction')

    host.value = '1'
    await host.updateComplete
    expect(fill()).toBe('1')

    host.value = '0'
    await host.updateComplete
    expect(fill()).toBe('0')

    host.value = '0.25'
    await host.updateComplete
    expect(fill()).toBe('0.25')
  })

  test('and an off-step value fills where the thumb will actually land', async () => {
    /* The DOM read this replaces was there for a reason: a range snaps what it
       is given, so arithmetic straight off `value` would fill somewhere the
       thumb never goes. The snapping is done here now, counted from `min`
       rather than from zero, which is how a range counts it.

       Only the fraction is asserted. happy-dom's range does not sanitize at
       all, reporting `1.03` where a browser reports `1.05`, so the control's
       own value here would be a test of the double rather than of this
       element. That gap is also why reading the control hid the bug: in this
       environment the stale read and the fresh one agree. */
    const host = (await mount(
      '<helix-slider label="Gain" max="2.5" min="0.2" step="0.05"></helix-slider>',
    )) as HTMLElement & { updateComplete: Promise<boolean>; value: string }
    await host.updateComplete

    host.value = '1.03'
    await host.updateComplete
    const control = host.shadowRoot?.querySelector('input') as HTMLInputElement
    // 1.03 snaps to 1.05 from a min of 0.2, sixteen and a bit steps along.
    expect(control.style.getPropertyValue('--slider-fraction')).toBe(
      String((1.05 - 0.2) / (2.5 - 0.2)),
    )
  })
})

/* The native range puts its minimum on the right of a right-to-left page, and
   the fill has to start there too. Painted `to right` it grew from the left
   while the thumb ending it moved in from the right, so at 40 the fill stopped
   at 40% from the left and the thumb stood at 60%.

   A browser's: the side is a `:dir()` rule, and happy-dom matches none. */
const browser = hasLayout() ? test : (): void => {}

describe('which way a slider fill runs', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('dir')
  })

  const along = async (attrs = 'default-value="40"'): Promise<string> => {
    const host = (await mount(
      `<helix-slider ${attrs} label="A" max="100" min="0"></helix-slider>`,
    )) as Updatable
    await host.updateComplete
    return getComputedStyle(part(host, 'control') as Element)
      .getPropertyValue('--_slider-track-image')
      .trim()
  }

  browser('runs from the left on a left-to-right page', async () => {
    expect(await along()).toMatch(/^linear-gradient\(\s*to right,/)
  })

  browser('and from the right on a right-to-left one, where the minimum is', async () => {
    document.documentElement.dir = 'rtl'
    expect(await along()).toMatch(/^linear-gradient\(\s*to left,/)
  })

  /* A range's ran across the track, half its width in each color. */
  for (const dir of ['ltr', 'rtl']) {
    for (const [what, attrs] of [
      ['one thumb', 'default-value="40"'],
      ['an origin', 'default-value="40" origin="center"'],
      ['two thumbs', 'default-value="20,70" range'],
    ] as const) {
      browser(`and from the foot on a vertical track with ${what}, ${dir}`, async () => {
        document.documentElement.dir = dir
        expect(await along(`${attrs} orientation="vertical"`)).toMatch(
          /^linear-gradient\(\s*to top,/,
        )
      })
    }
  }
})

/* The labels under the marks. The mask that punches the thumb out of the marks
   clips to the box it is on, and the labels hung below that box, so the
   markers example drew none in either direction. Each has to sit inside the
   box and be centered under its own mark, which on a right-to-left page is
   placed from the right. */
describe('slider marker labels', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('dir')
  })

  for (const dir of ['ltr', 'rtl'] as const) {
    browser(`sit inside the masked box, each under its mark, ${dir}`, async () => {
      document.documentElement.dir = dir
      const host = (await mount(
        '<helix-slider default-value="50" label="A" marker-labels markers="5" max="100" min="0" step="25"></helix-slider>',
      )) as Updatable
      await host.updateComplete
      const box = (part(host, 'markers') as HTMLElement).getBoundingClientRect()
      const marks = [...(host.shadowRoot as ShadowRoot).querySelectorAll('[part="marker"]')]
      expect(marks).toHaveLength(5)
      for (const mark of marks) {
        const label = (
          mark.querySelector('[part="marker-label"]') as HTMLElement
        ).getBoundingClientRect()
        const line = mark.getBoundingClientRect()
        expect(label.top).toBeGreaterThanOrEqual(box.top)
        expect(label.bottom).toBeLessThanOrEqual(box.bottom)
        expect(
          Math.abs((label.left + label.right) / 2 - (line.left + line.right) / 2),
        ).toBeLessThan(0.5)
      }
    })
  }
})
