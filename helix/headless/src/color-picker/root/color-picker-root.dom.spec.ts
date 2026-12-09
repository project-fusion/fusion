import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  formValue,
  hasLayout,
  hasState,
  internalsOf,
  mount,
  part,
  registerDom,
  settle,
  slotted,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Color = HTMLElement & { format: string; updateComplete: Promise<unknown>; value: string }

const picker = async (attrs = ''): Promise<Color> => {
  const host = (await mount(
    `<helix-headless-color-picker ${attrs}></helix-headless-color-picker>`,
  )) as Color
  await host.updateComplete
  return host
}

/** Moves one axis of the square, which is a real range input. */
const axis = async (host: Color, which: string, to: number): Promise<void> => {
  const range = part(host, `grid-${which}`) as HTMLInputElement
  range.value = String(to)
  range.dispatchEvent(new Event('input', { bubbles: true }))
  await host.updateComplete
}

/**
 * Moves a channel the way its slider does: apply, then announce natively.
 *
 * `helix-change` is a *request*, announced before the slider has moved and
 * while a listener may still refuse it, so acting on it would act on a decision
 * not yet taken. The picker reads the applied value off the slider instead,
 * which is what the native pair reports.
 */
const ramp = async (host: Color, channel: string, to: number): Promise<void> => {
  const slider = host.shadowRoot?.querySelector(`[data-channel="${channel}"]`) as
    | (HTMLElement & { value: string })
    | null
  if (slider) {
    slider.value = String(to)
    slider.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  }
  await host.updateComplete
}

describe('color syntaxes', () => {
  test('every one of them is read, whatever the picker writes', async () => {
    // A picker that refuses `rgb(255 0 0)` because it prefers hex is arguing
    // with the person using it. Each of these is the same red, and each has to
    // land as that red rather than be ignored.
    for (const written of [
      '#f00',
      '#ff0000',
      '#FF0000',
      'rgb(255 0 0)',
      'rgb(255, 0, 0)',
      'rgba(255, 0, 0, 1)',
      'rgb(100% 0% 0%)',
      'hsl(0 100% 50%)',
      'hsl(0, 100%, 50%)',
      'hsla(0, 100%, 50%, 1)',
    ]) {
      const host = await picker(`default-value="${written}"`)
      // Read all the way into the model: moving one axis proves the hue landed.
      await axis(host, 'saturation', 0)
      expect(host.value).toBe('#ffffff')
    }
  })

  test('and the alpha comes with them', async () => {
    for (const written of ['#ff000080', 'rgb(255 0 0 / 50%)', 'rgba(255,0,0,0.5)']) {
      const host = await picker(`alpha default-value="${written}"`)
      await ramp(host, 'hue', 0)
      expect(host.value).toBe('#ff000080')
    }
  })

  test('what is written is the format, whatever was read', async () => {
    const host = await picker('format="rgb" default-value="#ff0000"')
    await ramp(host, 'hue', 120)
    expect(host.value).toBe('rgb(0, 255, 0)')
  })

  test('hsl too, and it round trips through the model', async () => {
    const host = await picker('format="hsl" default-value="rgb(255 0 0)"')
    await ramp(host, 'hue', 240)
    expect(host.value).toBe('hsl(240, 100%, 50%)')
  })

  test('oklch and hsb too, read and written', async () => {
    const host = await picker('format="oklch" default-value="#ff0000"')
    await ramp(host, 'hue', 0)
    expect(host.value).toBe('oklch(62.8% 0.258 29.2)')
    const model = await picker('format="hsb" default-value="oklch(62.8% 0.258 29.23)"')
    await ramp(model, 'hue', 240)
    expect(model.value).toBe('hsb(240, 100%, 100%)')
  })

  test('the toggle walks hex to rgb to hsl to oklch and back, rewriting as it goes', async () => {
    const host = await picker('default-value="#ff0000"')
    const toggle = part(host, 'format') as HTMLElement
    const seen: string[] = []
    for (let press = 0; press < 4; press++) {
      toggle.click()
      await host.updateComplete
      seen.push(host.value)
    }
    expect(seen).toEqual([
      'rgb(255, 0, 0)',
      'hsl(0, 100%, 50%)',
      'oklch(62.8% 0.258 29.2)',
      '#ff0000',
    ])
  })

  test('a name is not a color here, and is left alone rather than half read', async () => {
    // Resolving `rebeccapurple` means shipping a table of a hundred and forty or
    // asking a browser that is not there during a server render.
    const host = await picker('default-value="rebeccapurple"')
    await ramp(host, 'hue', 0)
    // Falls back to the start rather than to some partial reading of the name.
    expect(host.value).toBe('#ff0000')
  })
})

describe('color picker', () => {
  test('the square is two real range inputs, which is what makes it reachable', async () => {
    // No `role="application"` and no key handler: the platform brings the arrow
    // keys, Home, End, the page keys and a name a screen reader can announce.
    const host = await picker()
    const saturation = part(host, 'grid-saturation') as HTMLInputElement
    const brightness = part(host, 'grid-brightness') as HTMLInputElement
    expect(saturation.type).toBe('range')
    expect(brightness.type).toBe('range')
    expect(saturation.getAttribute('aria-label')).toBe('Saturation')
    expect(brightness.getAttribute('aria-label')).toBe('Brightness')
    expect(part(host, 'grid')?.getAttribute('role')).toBeNull()
  })

  test('the handle is no box of ours, the square already carrying both channels', async () => {
    /* Nothing was ever written onto it and nothing read back off it: it sat at
       the pair of properties the square declares, so a sheet draws it on the
       square and this tier renders nothing to hide from a reader. */
    const host = await picker()
    expect(part(host, 'grid-handle')).toBeNull()
    expect(part(host, 'grid')?.getAttribute('style')).toContain('--color-picker-saturation')
    expect(part(host, 'grid')?.getAttribute('style')).toContain('--color-picker-brightness')
  })

  test('moving an axis moves the color', async () => {
    const host = await picker('default-value="#ff0000"')
    await axis(host, 'brightness', 50)
    expect(host.value).toBe('#800000')
  })

  test('a hue survives a trip through a color that has none', async () => {
    // The reason the model is the state rather than a reading of the value.
    // Black is brightness 0, whose hue and saturation are both undefined, so
    // re-deriving from the hex turns a green dragged down into a gray coming up.
    const host = await picker('default-value="#00ff00"')
    await axis(host, 'brightness', 0)
    expect(host.value).toBe('#000000')
    await axis(host, 'brightness', 100)
    expect(host.value).toBe('#00ff00')
  })

  test('a color set from outside is drawn, after a move that changed nothing', async () => {
    // A second move to black hands back the black already there, so no update
    // follows it. The flag marking the next update as the picker's own was left
    // standing, the value set next was taken for the picker's, and the square
    // stayed on the green hue the drag had.
    const host = await picker('default-value="#00ff00"')
    await axis(host, 'brightness', 0)
    await axis(host, 'brightness', 0)
    host.value = '#3366ff'
    await settle(host)
    expect(part(host, 'grid')?.getAttribute('style')).toContain('--color-picker-hue: 225')
  })

  test('nothing chosen starts somewhere every control can move from', async () => {
    // Not black, which is where `<input type="color">` starts: from there the
    // hue ramp moves nothing and the square is one flat color.
    const host = await picker()
    await ramp(host, 'hue', 120)
    expect(host.value).toBe('#00ff00')
  })

  test('the square is painted from the hue and positioned from the two axes', async () => {
    const host = await picker('default-value="#00ff00"')
    const grid = part(host, 'grid')?.getAttribute('style')
    expect(grid).toContain('--color-picker-hue: 120')
    expect(grid).toContain('--color-picker-saturation: 100%')
    expect(grid).toContain('--color-picker-brightness: 100%')
  })

  test('alpha is offered only when it is asked for', async () => {
    const plain = await picker()
    expect(plain.shadowRoot?.querySelector('[data-channel="alpha"]')).toBeNull()
    const clear = await picker('alpha')
    expect(clear.shadowRoot?.querySelector('[data-channel="alpha"]')).not.toBeNull()
  })

  test('presets render, and only the ones that are colors', async () => {
    const host = await picker('swatches="#ff0000, not-a-color, rgb(0 255 0)"')
    expect(
      [...(host.shadowRoot?.querySelectorAll('[part="swatch"]') ?? [])].map((one) =>
        one.getAttribute('aria-label'),
      ),
    ).toEqual(['vibrant red', 'very light vibrant green'])
  })

  test('a preset is taken in the picker format, not as the preset spelled it', async () => {
    const host = await picker('format="rgb" swatches="#00ff00"')
    const swatch = host.shadowRoot?.querySelector('[part="swatch"]') as HTMLElement
    swatch.click()
    await host.updateComplete
    expect(host.value).toBe('rgb(0, 255, 0)')
  })

  test('presets may be written in any syntax, mixed', async () => {
    // The question is whether a row can hold `#ef4444` beside `rgb(...)` beside
    // `hsl(...)`. It can: each is parsed the same way the field is, and each is
    // handed to CSS as written, which understands all three.
    const host = await picker(
      'swatches="#ef4444, rgb(249 115 22), hsl(48 96% 53%), rgba(34,197,94,.5)"',
    )
    const swatches = [...(host.shadowRoot?.querySelectorAll('[part="swatch"]') ?? [])]
    expect(swatches).toHaveLength(4)
    // Painted from the string as given, so the browser resolves each syntax.
    expect(swatches[1]?.getAttribute('style')).toContain('rgb(249 115 22)')
    // And taken in the picker's own format, whatever the preset was written in.
    ;(swatches[2] as HTMLElement).click()
    await host.updateComplete
    // hsl(48 96% 53%) is rgb(250, 204, 20), and it survives the trip through the
    // HSB model the panel holds rather than landing a rounding step away.
    expect(host.value).toBe('#facc14')
  })

  test('the chosen preset is not marked with a ring, but is still announced', async () => {
    // A ring on one swatch is a focus ring in another color sitting there
    // permanently, and what the swatch was chosen for is already showing on the
    // chip. A screen reader has neither, so the option says it is selected.
    const host = await picker('default-value="#00ff00" swatches="#ff0000,#00ff00"')
    const swatches = [...(host.shadowRoot?.querySelectorAll('[part="swatch"]') ?? [])]
    expect(swatches.map((one) => one.getAttribute('aria-selected'))).toEqual(['false', 'true'])
  })

  test('the presets are a listbox with one tab stop, which the arrows move', async () => {
    const host = await picker('default-value="#00ff00" swatches="#ff0000,#00ff00,#0000ff"')
    const row = host.shadowRoot?.querySelector('[part="swatches"]') as HTMLElement
    const swatches = [...row.querySelectorAll<HTMLElement>('[part="swatch"]')]
    expect(row.getAttribute('role')).toBe('listbox')
    expect(swatches.map((one) => one.getAttribute('role'))).toEqual(['option', 'option', 'option'])
    expect(swatches.map((one) => one.getAttribute('tabindex'))).toEqual(['-1', '0', '-1'])
    const press = async (key: string): Promise<void> => {
      ;(host.shadowRoot?.activeElement ?? swatches[1])?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key }),
      )
      await host.updateComplete
    }
    swatches[1]?.focus()
    await press('ArrowRight')
    expect(host.shadowRoot?.activeElement).toBe(swatches[2])
    expect(swatches.map((one) => one.getAttribute('tabindex'))).toEqual(['-1', '-1', '0'])
    expect(host.value).toBe('#00ff00')
    await press('Home')
    expect(host.shadowRoot?.activeElement).toBe(swatches[0])
    swatches[0]?.click()
    await host.updateComplete
    expect(host.value).toBe('#ff0000')
    expect(swatches.map((one) => one.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ])
  })

  test('the opacity ramp is heard as a percentage', async () => {
    const host = await picker('alpha default-value="#ff000080"')
    const ramp = host.shadowRoot?.querySelector('[data-channel="alpha"]') as HTMLElement & {
      valueText?: string
    }
    expect(ramp.getAttribute('value-text')).toBe('50%')
    const german = await picker('alpha lang="de" default-value="#ff000080"')
    expect(
      german.shadowRoot?.querySelector('[data-channel="alpha"]')?.getAttribute('value-text'),
    ).toBe('50\u00a0%')
  })

  test('the chip copies the value, and says so for as long as it shows', async () => {
    const written: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          written.push(text)
          return Promise.resolve()
        },
      },
    })
    const host = await picker('default-value="#ff0000"')
    const said: string[] = []
    host.addEventListener('helix-copy', (event) => {
      said.push((event as CustomEvent<{ value: string }>).detail.value)
    })
    const sample = part(host, 'sample') as HTMLButtonElement
    sample.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await host.updateComplete
    expect(written).toEqual(['#ff0000'])
    expect(said).toEqual(['#ff0000'])
    expect(sample.hasAttribute('data-copied')).toBe(true)
    expect(sample.getAttribute('aria-label')).toBe('Copied')
    expect(hasState(host, 'copied')).toBe(true)
  })

  test('and a refused clipboard falls through to the older route', async () => {
    /* The modern API is gated in more places than it looks: an insecure origin,
       an unfocused document, and a Permissions Policy defaulting to `self`,
       which a sandboxed iframe is not. `execCommand` rides the gesture instead
       of asking for a permission, so it works where the other is refused, and a
       control that silently does nothing is indistinguishable from a broken one. */
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('NotAllowedError')) },
    })
    let copied: string | undefined
    const original = document.execCommand
    document.execCommand = ((command: string) => {
      if (command === 'copy') {
        copied = document.querySelector('textarea')?.value
        return true
      }
      return false
    }) as typeof document.execCommand

    const host = await picker('default-value="#ff0000"')
    const sample = part(host, 'sample') as HTMLButtonElement
    sample.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await host.updateComplete
    document.execCommand = original

    expect(copied).toBe('#ff0000')
    expect(sample.hasAttribute('data-copied')).toBe(true)
    // And nothing is left behind in the document.
    expect(document.querySelector('textarea')).toBeNull()
  })

  test('and there is nothing to copy from an empty picker', async () => {
    const host = await picker()
    expect((part(host, 'sample') as HTMLButtonElement).disabled).toBe(true)
  })

  test('the format toggle can be withheld', async () => {
    const host = await picker('no-format')
    expect(host.shadowRoot?.querySelector('[part="format"]')).toBeNull()
  })

  test('the footer is not drawn when it holds nothing', async () => {
    /* An empty box still takes its padding, which is a band of nothing under the
       ramps on a picker with no value, no tools and no presets.
     *
     * `no-eyedropper` as well: the eyedropper is offered where the platform has
     * one, so a browser with `EyeDropper` renders the tools group and the footer
     * holds it. Naming only two of the three things it can hold still passes
     * under happy-dom, which implements none of that API. */
    const host = await picker('no-eyedropper no-format no-value')
    expect(part(host, 'footer')?.childElementCount).toBe(0)
  })

  test('the value is stated as text, which is what completes a picker on a page', async () => {
    // A square and two ramps can build a color and cannot state one, and a
    // reader who already has a hex should not have to find it by dragging.
    const host = await picker('default-value="#ff0000"')
    expect((part(host, 'value') as HTMLInputElement).value).toBe('#ff0000')
  })

  test('and typed into, in any syntax', async () => {
    const host = await picker()
    const field = part(host, 'value') as HTMLInputElement
    field.value = 'rgb(0 255 0)'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await host.updateComplete
    /* Kept exactly as typed, whatever `format` says. The format is the shape
       this element writes when it produces a value; what a reader typed is
       already a value and rewriting it under them would move the caret. */
    expect(host.value).toBe('rgb(0 255 0)')
    expect(part(host, 'grid')?.getAttribute('style')).toContain('--color-picker-hue: 120')
  })

  test('and half-typed input does not throw the square around', async () => {
    /* `#00f` and `#00ff` are colors and `#00ff0` is not, so re-reading the
       square from the value on every keystroke walks it red, blue, red, green.
       The last whole color holds it until the next one arrives. */
    const host = await picker()
    const field = part(host, 'value') as HTMLInputElement
    const seen: string[] = []
    for (const text of ['#', '#0', '#00', '#00f', '#00ff', '#00ff0', '#00ff00']) {
      field.value = text
      field.dispatchEvent(new Event('input', { bubbles: true }))
      await host.updateComplete
      const style = part(host, 'grid')?.getAttribute('style') ?? ''
      seen.push(/--color-picker-hue: (\d+)/.exec(style)?.[1] ?? '?')
    }
    expect(seen).toEqual(['0', '0', '0', '240', '240', '240', '120'])
    expect(host.value).toBe('#00ff00')
  })

  test('and it can be withheld, for a picker whose value is stated elsewhere', async () => {
    const host = await picker('no-value')
    expect(host.shadowRoot?.querySelector('[part="value"]')).toBeNull()
  })

  describe('the mark on the eyedropper', () => {
    /* The control is offered only where the platform has an `EyeDropper`, and
       happy-dom has none, so the button never renders and neither does the
       slot. Stubbed rather than skipped: what is under test is the swap, and
       the gate is a different question that the specs above already ask. */
    const withEyeDropper = async (children = ''): Promise<HTMLElement> => {
      ;(globalThis as { EyeDropper?: unknown }).EyeDropper = class {}
      const host = await mount(
        `<helix-headless-color-picker>${children}</helix-headless-color-picker>`,
      )
      await settle(host as Parameters<typeof settle>[0])
      return host
    }

    afterEach(() => {
      ;(globalThis as { EyeDropper?: unknown }).EyeDropper = undefined
    })

    test('the dropper is a fallback, so a page can hand over its own icon set', async () => {
      const host = await withEyeDropper('<span slot="eyedropper-icon">pick</span>')
      expect(slotted(host, 'eyedropper-icon').length).toBe(1)
    })

    test('and draws its own where nothing is handed over', async () => {
      const host = await withEyeDropper()
      expect(slotted(host, 'eyedropper-icon').length).toBe(0)
      expect(part(host, 'eyedropper')).not.toBeNull()
    })

    test('says it is sampling while the eyedropper is open, as a state', async () => {
      let close: (picked: { sRGBHex: string }) => void = () => undefined
      ;(globalThis as { EyeDropper?: unknown }).EyeDropper = class {
        open(): Promise<{ sRGBHex: string }> {
          return new Promise((resolve) => {
            close = resolve
          })
        }
      }
      const host = (await mount(
        '<helix-headless-color-picker></helix-headless-color-picker>',
      )) as Color
      await host.updateComplete
      ;(part(host, 'eyedropper') as HTMLElement).click()
      await host.updateComplete
      expect(hasState(host, 'sampling')).toBe(true)
      close({ sRGBHex: '#00ff00' })
      await new Promise((resolve) => setTimeout(resolve, 0))
      await host.updateComplete
      expect(hasState(host, 'sampling')).toBe(false)
      expect(host.value).toBe('#00ff00')
    })
  })
})

describe('color picker in a form', () => {
  /* It extends `HelixFormElement`, takes `MixinControllerValue` and carries
     `name`, so a consumer writing one inside a form has every reason to expect
     an entry. It called `setFormValue` nowhere, so the form carried none: no
     error, nothing in the markup to look at, and a field silently missing from
     the submission. Both of its siblings in that composition position, Color
     Input and Slider, report. */
  test('reports the color under its name', async () => {
    const host = await picker('name="brand" value="#336699"')
    expect(formValue(host)).toBe('#336699')
  })

  test('and reports nothing at all rather than a blank when it holds no color', async () => {
    // `null` is a control that submits nothing and `''` is one that submits a
    // blank, and a picker with no color has not answered.
    const host = await picker('name="brand"')
    expect(formValue(host)).toBeNull()
  })

  test('and follows the reader', async () => {
    const host = await picker('name="brand" value="#ff0000"')
    await axis(host, 'brightness', 50)
    expect(formValue(host)).toBe(host.value)
  })
})

describe('a required color', () => {
  /* A color is exactly as requirable as a date, and the two pickers in the same
     composition position both check it. This one carried the property nowhere,
     so a form holding an unanswered required picker submitted, `:valid` true
     and the entry absent. */
  const internals = (host: HTMLElement): ElementInternals => internalsOf(host)

  test('with nothing chosen is missing', async () => {
    const host = await picker('name="brand" required')
    expect(internals(host).validity.valueMissing).toBe(true)
  })

  test('and is valid once a color is in it', async () => {
    const host = await picker('name="brand" required value="#336699"')
    expect(internals(host).validity.valid).toBe(true)
  })

  test('becomes valid as the reader answers, rather than at the next submit', async () => {
    const host = await picker('name="brand" required')
    await axis(host, 'brightness', 50)
    expect(internals(host).validity.valid).toBe(true)
  })

  test('a picker nobody required is never missing, whatever it holds', async () => {
    expect(internals(await picker('name="brand"')).validity.valid).toBe(true)
  })

  test('the message points at the square, which is where the answer is given', async () => {
    const host = await picker('required')
    expect(part(host, 'grid')).not.toBeNull()
    expect(internals(host).validationMessage).toBe('Choose a color.')
  })

  /* Measured before this: a picker standing in a form submitted `#00` and the
     form stayed valid. The picker draws no message, so reporting it as each
     keystroke arrives shows nothing until the form asks. */
  test('and a half-typed color is bad input, so a form does not submit it', async () => {
    const host = await picker('name="brand" required')
    const field = part(host, 'value') as HTMLInputElement
    field.value = '#00'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await host.updateComplete
    expect(internals(host).validity.badInput).toBe(true)
    field.value = '#00f'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await host.updateComplete
    expect(internals(host).validity.valid).toBe(true)
  })
})

/* Measured before this in Chromium: typed "nonsense" and a required picker
   its form refused both failed `checkValidity()` while `:state(invalid)` was
   off, no control carried `aria-invalid`, and nothing was said. Date Picker
   marked both. */
describe('an answer the picker refuses', () => {
  const internals = (host: HTMLElement): ElementInternals => internalsOf(host)

  const typeInto = async (host: Color, text: string, commit: boolean): Promise<void> => {
    const field = part(host, 'value') as HTMLInputElement
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    if (commit) {
      field.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await host.updateComplete
  }

  test('text that is not a color is marked and said once the reader leaves the field', async () => {
    const host = await picker('name="brand" default-value="#3366ff"')
    await typeInto(host, 'nonsense', false)
    expect(hasState(host, 'invalid')).toBe(false)
    expect(part(host, 'feedback')).toBeNull()
    await typeInto(host, 'nonsense', true)
    expect(internals(host).validity.badInput).toBe(true)
    expect(hasState(host, 'invalid')).toBe(true)
    expect(internals(host).ariaInvalid).toBe('true')
    const field = part(host, 'value') as HTMLInputElement
    expect(field.getAttribute('aria-invalid')).toBe('true')
    const message = part(host, 'feedback') as HTMLElement
    expect(message.textContent?.trim()).toBe(
      'Enter a color, like #ff0000, rgb(255 0 0) or hsl(0 100% 50%).',
    )
    /* Announced when it appears, as every field's feedback line is. It was a
       plain paragraph, which a screen reader heard only by moving to it. */
    expect(message.getAttribute('role')).toBe('alert')
    expect(field.getAttribute('aria-describedby')).toContain(message.id)
    /* The text stays where the reader can correct it, and the value and the
       form keep the last color, as a native number field keeps "12e". */
    expect(field.value).toBe('nonsense')
    expect(host.value).toBe('#3366ff')
    expect(formValue(host)).toBe('#3366ff')
    await typeInto(host, '#00ff00', true)
    expect(hasState(host, 'invalid')).toBe(false)
    expect(part(host, 'feedback')).toBeNull()
  })

  test('a form reset takes the text back to the color it resets to', async () => {
    const host = await picker('name="brand" default-value="#3366ff"')
    await typeInto(host, 'nonsense', true)
    ;(host as unknown as { formResetCallback(): void }).formResetCallback()
    await host.updateComplete
    expect((part(host, 'value') as HTMLInputElement).value).toBe('#3366ff')
    expect(internals(host).validity.valid).toBe(true)
    expect(hasState(host, 'invalid')).toBe(false)
  })

  test('a value set to text that is not a color is marked at once', async () => {
    const host = await picker('value="nope"')
    expect(hasState(host, 'invalid')).toBe(true)
    expect(part(host, 'grid-saturation')?.getAttribute('aria-invalid')).toBe('true')
  })

  test('a required picker with no color is marked once a form refuses it, and not before', async () => {
    const host = await picker('name="brand" required')
    expect(hasState(host, 'invalid')).toBe(false)
    ;(host as unknown as { reportValidity(): boolean }).reportValidity()
    await host.updateComplete
    expect(hasState(host, 'invalid')).toBe(true)
    expect(part(host, 'grid-saturation')?.getAttribute('aria-invalid')).toBe('true')
    expect((part(host, 'feedback') as HTMLElement).textContent?.trim()).toBe('Choose a color.')
  })
})

describe('a read-only color picker', () => {
  test('refuses the square, and the handle goes back where the value still is', async () => {
    /* The square is drawn from the model rather than from the value, so a
       refusal taken at `requestValue` alone would move the handle and leave the
       color behind it. */
    const host = await picker('readonly value="#ff0000"')
    await axis(host, 'brightness', 20)
    expect(host.value).toBe('#ff0000')
    expect((part(host, 'grid-brightness') as HTMLInputElement).value).toBe('100')
  })

  test('refuses a ramp, and puts that handle back too', async () => {
    const host = await picker('readonly value="#ff0000"')
    await ramp(host, 'hue', 200)
    expect(host.value).toBe('#ff0000')
    const slider = host.shadowRoot?.querySelector('[data-channel="hue"]') as unknown as {
      value: string
    }
    expect(slider.value).toBe('0')
  })

  test('refuses a preset', async () => {
    const host = await picker('readonly swatches="#00ff00" value="#ff0000"')
    ;(part(host, 'swatch') as HTMLElement).click()
    await host.updateComplete
    expect(host.value).toBe('#ff0000')
  })

  test('refuses the syntax toggle whole, that being a rewrite of the value', async () => {
    /* Half-refused, the toggle would say `rgb` over a hex it was no longer
       allowed to restate. */
    const host = await picker('format="hex" readonly value="#ff0000"')
    ;(part(host, 'format') as HTMLElement).click()
    await host.updateComplete
    expect(host.format).toBe('hex')
    expect(host.value).toBe('#ff0000')
  })

  test('refuses the eyedropper whole, rather than running one that cannot land', async () => {
    /* `helix-sample-start` is a request to whatever is holding this picker to
       get off the screen, and the sampler takes the pointer over the whole
       page. Gated at `move` alone, a read-only picker cleared the panel, ran
       the sampler, took a color from the reader and dropped it. */
    let opened = 0
    ;(globalThis as { EyeDropper?: unknown }).EyeDropper = class {
      open(): Promise<{ sRGBHex: string }> {
        opened += 1
        return Promise.resolve({ sRGBHex: '#00ff00' })
      }
    }
    try {
      const host = await picker('readonly value="#ff0000"')
      /* The control is offered only where the platform has an `EyeDropper`, and
         the read that decides is a second pass rather than the first. */
      await settle(host as Parameters<typeof settle>[0])
      let started = 0
      host.addEventListener('helix-sample-start', () => {
        started += 1
      })
      ;(part(host, 'eyedropper') as HTMLElement).click()
      await settle(host as Parameters<typeof settle>[0])
      expect(opened).toBe(0)
      expect(started).toBe(0)
      expect(host.value).toBe('#ff0000')
    } finally {
      ;(globalThis as { EyeDropper?: unknown }).EyeDropper = undefined
    }
  })

  test('draws both tools disabled, as each refuses its press', async () => {
    /* A read-only picker drew the toggle and the eyedropper as live buttons that
       did nothing when pressed (round 18). Time Picker's Now button is the
       precedent. */
    ;(globalThis as { EyeDropper?: unknown }).EyeDropper = class {}
    try {
      const host = await picker('readonly value="#ff0000"')
      await settle(host as Parameters<typeof settle>[0])
      expect(part(host, 'format')?.hasAttribute('disabled')).toBe(true)
      expect(part(host, 'eyedropper')?.hasAttribute('disabled')).toBe(true)
      host.removeAttribute('readonly')
      await host.updateComplete
      expect(part(host, 'format')?.hasAttribute('disabled')).toBe(false)
      expect(part(host, 'eyedropper')?.hasAttribute('disabled')).toBe(false)
    } finally {
      ;(globalThis as { EyeDropper?: unknown }).EyeDropper = undefined
    }
  })

  test('refuses a value asked for in script, which is the one seam every path comes through', async () => {
    const host = await picker('readonly value="#ff0000"')
    const asked = (host as unknown as { requestValue: (next: string) => boolean }).requestValue(
      '#00ff00',
    )
    expect(asked).toBe(false)
    expect(host.value).toBe('#ff0000')
  })

  test('marks the field read-only rather than disabling it, so the color can still be read', async () => {
    const host = await picker('readonly value="#ff0000"')
    const field = part(host, 'value') as HTMLInputElement
    expect(field.hasAttribute('readonly')).toBe(true)
    expect(field.disabled).toBe(false)
  })

  test('and still submits what it holds, which is the whole difference from disabled', async () => {
    const host = await picker('readonly name="brand" value="#ff0000"')
    expect(formValue(host)).toBe('#ff0000')
  })
})

/**
 * Drags a channel the way a reader does, on the slider's own range: the slider
 * asks with its `helix-before-change` first, and applies only if nobody refused.
 * `ramp` above starts after that request, which is how a slider's request
 * escaping the picker went unseen.
 */
const drag = async (host: Color, channel: string, to: number): Promise<void> => {
  const slider = host.shadowRoot?.querySelector(`[data-channel="${channel}"]`) as
    | (HTMLElement & { updateComplete: Promise<unknown> })
    | null
  await slider?.updateComplete
  const range = slider ? (part(slider, 'control') as HTMLInputElement) : null
  if (range) {
    range.value = String(to)
    range.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  }
  await host.updateComplete
}

describe('color picker channels', () => {
  test('a slider’s own request stays inside, so a consumer hears only colors', async () => {
    const host = await picker('value="#ff0000"')
    const said: string[] = []
    host.addEventListener('helix-before-change', (event) => {
      said.push(String((event as CustomEvent<{ value: unknown }>).detail.value))
    })
    await drag(host, 'hue', 120)
    expect(said.length).toBeGreaterThan(0)
    expect(said.every((value) => value.startsWith('#'))).toBe(true)
  })
})

/* Only in a real engine: the press is placed by the square's box, and happy-dom
   measures every box as zero, so the handler stops before it reads a point
   whether or not the picker is disabled. */
if (hasLayout()) {
  describe('a disabled color picker', () => {
    /* Measured before this: a click in the square of a disabled picker, by its
       own attribute or a disabled fieldset, changed its value. */
    test('takes no press in the square', async () => {
      const host = await picker('disabled default-value="#3366ff"')
      const grid = part(host, 'grid') as HTMLElement
      const box = grid.getBoundingClientRect()
      grid.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          clientX: box.left + box.width / 4,
          clientY: box.top + box.height / 4,
        }),
      )
      await host.updateComplete
      expect(host.value).toBe('#3366ff')
    })
  })

  describe('a drag in the square', () => {
    test('is a state while the pointer is down, for a stylesheet to draw the handle by', async () => {
      const host = await picker('default-value="#3366ff"')
      const grid = part(host, 'grid') as HTMLElement
      const box = grid.getBoundingClientRect()
      const at = { bubbles: true, clientX: box.left + 10, clientY: box.top + 10, pointerId: 1 }
      grid.dispatchEvent(new PointerEvent('pointerdown', at))
      await host.updateComplete
      expect(hasState(host, 'dragging')).toBe(true)
      grid.dispatchEvent(new PointerEvent('pointerup', at))
      await host.updateComplete
      expect(hasState(host, 'dragging')).toBe(false)
    })
  })
}

describe('the square from the keyboard', () => {
  const key = async (host: Color, name: string, shiftKey = false): Promise<void> => {
    part(host, 'grid-saturation')?.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: name, shiftKey }),
    )
    await host.updateComplete
  }

  const reading = (host: Color): [number, number] => [
    Number((part(host, 'grid-saturation') as HTMLInputElement).value),
    Number((part(host, 'grid-brightness') as HTMLInputElement).value),
  ]

  /* Measured before this: on the saturation input, where focus lands, ArrowUp
     moved the handle sideways, a native range mapping every arrow to its one
     axis. */
  test('moves brightness up and down, and saturation along', async () => {
    const host = await picker('default-value="hsl(0 50% 50%)"')
    const [saturation, brightness] = reading(host)
    await key(host, 'ArrowUp')
    expect(reading(host)).toEqual([saturation, brightness + 1])
    await key(host, 'ArrowRight')
    expect(reading(host)).toEqual([saturation + 1, brightness + 1])
  })

  /* Measured before this: Shift with an arrow moved one, and Home and End
     were the saturation input's own, which put saturation at its ends. */
  test('moves ten with Shift, and saturation ten with Home and End', async () => {
    const host = await picker('default-value="hsl(0 50% 50%)"')
    const [saturation, brightness] = reading(host)
    await key(host, 'ArrowDown', true)
    expect(reading(host)).toEqual([saturation, brightness - 10])
    await key(host, 'ArrowLeft', true)
    expect(reading(host)).toEqual([saturation - 10, brightness - 10])
    await key(host, 'End')
    expect(reading(host)).toEqual([saturation, brightness - 10])
    await key(host, 'Home')
    expect(reading(host)).toEqual([saturation - 10, brightness - 10])
  })

  test('is one tab stop', async () => {
    const host = await picker()
    expect(part(host, 'grid-brightness')?.getAttribute('tabindex')).toBe('-1')
    expect(part(host, 'grid-saturation')?.hasAttribute('tabindex')).toBe(false)
  })
})

describe('when a color picker says the color changed', () => {
  test('`input` as it moves, and `change` once it settles', async () => {
    const host = await picker()
    const log: string[] = []
    for (const name of ['input', 'change']) {
      host.addEventListener(name, () => log.push(name))
    }
    await axis(host, 'saturation', 20)
    await axis(host, 'saturation', 30)
    expect(log).toEqual(['input', 'input'])
    part(host, 'grid-saturation')?.dispatchEvent(new Event('change'))
    expect(log).toEqual(['input', 'input', 'change'])
  })
})

describe('the tools of a color picker', () => {
  /* The two buttons are Helix buttons, which name their inner button from
     `label`. Measured before this: an `aria-label` on the host left the
     eyedropper unnamed and the syntax toggle named "hex". */
  test('name their buttons through `label`', async () => {
    const host = await picker()
    const format = part(host, 'format') as HTMLElement & { label: string }
    expect(format.label).toBe('Syntax: hex. Change it.')
  })
})

/* Only in a real engine, which gives a form-associated host its labels and
   reflects element references. A page's `<label for>` reached no node a reader
   lands on: the host had no role, and only the sliders had names. */
if (hasLayout()) {
  describe('a color picker a page labels', () => {
    test('is a group named by that label, and has no role without one', async () => {
      const label = await mount(
        '<label for="tint">Tint</label><helix-headless-color-picker id="tint"></helix-headless-color-picker><helix-headless-color-picker></helix-headless-color-picker>',
      )
      const [named, bare] = [
        ...(label.parentElement?.querySelectorAll('helix-headless-color-picker') ?? []),
      ] as unknown as (HTMLElement & {
        internals: ElementInternals & { ariaLabelledByElements: Element[] | null }
        updateComplete: Promise<unknown>
      })[]
      await named?.updateComplete
      await bare?.updateComplete
      expect(internalsOf(named).role).toBe('group')
      expect(internalsOf(named).ariaLabelledByElements?.map((one) => one.textContent)).toEqual([
        'Tint',
      ])
      expect(internalsOf(bare).role).toBeNull()
    })
  })
}

describe('a color, said by its name', () => {
  /* React Aria names a color where Helix said only numbers: "Saturation 80%,
     Brightness 100%" told a reader where the handle was and not what it showed,
     and a preset was read out as its CSS. */
  test('the square says the name after both numbers', async () => {
    const host = await picker('value="#ff0000"')
    const saturation = part(host, 'grid-saturation') as HTMLInputElement
    const brightness = part(host, 'grid-brightness') as HTMLInputElement
    expect(saturation.getAttribute('aria-valuetext')).toBe(
      'Saturation 100%, Brightness 100%, vibrant red',
    )
    expect(brightness.getAttribute('aria-valuetext')).toBe(
      'Brightness 100%, Saturation 100%, vibrant red',
    )
    await axis(host, 'brightness', 40)
    expect(saturation.getAttribute('aria-valuetext')).toContain('Brightness 40%, dark red')
  })

  test('the hue ramp says the hue it paints, even over a gray', async () => {
    const host = await picker('value="#808080"')
    const hue = host.shadowRoot?.querySelector('[data-channel="hue"]') as HTMLElement
    expect(hue.getAttribute('value-text')).toBe('{value}, red')
    await ramp(host, 'hue', 225)
    expect(hue.getAttribute('value-text')).toBe('{value}, cyan blue')
  })

  test('a transparent color says how transparent', async () => {
    const host = await picker('alpha value="#ff000080"')
    expect(part(host, 'grid-saturation')?.getAttribute('aria-valuetext')).toContain(
      'vibrant red, 50% transparent',
    )
  })

  test('color-words speaks the names in the words a page gives', async () => {
    const host = await picker(
      `value="#ff0000" swatches="#0000ff" color-words='{"red": "Rot", "blue": "Blau", "vibrant": "kräftiges", "dark": "dunkles", "colorName": "{lightness} {chroma} {hue}"}'`,
    )
    expect(part(host, 'grid-saturation')?.getAttribute('aria-valuetext')).toBe(
      'Saturation 100%, Brightness 100%, kräftiges rot',
    )
    expect(part(host, 'swatch')?.getAttribute('aria-label')).toBe('dunkles kräftiges blau')
  })
})

describe('color-words that do not parse', () => {
  /* Lit's `Object` converter read a typo as `null`, and the next read of a
     word off it threw, so the picker drew nothing. */
  test('are no words, so the picker draws and says its own', async () => {
    const host = await picker(`value="#ff0000" color-words="oops"`)
    expect((host as unknown as { colorWords: unknown }).colorWords).toEqual({})
    expect(part(host, 'grid-saturation')?.getAttribute('aria-valuetext')).toBe(
      'Saturation 100%, Brightness 100%, vibrant red',
    )
  })
})

describe('the square named with the picker', () => {
  test('says the picker’s own name before each axis, where the picker has one', async () => {
    const named = await picker('aria-label="Brand"')
    expect(part(named, 'grid-saturation')?.getAttribute('aria-label')).toBe('Brand, Saturation')
    expect(part(named, 'grid-brightness')?.getAttribute('aria-label')).toBe('Brand, Brightness')
    const bare = await picker()
    expect(part(bare, 'grid-saturation')?.getAttribute('aria-label')).toBe('Saturation')
  })

  /* The ramps and the number fields said the channel alone, so two pickers on
     a page gave two sliders named "Hue", measured in Chromium's tree. */
  test('and before every other channel: the ramps and the number fields', async () => {
    const named = await picker('label="Brand color" alpha channel-fields format="hsl"')
    const ramps = [...(named.shadowRoot?.querySelectorAll('[part="channel"]') ?? [])].map((ramp) =>
      ramp.getAttribute('label'),
    )
    expect(ramps).toEqual(['Brand color, Hue', 'Brand color, Opacity'])
    const fields = [...(named.shadowRoot?.querySelectorAll('[part="field-input"]') ?? [])].map(
      (field) => field.getAttribute('aria-label'),
    )
    expect(fields).toEqual([
      'Brand color, Hue',
      'Brand color, Saturation',
      'Brand color, Lightness',
      'Brand color, Opacity',
    ])
    const bare = await picker('channel-fields')
    expect(part(bare, 'channel')?.getAttribute('label')).toBe('Hue')
    expect(part(bare, 'field-input')?.hasAttribute('aria-label')).toBe(false)
  })
})

describe('a number field for each channel', () => {
  const fields = (host: HTMLElement): HTMLInputElement[] => [
    ...(host.shadowRoot?.querySelectorAll<HTMLInputElement>('[part="field-input"]') ?? []),
  ]
  const names = (host: HTMLElement): string[] =>
    [...(host.shadowRoot?.querySelectorAll('[part="field-label"]') ?? [])].map(
      (label) => label.textContent?.trim() ?? '',
    )
  const typeInto = async (host: Color, field: HTMLInputElement, text: string): Promise<void> => {
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await host.updateComplete
  }

  test('is not drawn unless asked for', async () => {
    expect(part(await picker('value="#ff0000"'), 'fields')).toBeNull()
  })

  test('is red, green and blue for hex, named by the words a page gives', async () => {
    const host = await picker('channel-fields value="#ff0000" green-label="Grün"')
    expect(names(host)).toEqual(['Red', 'Grün', 'Blue'])
    expect(fields(host).map((one) => one.value)).toEqual(['255', '0', '0'])
    expect(fields(host).map((one) => one.max)).toEqual(['255', '255', '255'])
  })

  test('a number typed into one moves the color, in the picker’s syntax', async () => {
    const host = await picker('channel-fields value="#ff0000"')
    let changes = 0
    host.addEventListener('change', () => changes++)
    await typeInto(host, fields(host)[1] as HTMLInputElement, '128')
    expect(host.value).toBe('#ff8000')
    expect(changes).toBe(1)
  })

  test('is hue, saturation and lightness for hsl, with the opacity where alpha is on', async () => {
    const host = await picker('channel-fields alpha format="hsl" value="hsla(0, 100%, 50%, 0.5)"')
    expect(names(host)).toEqual(['Hue', 'Saturation', 'Lightness', 'Opacity'])
    await typeInto(host, fields(host)[2] as HTMLInputElement, '25')
    expect(host.value).toBe('hsla(0, 100%, 25%, 0.5)')
  })

  test('is lightness, chroma and hue for oklch, in decimals, and brightness for hsb', async () => {
    const host = await picker('channel-fields format="oklch" value="oklch(62.8% 0.258 29.2)"')
    expect(names(host)).toEqual(['Lightness', 'Chroma', 'Hue'])
    expect(fields(host).map((one) => one.step)).toEqual(['0.1', '0.001', '0.1'])
    expect(fields(host)[1]?.inputMode).toBe('decimal')
    await typeInto(host, fields(host)[1] as HTMLInputElement, '0.1')
    expect(host.value).toBe('oklch(62.8% 0.1 29.2)')
    const model = await picker('channel-fields format="hsb" value="hsb(0, 100%, 100%)"')
    expect(names(model)).toEqual(['Hue', 'Saturation', 'Brightness'])
  })

  test('a number out of range is put back inside it, and an empty field moves nothing', async () => {
    const host = await picker('channel-fields value="#ff0000"')
    await typeInto(host, fields(host)[2] as HTMLInputElement, '999')
    expect(host.value).toBe('#ff00ff')
    expect(fields(host)[2]?.value).toBe('255')
    await typeInto(host, fields(host)[0] as HTMLInputElement, '')
    expect(host.value).toBe('#ff00ff')
  })
})

describe('the message under a color picker', () => {
  test('shows `feedback`, describes the square and the value by it, and is a verdict', async () => {
    const host = await picker('value="#ff0000" feedback="Pick a darker red"')
    const message = host.shadowRoot?.querySelector('[part="feedback"]') as HTMLElement
    expect(message.textContent?.trim()).toBe('Pick a darker red')
    expect(
      host.shadowRoot?.querySelector('[part="grid-saturation"]')?.getAttribute('aria-describedby'),
    ).toBe(message.id)
    const internals = internalsOf(host)
    expect(internals.validity.customError).toBe(true)
    expect(internals.validationMessage).toBe('Pick a darker red')
  })

  test('marks the picker invalid to a reader and to CSS, as a field’s `feedback` does', async () => {
    const host = await picker('value="#ff0000" feedback="Pick a darker red"')
    const internals = internalsOf(host)
    expect(part(host, 'grid-saturation')?.getAttribute('aria-invalid')).toBe('true')
    expect(part(host, 'grid-brightness')?.getAttribute('aria-invalid')).toBe('true')
    expect(part(host, 'value')?.getAttribute('aria-invalid')).toBe('true')
    expect(internals.ariaInvalid).toBe('true')
    expect(hasState(host, 'invalid')).toBe(true)
    ;(host as unknown as { feedback: string }).feedback = ''
    await host.updateComplete
    expect(part(host, 'grid-saturation')?.hasAttribute('aria-invalid')).toBe(false)
    expect(hasState(host, 'invalid')).toBe(false)
  })

  test('is not drawn while there is none', async () => {
    const host = await picker('value="#ff0000"')
    expect(host.shadowRoot?.querySelector('[part="feedback"]')).toBeNull()
    expect(
      host.shadowRoot?.querySelector('[part="grid-saturation"]')?.hasAttribute('aria-describedby'),
    ).toBe(false)
  })
})

describe('a preset taken', () => {
  test('is written with its own numbers, not a rounding step away', async () => {
    const host = await picker('swatches="#00aa00, rgb(10 20 30)"')
    const swatches = [...(host.shadowRoot?.querySelectorAll<HTMLElement>('[part="swatch"]') ?? [])]
    swatches[0]?.click()
    await host.updateComplete
    expect(host.value).toBe('#00aa00')
    swatches[1]?.click()
    await host.updateComplete
    expect(host.value).toBe('#0a141e')
    const rgb = await picker('format="rgb" alpha swatches="#00aa0080"')
    ;(part(rgb, 'swatch') as HTMLElement).click()
    await rgb.updateComplete
    expect(rgb.value).toBe('rgba(0, 170, 0, 0.5)')
  })
})

/** An element inside a page section written in `lang`, which names no locale of its own. */
const inLang = async <T extends HTMLElement>(lang: string, markup: string): Promise<T> => {
  document.body.innerHTML = `<div lang="${lang}">${markup}</div>`
  const element = document.body.firstElementChild?.firstElementChild as T & {
    updateComplete: Promise<unknown>
  }
  await element.updateComplete
  return element
}

describe('a color picker in a page written in another language', () => {
  test('speaks its percentages in the page’s language', async () => {
    const host = await inLang(
      'de',
      '<helix-headless-color-picker alpha default-value="#ff000080"></helix-headless-color-picker>',
    )
    expect(
      host.shadowRoot?.querySelector('[data-channel="alpha"]')?.getAttribute('value-text'),
    ).toBe('50\u00a0%')
  })
})

describe('a color picker with a hue wheel', () => {
  test('turns the hue on a ring round the square, in place of the ramp', async () => {
    const host = await picker('wheel aria-label="Brand" value="#ff0000"')
    const ring = part(host, 'wheel') as HTMLElement
    expect(ring.contains(part(host, 'grid'))).toBe(true)
    expect(host.shadowRoot?.querySelector('[data-channel="hue"]')).toBeNull()
    const hue = part(host, 'wheel-hue') as HTMLInputElement
    expect(hue.getAttribute('aria-label')).toBe('Brand, Hue')
    expect(hue.getAttribute('aria-valuetext')).toMatch(/^0, /)
    expect(hue.getAttribute('dir')).toBe('ltr')
    hue.value = '120'
    hue.dispatchEvent(new Event('input', { bubbles: true }))
    await host.updateComplete
    expect(host.value).toBe('#00ff00')
    expect(hue.getAttribute('aria-valuetext')).toMatch(/^120, /)
  })

  test('keeps its ramp without `wheel`', async () => {
    const host = await picker('value="#ff0000"')
    expect(part(host, 'wheel')).toBeNull()
    expect(host.shadowRoot?.querySelector('[data-channel="hue"]')).not.toBeNull()
  })
})

describe('the square’s vertical axis', () => {
  /* Both axes were horizontal ranges, so the brightness slider said it ran
     sideways while it moved up and down. */
  test('is a vertical range, its maximum at the top', async () => {
    const host = await picker()
    const brightness = part(host, 'grid-brightness') as HTMLInputElement
    expect(brightness.style.writingMode).toBe('vertical-lr')
    expect(brightness.style.direction).toBe('rtl')
    expect((part(host, 'grid-saturation') as HTMLInputElement).style.writingMode).toBe('')
  })
})

/* Web Awesome's and Shoelace's pickers take a label and a hint, and this one
   was named only by a page's `<label for>` or its `aria-label`. */
describe('a color picker with a label and a hint', () => {
  test('shows the label, is a group by that name, and the square says it first', async () => {
    const host = await picker('label="Brand color" value="#ff0000"')
    expect((part(host, 'label') as HTMLElement | null)?.hidden).toBe(false)
    expect(part(host, 'label')?.textContent?.trim()).toBe('Brand color')
    expect(internalsOf(host).role).toBe('group')
    expect(internalsOf(host).ariaLabel).toBe('Brand color')
    expect(part(host, 'grid-saturation')?.getAttribute('aria-label')).toBe(
      'Brand color, Saturation',
    )
  })

  test('shows the hint, and the square and the value are described by it', async () => {
    const host = await picker('hint="Used for links" value="#ff0000" feedback="Too bright"')
    expect((part(host, 'hint') as HTMLElement | null)?.hidden).toBe(false)
    expect(part(host, 'grid-saturation')?.getAttribute('aria-describedby')).toBe('hint feedback')
    expect(part(host, 'value')?.getAttribute('aria-describedby')).toBe('hint feedback')
  })

  test('takes richer content in the label and hint slots', async () => {
    const host = await picker('value="#ff0000"')
    host.innerHTML = '<span slot="label">Accent</span><span slot="hint"><b>Any</b> color</span>'
    for (const slot of host.shadowRoot?.querySelectorAll('slot') ?? []) {
      slot.dispatchEvent(new Event('slotchange'))
    }
    await host.updateComplete
    expect((part(host, 'label') as HTMLElement | null)?.hidden).toBe(false)
    expect(internalsOf(host).ariaLabel).toBe('Accent')
    expect((part(host, 'hint') as HTMLElement | null)?.hidden).toBe(false)
  })

  test('and without either, draws neither and stays without a role', async () => {
    const host = await picker('value="#ff0000"')
    expect((part(host, 'label') as HTMLElement | null)?.hidden).toBe(true)
    expect((part(host, 'hint') as HTMLElement | null)?.hidden).toBe(true)
    expect(internalsOf(host).role).toBeFalsy()
    expect(part(host, 'grid-saturation')?.hasAttribute('aria-describedby')).toBe(false)
  })
})
