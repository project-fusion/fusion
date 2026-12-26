import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  formValue,
  hasState,
  internalsOf,
  mount,
  part,
  realInput,
  registerDom,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Field = HTMLElement & {
  stepDown(count?: number | boolean): void
  stepUp(count?: number | boolean): void
  updateComplete: Promise<unknown>
  value: string
}

const field = async (attrs = ''): Promise<Field> => {
  const host = (await mount(
    `<helix-headless-number-input label="Guests" ${attrs}></helix-headless-number-input>`,
  )) as Field
  await host.updateComplete
  return host
}

const control = (host: HTMLElement): HTMLInputElement => part(host, 'control') as HTMLInputElement

const type = async (host: Field, text: string): Promise<void> => {
  const input = control(host)
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await host.updateComplete
}

describe('input number', () => {
  test('the field is text, so the element can see what was typed', async () => {
    /* Measured against a real browser before this was written: `type=number`
       given "12e" reports `.value === ""`, so a controlled value is destroyed by
       a keystroke and there is nothing left to correct or report. Wheeling over
       a focused one changed 5 to 4, and `selectionStart` is `null`, so the caret
       cannot be managed at all. `inputmode` keeps the phone keypad, which is the
       one thing `type=number` was giving. */
    const host = await field()
    expect(control(host).getAttribute('type')).toBe('text')
    expect(control(host).getAttribute('inputmode')).toBe('numeric')
  })

  test('it announces itself as a number in a range, not a line of text', async () => {
    const host = await field('default-value="4" max="10" min="1"')
    const input = control(host)
    expect(input.getAttribute('role')).toBe('spinbutton')
    expect(input.getAttribute('aria-valuemin')).toBe('1')
    expect(input.getAttribute('aria-valuemax')).toBe('10')
    expect(input.getAttribute('aria-valuenow')).toBe('4')
  })

  /* React Aria's NumberField puts the field and its buttons in a group and
     calls the field a number field; this said neither. */
  test('the field and its buttons are a group, and the field is called a number field', async () => {
    const host = await field()
    expect(part(host, 'field')?.getAttribute('role')).toBe('group')
    /* Named by the label, as React Aria's group is. It had no name. */
    expect(part(host, 'field')?.getAttribute('aria-labelledby')).toBe(part(host, 'label')?.id ?? '')
    expect(control(host).getAttribute('aria-roledescription')).toBe('number field')
    host.setAttribute('role-label', 'Zahlenfeld')
    await host.updateComplete
    expect(control(host).getAttribute('aria-roledescription')).toBe('Zahlenfeld')
    host.setAttribute('role-label', '')
    await host.updateComplete
    expect(control(host).hasAttribute('aria-roledescription')).toBe(false)
  })

  test('an icon of your own replaces each stepper glyph', async () => {
    const host = await field()
    for (const name of ['decrement', 'increment']) {
      const slot = part(host, name)?.querySelector(`slot[name="${name}-icon"]`)
      expect(slot?.querySelector(`[part="${name}-mark"]`)).not.toBeNull()
    }
  })

  test('steps by whole steps', async () => {
    const host = await field('default-value="10" step="5"')
    host.stepUp()
    await host.updateComplete
    expect(host.value).toBe('15')
    host.stepDown()
    host.stepDown()
    await host.updateComplete
    expect(host.value).toBe('5')
  })

  test('a step lands on the grid, anchored at min', async () => {
    // `min="1" step="2"` gives 1, 3, 5 rather than 0, 2, 4.
    const host = await field('default-value="1" min="1" step="2"')
    host.stepUp()
    await host.updateComplete
    expect(host.value).toBe('3')
  })

  test('a fractional step does not leak binary floating point', async () => {
    /* Stepping 0.1 from 0.2 is 0.30000000000000004 in a double, and putting
       that in a field is the kind of thing a reader screenshots. */
    const host = await field('default-value="0.2" step="0.1"')
    host.stepUp()
    await host.updateComplete
    expect(host.value).toBe('0.3')
  })

  test('stepping stops at the bounds', async () => {
    const host = await field('default-value="9" max="10" min="0"')
    host.stepUp()
    host.stepUp()
    host.stepUp()
    await host.updateComplete
    expect(host.value).toBe('10')
  })

  test('the spent stepper is disabled and stays in the row', async () => {
    // A stepper that loses a button at the end of its range changes width, and
    // the field beside it moves with it.
    const host = await field('default-value="0" max="10" min="0"')
    expect((part(host, 'decrement') as HTMLButtonElement).disabled).toBe(true)
    expect((part(host, 'increment') as HTMLButtonElement).disabled).toBe(false)
  })

  test('an empty field steps from min, not from zero', async () => {
    // Stepping to 0 in a field with `min="1"` would be out of range before the
    // reader had typed anything.
    const host = await field('min="1"')
    host.stepUp()
    await host.updateComplete
    expect(host.value).toBe('1')
  })

  test('typing is not clamped, because a reader is mid-number', async () => {
    /* A reader typing "12" is at "1" for one keystroke, and a field with
       `min="10"` that corrected them at that moment could never be typed into. */
    const host = await field('min="10"')
    await type(host, '1')
    expect(host.value).toBe('1')
  })

  test('and leaving the field is where it becomes a number', async () => {
    const host = await field('min="10"')
    await type(host, '1')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('10')
  })

  test('a blank field stays blank on the way out', async () => {
    // An empty optional field is a legitimate answer, and filling it with `min`
    // would put a number in a form the reader never gave.
    const host = await field('min="10"')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('')
  })

  test('text that is not a number is kept, and marked wrong rather than erased', async () => {
    /* Clearing the field instead leaves a reader who typed "12e" and tabbed
       away looking at nothing, with no word about why, over what is likeliest a
       fat finger on a number they had almost finished. The field is already
       `badInput`, so it shows as wrong and the form refuses it: destroying the
       evidence of a mistake is not the same as preventing one. */
    const host = await field()
    await type(host, '12e')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('12e')
    const internals = internalsOf(host)
    expect(internals.validity.badInput).toBe(true)
  })
})

describe('input number keyboard', () => {
  const press = async (host: Field, key: string): Promise<void> => {
    control(host).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }),
    )
    await host.updateComplete
  }

  test('the arrows step, and page steps ten', async () => {
    const host = await field('default-value="20"')
    await press(host, 'ArrowUp')
    expect(host.value).toBe('21')
    await press(host, 'ArrowDown')
    await press(host, 'ArrowDown')
    expect(host.value).toBe('19')
    await press(host, 'PageUp')
    expect(host.value).toBe('29')
  })

  /* A step is written by script, so the field's own `change`, which comes on
     blur for what was typed, never arrives for one. Found running the events
     example: three presses of the plus reached a `change` listener as nothing. */
  test('a step commits, however it was taken', async () => {
    const host = await field('default-value="5" max="99"')
    let committed = 0
    host.addEventListener('change', () => {
      committed += 1
    })
    await press(host, 'ArrowUp')
    ;(part(host, 'increment') as HTMLElement).click()
    await host.updateComplete
    await press(host, 'End')
    expect(host.value).toBe('99')
    expect(committed).toBe(3)
  })

  test('and one that moved nothing, or was refused, commits nothing', async () => {
    const host = await field('default-value="99" max="99"')
    let committed = 0
    host.addEventListener('change', () => {
      committed += 1
    })
    await press(host, 'ArrowUp')
    host.addEventListener('helix-before-change', (event) => event.preventDefault())
    await press(host, 'ArrowDown')
    expect(host.value).toBe('99')
    expect(committed).toBe(0)
  })

  test('Home and End go to the bounds', async () => {
    const host = await field('default-value="5" max="99" min="1"')
    await press(host, 'End')
    expect(host.value).toBe('99')
    await press(host, 'Home')
    expect(host.value).toBe('1')
  })

  test('and are left to the text field where there is no bound to go to', async () => {
    // Without one they are the field's own keys, and moving the caret to the
    // start of the number is what a reader pressing them meant.
    const host = await field('default-value="5"')
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Home' })
    control(host).dispatchEvent(event)
    await host.updateComplete
    expect(event.defaultPrevented).toBe(false)
    expect(host.value).toBe('5')
  })

  test('the arrows are taken, or they scroll the page instead', async () => {
    const host = await field('default-value="5"')
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowUp' })
    control(host).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  test('a read-only field reads its value and refuses to move', async () => {
    const host = await field('default-value="5" readonly')
    await press(host, 'ArrowUp')
    expect(host.value).toBe('5')
  })
})

describe('a held stepper button', () => {
  const press = (button: Element, type: string): void => {
    button.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1 }))
  }

  /* A press stepped once however long it was held, where React Aria's
     NumberField steps again after 400 milliseconds and every 60 after that. */
  test('steps at once, and again while it is held', async () => {
    const host = await field('default-value="1"')
    const up = part(host, 'increment') as HTMLElement
    press(up, 'pointerdown')
    expect(host.value).toBe('2')
    await new Promise((resolve) => setTimeout(resolve, 540))
    press(up, 'pointerup')
    up.click()
    const held = Number(host.value)
    expect(held).toBeGreaterThanOrEqual(3)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(Number(host.value)).toBe(held)
  })

  test('and a click with no press before it steps once', async () => {
    const host = await field('default-value="1"')
    ;(part(host, 'decrement') as HTMLElement).click()
    expect(host.value).toBe('0')
  })
})

describe('input number validity', () => {
  test('a read-only field is not missing, however empty and however required', async () => {
    /* The platform exempts a read-only control from validation, and the
       reader could not fill this one, so a form holding it could never send. */
    const host = await field('readonly required')
    expect(internalsOf(host).validity.valueMissing).not.toBe(true)
  })

  test('reports its value to the form', async () => {
    const host = await field('default-value="7" name="guests"')
    expect(formValue(host)).toBe('7')
  })

  /* The form held the text as typed until the field settled it, so a form
     read while the field had focus got `$2,500.50`, and text that was no
     number at all. */
  test('while typing, the form holds the number the text reads as, and no text that is not one', async () => {
    const host = await field(
      `name="price" locale="en-US" format-options='{"style":"currency","currency":"USD"}'`,
    )
    control(host).dispatchEvent(new Event('focus'))
    await type(host, '$2,500.50')
    expect(host.value).toBe('$2,500.50')
    expect(formValue(host)).toBe('2500.5')
    await type(host, '0.50')
    expect(formValue(host)).toBe('0.50')
    await type(host, '12e')
    expect(formValue(host)).toBe('')
  })

  test('a value under the floor is a range underflow, in the platform’s words', async () => {
    /* Computed here rather than copied off the field, which is the one place
       this differs from `Input`: the field is text, so the browser has no
       opinion about whether it is a number in range. A consumer reading
       `validity.rangeUnderflow` still finds what they expect. */
    const host = await field('min="10"')
    await type(host, '4')
    const internals = internalsOf(host)
    expect(internals.validity.rangeUnderflow).toBe(true)
  })

  test('a value over the ceiling is a range overflow', async () => {
    const host = await field('max="10"')
    await type(host, '40')
    const internals = internalsOf(host)
    expect(internals.validity.rangeOverflow).toBe(true)
  })

  test('text that is not a number is bad input', async () => {
    const host = await field()
    await type(host, 'abc')
    const internals = internalsOf(host)
    expect(internals.validity.badInput).toBe(true)
  })

  test('and a number in range is valid', async () => {
    const host = await field('max="10" min="1"')
    await type(host, '5')
    const internals = internalsOf(host)
    expect(internals.validity.valid).toBe(true)
  })
})

describe('number input scrub', () => {
  const drag = async (host: HTMLElement, dx: number, keys: Partial<PointerEventInit> = {}) => {
    const grip = part(host, 'label') as HTMLElement
    /* happy-dom has no pointer capture, so the handlers' own guard would refuse
       every move. Stubbed to the two answers the component asks for, which is
       the smallest thing that lets the arithmetic be tested at all; whether a
       real capture holds through a drag is a browser question and is asked in
       the geometry block. */
    let held = false
    grip.setPointerCapture = () => {
      held = true
    }
    grip.hasPointerCapture = () => held
    grip.releasePointerCapture = () => {
      held = false
    }
    grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, pointerId: 1 }))
    grip.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX: dx, pointerId: 1, ...keys }),
    )
    grip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: dx, pointerId: 1 }))
    await (host as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete
  }

  const scrubField = async (attrs: string) =>
    mount(`<helix-headless-number-input label="N" scrub ${attrs}></helix-headless-number-input>`)

  /* The group around the steppers is named by the label's id, and the label
     `scrub` draws had none: Chromium reported the group with no name. */
  test('the label it grips still names the group', async () => {
    const host = await scrubField('')
    const label = part(host, 'label') as HTMLElement
    const group = part(host, 'field') as HTMLElement
    expect(label.id).not.toBe('')
    expect(group.getAttribute('aria-labelledby')).toBe(label.id)
  })

  test('a label without `scrub` does not move the value', async () => {
    /* The part is there either way, because every field has a label. What
       `scrub` decides is whether a press on it does anything, so this asks the
       value rather than asking whether an element exists. */
    const host = await mount(
      '<helix-headless-number-input label="N" default-value="10"></helix-headless-number-input>',
    )
    await drag(host, 40)
    expect((host as HTMLElement & { value: string }).value).toBe('10')
  })

  /* Zag's number input has a scrubber part a stylesheet can mark while it is
     held; here the label is the grip, and the host says it is being dragged. */
  test('says it is being dragged as a state, from the press to the release', async () => {
    const host = await scrubField('default-value="10" step="1"')
    const grip = part(host, 'label') as HTMLElement
    let held = false
    grip.setPointerCapture = () => {
      held = true
    }
    grip.hasPointerCapture = () => held
    grip.releasePointerCapture = () => {
      held = false
    }
    grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, pointerId: 1 }))
    expect(hasState(host, 'scrubbing')).toBe(true)
    grip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 0, pointerId: 1 }))
    expect(hasState(host, 'scrubbing')).toBe(false)
  })

  test('four pixels is one step', async () => {
    const host = await scrubField('default-value="10" step="1"')
    await drag(host, 12)
    expect((host as HTMLElement & { value: string }).value).toBe('13')
  })

  test('dragging back goes down', async () => {
    const host = await scrubField('default-value="10" step="1"')
    await drag(host, -20)
    expect((host as HTMLElement & { value: string }).value).toBe('5')
  })

  test('shift takes the large step', async () => {
    const host = await scrubField('default-value="0" step="1" large-step="10"')
    await drag(host, 8, { shiftKey: true })
    expect((host as HTMLElement & { value: string }).value).toBe('20')
  })

  test('alt keeps the step and lengthens the travel', async () => {
    /* The same 16 pixels: four steps at the normal pitch, one when fine. Fine
       must never reach a value between the steps, or the drag could produce a
       number the arrow keys cannot. */
    const host = await scrubField('default-value="0" step="1"')
    await drag(host, 16, { altKey: true })
    expect((host as HTMLElement & { value: string }).value).toBe('1')
  })

  test('lands on the step, never between it', async () => {
    const host = await scrubField('default-value="0" step="0.25"')
    await drag(host, 10)
    expect((host as HTMLElement & { value: string }).value).toBe('0.75')
  })

  test('stops at max and at min', async () => {
    const up = await scrubField('default-value="8" step="1" min="0" max="10"')
    await drag(up, 400)
    const down = await scrubField('default-value="2" step="1" min="0" max="10"')
    await drag(down, -400)
    expect([
      (up as HTMLElement & { value: string }).value,
      (down as HTMLElement & { value: string }).value,
    ]).toEqual(['10', '0'])
  })

  test('a read-only field does not move', async () => {
    const host = await scrubField('default-value="10" step="1" readonly')
    await drag(host, 40)
    expect((host as HTMLElement & { value: string }).value).toBe('10')
  })
})

describe("input number in the page's words", () => {
  test('the sentences the bubble raises are properties, with the bound filled in', async () => {
    /* `feedback` replaces the message under the field and never reached the
       browser's own bubble, which a form in another language raised in English. */
    const low = await field('default-value="1" min="2" range-underflow-message="Au moins {min}."')
    expect(internalsOf(low).validationMessage).toBe('Au moins 2.')
    const empty = await field('required value-missing-message="Obligatoire."')
    expect(internalsOf(empty).validationMessage).toBe('Obligatoire.')
  })
})

describe('Enter in the field', () => {
  /* The `<input>` is in a shadow root and has no form owner, so the platform
     never ran implicit submission for it. */
  test('submits a form with no button and no other field', async () => {
    document.body.innerHTML =
      '<form><helix-headless-number-input name="n" label="Guests"></helix-headless-number-input></form>'
    const host = document.querySelector('helix-headless-number-input') as Field
    await host.updateComplete
    let submitted = 0
    document.querySelector('form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      submitted += 1
    })
    control(host).dispatchEvent(
      new KeyboardEvent('keypress', { bubbles: true, cancelable: true, key: 'Enter' }),
    )
    expect(submitted).toBe(1)
  })

  /* The form was submitted before the typed text was read as a number, so a
     field showing `$2,500.50` sent that text and the value settled afterwards. */
  test('submits the typed number as a number, and announces change first', async () => {
    document.body.innerHTML = `<form><helix-headless-number-input name="price" label="Price" locale="en-US" format-options='{"style":"currency","currency":"USD"}' default-value="1200"></helix-headless-number-input></form>`
    const host = document.querySelector('helix-headless-number-input') as Field
    await host.updateComplete
    control(host).dispatchEvent(new Event('focus'))
    await type(host, '$2,500.50')
    const heard: string[] = []
    host.addEventListener('change', () => heard.push(`change:${host.value}`))
    document.querySelector('form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      heard.push(`submit:${formValue(host)}`)
    })
    control(host).dispatchEvent(
      new KeyboardEvent('keypress', { bubbles: true, cancelable: true, key: 'Enter' }),
    )
    // The field's own `change` follows the keypress, and is not a second commit.
    control(host).dispatchEvent(new Event('change'))
    expect(heard).toEqual(['change:2500.5', 'submit:2500.5'])
  })
})

describe('leaving a number out of range', () => {
  /* The field's `change` arrives before its `blur`, so it was relayed with the
     number as typed and the clamp after it sent `input` alone: a consumer
     saving on `change` kept 150 while the form submitted 100. */
  test('announces change with the clamped number', async () => {
    const host = await field('max="100"')
    await type(host, '150')
    const heard: string[] = []
    host.addEventListener('input', () => heard.push(`input:${host.value}`))
    host.addEventListener('change', () => heard.push(`change:${host.value}`))
    control(host).dispatchEvent(new Event('change'))
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(heard).toEqual(['input:100', 'change:100'])
  })
})

describe('a number in a locale that writes a decimal comma', () => {
  /* The decimal keypad on a phone in such a locale types a comma, and the
     field read `1,5` as not a number and blocked the form. */
  test('is read as a decimal', async () => {
    const host = await field('locale="de-DE" step="0.1"')
    await type(host, '1,5')
    expect(control(host).getAttribute('aria-valuenow')).toBe('1.5')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('1.5')
    expect(formValue(host)).toBe('1.5')
  })

  /* `valueAsNumber` read the text with the platform's parse, so it was NaN
     while the form already held 1.5. */
  test('and valueAsNumber holds it while it is still being typed', async () => {
    const host = (await field('locale="de-DE" name="de"')) as Field & { valueAsNumber: number }
    await type(host, '1,5')
    expect(formValue(host)).toBe('1.5')
    expect(host.valueAsNumber).toBe(1.5)
  })

  test('and stays not a number where the locale groups with a comma', async () => {
    const host = await field('locale="en-US" step="0.1"')
    await type(host, '1,5')
    expect(control(host).hasAttribute('aria-valuenow')).toBe(false)
  })
})

describe('a number off the step grid', () => {
  /* The description promised `step` reaches validity, and a value written off
     the grid submitted unchanged. */
  test('is invalid, as in a native number field', async () => {
    const host = (await field('step="1" default-value="1.5"')) as Field & {
      validity: ValidityState
      validationMessage: string
    }
    expect(host.validity.stepMismatch).toBe(true)
    expect(host.validationMessage).toBe(
      'Please enter a valid value. The two nearest valid values are 1 and 2.',
    )
  })

  test('counted from min', async () => {
    const host = (await field('min="1" step="2" default-value="3"')) as Field & {
      validity: ValidityState
    }
    expect(host.validity.valid).toBe(true)
  })
})

describe('what a screen reader says for the value', () => {
  test('carries the unit a consumer wrote for it', async () => {
    const host = await field('default-value="4" value-text="{value} kilograms"')
    expect(control(host).getAttribute('aria-valuetext')).toBe('4 kilograms')
  })

  test('and nothing beyond the number by default', async () => {
    const host = await field('default-value="4"')
    expect(control(host).hasAttribute('aria-valuetext')).toBe(false)
  })
})

describe('a formatted number', () => {
  /* React Aria's NumberField formatOptions: the field shows the currency and
     reads one typed back, and the value stays the number. */
  test('shows its format until it is edited, and the number while it is', async () => {
    const host = await field(
      `locale="en-US" value="1200" format-options='{"style":"currency","currency":"USD"}'`,
    )
    expect(control(host).value).toBe('$1,200.00')
    expect(control(host).getAttribute('aria-valuetext')).toBe('$1,200.00')
    control(host).dispatchEvent(new Event('focus'))
    await host.updateComplete
    expect(control(host).value).toBe('1200')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(control(host).value).toBe('$1,200.00')
    expect(formValue(host)).toBe('1200')
  })

  test('reads a typed currency and grouped thousands back to the number', async () => {
    const host = await field(
      `locale="en-US" step="0.01" format-options='{"style":"currency","currency":"USD"}'`,
    )
    await type(host, '$1,250.50')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('1250.5')
    const plain = await field('locale="en-US"')
    await type(plain, '1,234')
    expect(control(plain).getAttribute('aria-valuenow')).toBe('1234')
  })

  /* A script's `blur()` sends the field's `change` and `blur` in one task, so
     both settle before the render. The text typed was the format itself, which
     was also the text last rendered while editing, so the render skipped its
     write and the field kept the raw number the settle had written. */
  test('shows its format again after a script blur, when the typed text was the format', async () => {
    const host = await field(
      `locale="en-US" value="5" step="0.01" format-options='{"style":"currency","currency":"USD"}'`,
    )
    control(host).dispatchEvent(new Event('focus'))
    await host.updateComplete
    await type(host, '$5.00')
    control(host).dispatchEvent(new Event('change'))
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('5')
    expect(control(host).value).toBe('$5.00')
  })

  /* React Aria keeps the fraction the format shows when no step is given. A
     step of 1 by default rounded a typed $1,500.25 to $1,500.00 on blur. */
  test('keeps the fraction its format shows when no step is set', async () => {
    const host = await field(
      `locale="en-US" format-options='{"style":"currency","currency":"USD"}'`,
    )
    await type(host, '$1,500.25')
    control(host).dispatchEvent(new Event('change'))
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('1500.25')
    expect(control(host).value).toBe('$1,500.25')
    expect(internalsOf(host).validity.valid).toBe(true)
    await type(host, '1.234')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('1.23')
  })

  test('steps a percent by one percent when no step is set, and by one otherwise', async () => {
    const percent = await field(`locale="en-US" value="0.25" format-options='{"style":"percent"}'`)
    percent.stepUp()
    await percent.updateComplete
    expect(percent.value).toBe('0.26')
    const money = await field(
      `locale="en-US" value="2.5" format-options='{"style":"currency","currency":"USD"}'`,
    )
    money.stepUp()
    await money.updateComplete
    expect(money.value).toBe('3.5')
    const plain = await field('value="2"')
    expect((plain as unknown as { step?: number }).step).toBeUndefined()
    plain.stepUp()
    expect(plain.value).toBe('3')
  })
})

describe('typing a percentage', () => {
  const PERCENT = `locale="en-US" format-options='{"style":"percent"}'`
  type Field = Awaited<ReturnType<typeof field>>
  const inner = (host: Field): HTMLInputElement =>
    host.shadowRoot?.querySelector('[part="control"]') as HTMLInputElement
  const focused = async (attributes: string): Promise<Field> => {
    const host = await field(`${PERCENT} ${attributes}`)
    inner(host).dispatchEvent(new FocusEvent('focus'))
    await host.updateComplete
    return host
  }
  const type = async (host: Field, text: string): Promise<void> => {
    inner(host).value = text
    inner(host).dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    await host.updateComplete
  }
  const leave = async (host: Field): Promise<void> => {
    inner(host).dispatchEvent(new FocusEvent('blur'))
    await host.updateComplete
  }

  test('focus shows the percentage, and the value stays the fraction', async () => {
    const host = await focused('value="0.25"')
    expect(inner(host).value).toBe('25')
    expect(host.value).toBe('0.25')
    await leave(host)
    expect(inner(host).value).toBe('25%')
    expect(host.value).toBe('0.25')
    expect(inner(await focused('value="0.07"')).value).toBe('7')
  })

  for (const [text, value, shows] of [
    ['30', '0.3', '30%'],
    ['30%', '0.3', '30%'],
    ['1', '0.01', '1%'],
    ['0.3', '0.003', '0%'],
    ['130', '1.3', '100%'],
  ] as const) {
    test(`${text} gives ${value} as it is typed, and shows ${shows} once left`, async () => {
      const host = await focused('min="0" max="1"')
      await type(host, text)
      expect(host.value).toBe(value)
      expect(inner(host).value).toBe(text)
      await leave(host)
      expect(inner(host).value).toBe(shows)
    })
  }

  test('keeps what is on its way to a number, and drops it once the value moves', async () => {
    const host = await focused('value="0.12"')
    await type(host, '12.')
    expect([host.value, inner(host).value]).toEqual(['0.12', '12.'])
    host.stepUp()
    await host.updateComplete
    expect([host.value, inner(host).value]).toEqual(['0.13', '13'])
    await type(host, 'x')
    expect([host.value, inner(host).value]).toEqual(['x', 'x'])
  })

  test('says a bound as the percentage it is typed as', async () => {
    const host = await focused('max="0.5"')
    await type(host, '80')
    expect((host as unknown as { validationMessage: string }).validationMessage).toContain('50%')
  })

  test('a currency is still typed as the number itself', async () => {
    const host = await field(
      `locale="en-US" value="0.25" format-options='{"style":"currency","currency":"USD"}'`,
    )
    inner(host).dispatchEvent(new FocusEvent('focus'))
    await host.updateComplete
    expect(inner(host).value).toBe('0.25')
    await type(host, '30')
    expect(host.value).toBe('30')
  })
})

describe('the selection, as focus writes the number over its format', () => {
  const FORMATS = {
    currency: [`value="1200" format-options='{"style":"currency","currency":"USD"}'`, '1200'],
    none: ['value="1200"', '1200'],
    percent: [`value="0.25" format-options='{"style":"percent"}'`, '25'],
  } as const
  /* What is selected between brackets, and the caret where nothing is. */
  const drawn = (input: HTMLInputElement): string => {
    const [from, to] = [input.selectionStart ?? 0, input.selectionEnd ?? 0]
    return `${input.value.slice(0, from)}[${input.value.slice(from, to)}]${input.value.slice(to)}`
  }
  const settled = async (host: Field): Promise<void> => {
    await host.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 20))
  }

  for (const [name, [attributes, text]] of Object.entries(FORMATS)) {
    test(`select() holds the whole number, with ${name}`, async () => {
      const host = await field(`locale="en-US" ${attributes}`)
      control(host).focus()
      ;(host as unknown as { select(): void }).select()
      await settled(host)
      expect(drawn(control(host))).toBe(`[${text}]`)
    })

    test(`focus() from code leaves the caret at the end, with ${name}`, async () => {
      const host = await field(`locale="en-US" ${attributes}`)
      host.focus()
      await settled(host)
      expect(drawn(control(host))).toBe(`${text}[]`)
    })
  }

  const input = realInput()
  if (input) {
    for (const [name, [attributes, text]] of Object.entries(FORMATS)) {
      /* The markup's spaces are kept out, so the buttons are the stops on either side. */
      const between = async (): Promise<Field> => {
        await mount(
          `<div><button id="before">a</button><helix-headless-number-input label="Guests" locale="en-US" ${attributes}></helix-headless-number-input><button id="after">z</button></div>`,
        )
        const host = document.querySelector('helix-headless-number-input') as Field
        await host.updateComplete
        return host
      }

      test(`Tab selects the number, from either side, and typing replaces it, with ${name}`, async () => {
        const host = await between()
        for (const [from, key] of [
          ['#after', 'Shift+Tab'],
          ['#before', 'Tab'],
        ] as const) {
          ;(document.querySelector(from) as HTMLElement).focus()
          await input.press(key)
          await settled(host)
          expect(drawn(control(host))).toBe(`[${text}]`)
        }
        await input.type('1250')
        expect(control(host).value).toBe('1250')
      })

      test(`a click puts the caret where it lands, with ${name}`, async () => {
        const host = await between()
        const inner = control(host)
        inner.style.font = '20px monospace'
        inner.style.padding = '0'
        inner.style.textAlign = 'left'
        const { left, top, height } = inner.getBoundingClientRect()
        const canvas = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
        canvas.font = getComputedStyle(inner).font
        const one = canvas.measureText('0').width
        await input.click(left + inner.clientLeft + one * 1.1, top + height / 2)
        await settled(host)
        expect(drawn(inner)).toBe(`${text.slice(0, 1)}[]${text.slice(1)}`)
      })
    }
  }
})

describe('the wheel', () => {
  /* React Aria steps on the wheel unless isWheelDisabled. Here it is asked
     for, since a reader scrolling past a form should scroll the page. */
  const wheel = (host: Field, deltaY: number): WheelEvent => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY })
    control(host).dispatchEvent(event)
    return event
  }

  test('steps a focused field only where asked', async () => {
    const quiet = await field('value="5"')
    control(quiet).dispatchEvent(new Event('focus'))
    await quiet.updateComplete
    expect(wheel(quiet, -100).defaultPrevented).toBe(false)
    expect(quiet.value).toBe('5')
    const asked = await field('value="5" wheel')
    wheel(asked, -100)
    expect(asked.value).toBe('5')
    control(asked).dispatchEvent(new Event('focus'))
    await asked.updateComplete
    expect(wheel(asked, -100).defaultPrevented).toBe(true)
    expect(asked.value).toBe('6')
    wheel(asked, 100)
    expect(asked.value).toBe('5')
  })
})

describe('on iOS and iPadOS', () => {
  /* VoiceOver reads a spinbutton text field as a slider a reader cannot type
     in, so React Aria drops the role there. It writes no role description on
     iOS either, so VoiceOver says the field is required. */
  test('the field is a plain text field, with no spinbutton role and no role description', async () => {
    const agent = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    })
    try {
      const host = await field()
      expect(control(host).hasAttribute('role')).toBe(false)
      expect(control(host).hasAttribute('aria-roledescription')).toBe(false)
    } finally {
      if (agent) {
        Object.defineProperty(navigator, 'userAgent', agent)
      } else {
        delete (navigator as unknown as Record<string, unknown>).userAgent
      }
    }
    expect(control(await field()).getAttribute('role')).toBe('spinbutton')
  })
})

/* The keypad a phone shows, as React Aria's NumberField picks it. Measured
   before this: always `decimal`, which has no minus key on a phone, so
   `min="-10"` reached a negative number only through the steppers. */
describe('the keypad on a phone', () => {
  const on = async (agent: string, attrs: string): Promise<string | null> => {
    const own = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: agent })
    try {
      return control(await field(attrs)).getAttribute('inputmode')
    } finally {
      if (own) {
        Object.defineProperty(navigator, 'userAgent', own)
      } else {
        delete (navigator as unknown as Record<string, unknown>).userAgent
      }
    }
  }
  const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)'
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'

  test('has a minus key where the number can be negative', async () => {
    expect(await on(android, 'min="-10" step="0.5"')).toBe('numeric')
    expect(await on(iphone, 'min="-10"')).toBe('text')
    expect(await on(iphone, '')).toBe('text')
  })

  test('has a decimal separator where the number takes a fraction, and digits alone otherwise', async () => {
    expect(await on(android, 'min="0" step="0.5"')).toBe('decimal')
    expect(await on(iphone, 'min="0"')).toBe('decimal')
    expect(await on(iphone, 'min="0" step="1"')).toBe('numeric')
    expect(await on(android, 'min="0" step="any"')).toBe('decimal')
  })
})

/* A native number field takes `step="any"` for a number on no grid. Measured
   before this: 2.75 was a step mismatch, "the nearest valid values are 2 and
   3", and Up went to 4. */
describe('a step of any', () => {
  test('puts the number on no grid, and steps by one', async () => {
    const host = (await field('step="any" default-value="2.75"')) as Field & {
      validity: ValidityState
    }
    expect(host.validity.valid).toBe(true)
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('2.75')
    control(host).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowUp' }),
    )
    await host.updateComplete
    expect(host.value).toBe('3.75')
  })

  test('still keeps the number in range', async () => {
    const host = await field('step="any" max="3"')
    await type(host, '3.25')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('3')
  })
})

describe('a typed fraction with no step and no format', () => {
  /* React Aria keeps a typed fraction when no step is given. Measured before
     this: `2,75` typed in German became 3 on blur, with nothing said. */
  test('is kept to three decimal places', async () => {
    const host = await field('locale="de-DE"')
    await type(host, '2,75')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('2.75')
    await type(host, '1,23456')
    control(host).dispatchEvent(new Event('blur'))
    await host.updateComplete
    expect(host.value).toBe('1.235')
  })
})

describe('digits in the locale script', () => {
  /* Measured before this: `١٢٣` typed in `ar-EG` was bad input, "Please enter
     a number." */
  test('are read as the number they write', async () => {
    const host = (await field(
      `locale="ar-EG" name="n" format-options='{"maximumFractionDigits":2}' default-value="12"`,
    )) as Field & { validity: ValidityState }
    expect(control(host).value).toBe('\u0661\u0662')
    await type(host, '\u0661\u0662\u0663')
    expect(host.validity.valid).toBe(true)
    expect(formValue(host)).toBe('123')
  })
})

describe('a stepper pressed with a mouse', () => {
  /* React Aria's NumberField keeps focus in the field. Measured before this:
     focus moved to the button, out of the tab order, and Up then did
     nothing. */
  test('leaves focus in the field, so the arrows step next', async () => {
    const host = await field('default-value="2"')
    const up = part(host, 'increment') as HTMLElement
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    up.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
      }),
    )
    up.dispatchEvent(down)
    up.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
    await host.updateComplete
    expect(down.defaultPrevented).toBe(true)
    expect(host.shadowRoot?.activeElement).toBe(control(host))
    expect(host.value).toBe('3')
    control(host).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowUp' }),
    )
    await host.updateComplete
    expect(host.value).toBe('4')
  })
})

/* React Aria's NumberField says whether it can step each way; this had no
   state for a number at a bound. */
describe('a number at a bound', () => {
  test('says so as a state, at min and at max', async () => {
    const host = await field('min="0" max="2" default-value="0"')
    expect(hasState(host, 'at-min')).toBe(true)
    expect(hasState(host, 'at-max')).toBe(false)
    host.value = '2'
    await host.updateComplete
    expect(hasState(host, 'at-min')).toBe(false)
    expect(hasState(host, 'at-max')).toBe(true)
    host.value = '1'
    await host.updateComplete
    expect(hasState(host, 'at-max')).toBe(false)
  })
})

describe('a number with a unit', () => {
  /* The styled tier sets the number beside its unit, which it can only do
     where it knows which end holds one. */
  test('says which end holds something, as a state', async () => {
    const host = (await mount(
      '<helix-headless-number-input label="Weight"><span slot="end">kg</span></helix-headless-number-input>',
    )) as HTMLElement & { updateComplete: Promise<boolean> }
    await new Promise((done) => setTimeout(done, 0))
    expect(hasState(host, 'has-end')).toBe(true)
    expect(hasState(host, 'has-start')).toBe(false)
  })
})

/* React Aria names its steppers with the field's label after the verb, so a
   reader moving through the page hears which field a stepper changes. */
describe('the steppers', () => {
  test('are named by their verb and the field label', async () => {
    const host = await field()
    const label = part(host, 'label') as HTMLElement
    for (const which of ['decrement', 'increment']) {
      const button = part(host, which) as HTMLButtonElement
      expect(button.getAttribute('aria-labelledby')).toBe(`${button.id} ${label.id}`)
      expect(button.getAttribute('aria-label')).toBe(
        which === 'decrement' ? 'Decrease' : 'Increase',
      )
    }
  })

  test('keep the verb alone where there is no label', async () => {
    const host = (await mount(
      '<helix-headless-number-input name="n"></helix-headless-number-input>',
    )) as Field
    expect((part(host, 'increment') as HTMLElement).hasAttribute('aria-labelledby')).toBe(false)
  })
})

/* `Input.stepUp(count)` and the native method take a count; this took a flag
   for the large step, so the same call meant two different things. */
describe('stepUp and stepDown', () => {
  test('take a count of steps, as the native methods do', async () => {
    const host = await field('default-value="10" step="2"')
    host.stepUp(3)
    expect(host.value).toBe('16')
    host.stepDown(2)
    expect(host.value).toBe('12')
  })

  test('take `true` for the large step, as PageUp does', async () => {
    const host = await field('default-value="0" step="1" large-step="5"')
    host.stepUp(true)
    expect(host.value).toBe('5')
    host.stepDown()
    expect(host.value).toBe('4')
  })
})
