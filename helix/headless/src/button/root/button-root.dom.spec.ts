import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import {
  formValue,
  hasLayout,
  hasState,
  mount,
  nextFrame,
  part,
  registerDom,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../copy-button/index.js')
  await import('../../icon-button/index.js')
})

/**
 * What the console was warned while `markup` mounted and settled, with nothing printed.
 *
 * The missing-name warning is in development builds only, so these specs run
 * with it: the package's `test:dom` script passes
 * `bun test --conditions helix-development`, which core's `#audit-name` reads as
 * it reads `development`, and a run by hand needs the same flag.
 */
const warnedOn = async (markup: string): Promise<string[]> => {
  const warnings: string[] = []
  const original = console.warn
  console.warn = (message: string) => warnings.push(message)
  try {
    await mount(markup)
    await new Promise((done) => setTimeout(done, 5))
  } finally {
    console.warn = original
  }
  return warnings
}

const control = (host: HTMLElement): Element | null => part(host, 'button')

describe('button control', () => {
  test('is always a button, never an anchor', async () => {
    // A router renders its own anchor and cannot render it inside this shadow
    // root, so a button that could also be a link forced every such navigation
    // to be a full page load. A link that looks like a button is the
    // `data-button` recipe in the base layer instead.
    const button = await mount('<helix-headless-button>Go</helix-headless-button>')
    expect(control(button)?.tagName).toBe('BUTTON')
    expect(button.shadowRoot?.querySelector('a')).toBeNull()
  })

  test('is a real button, not a div with a role', async () => {
    const button = await mount('<helix-headless-button>Go</helix-headless-button>')
    expect(control(button)?.tagName).toBe('BUTTON')
    // Always `button`, never `submit`: a submit inside a shadow root has no
    // form to submit, so submission is handled explicitly instead.
    expect(control(button)?.getAttribute('type')).toBe('button')
  })

  test('a disabled button takes the native attribute', async () => {
    const button = await mount('<helix-headless-button disabled>X</helix-headless-button>')
    expect((control(button) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('button form participation', () => {
  test('finds the form it is inside without a form attribute', async () => {
    document.body.innerHTML =
      '<form><helix-headless-button type="submit">Send</helix-headless-button></form>'
    const button = document.querySelector('helix-headless-button') as Updatable & {
      form: HTMLFormElement
    }
    await button.updateComplete
    expect(button.form?.tagName).toBe('FORM')
  })

  test('submitting routes through the form, across the shadow boundary', async () => {
    document.body.innerHTML =
      '<form><helix-headless-button type="submit">Send</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete

    let submitted = 0
    // `requestSubmit` runs validation; `submit` skips it. Which one is called
    // is the whole point of handling submission by hand.
    form.requestSubmit = () => {
      submitted += 1
    }
    ;(control(button) as HTMLElement).click()
    expect(submitted).toBe(1)
  })

  /* A native button acts on `click()`: a script's, an automation's, a test's.
     The host is not the control, so a click dispatched on it reached nothing
     that submits, and `helixButton.click()` did nothing at all. */
  test('the host’s own click() submits, as a native button’s does', async () => {
    document.body.innerHTML =
      '<form><helix-headless-button type="submit">Send</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete

    let submitted = 0
    form.requestSubmit = () => {
      submitted += 1
    }
    let clicks = 0
    button.addEventListener('click', () => {
      clicks += 1
    })
    button.click()
    expect(submitted).toBe(1)
    // One click reaches the page, as one does from a native button.
    expect(clicks).toBe(1)
  })

  test('and a disabled host’s click() does nothing', async () => {
    document.body.innerHTML =
      '<form><helix-headless-button type="submit" disabled>Send</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete

    let submitted = 0
    form.requestSubmit = () => {
      submitted += 1
    }
    button.click()
    expect(submitted).toBe(0)
  })

  test('a plain button leaves its form alone', async () => {
    document.body.innerHTML = '<form><helix-headless-button>Nothing</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete

    let submitted = 0
    form.requestSubmit = () => {
      submitted += 1
    }
    ;(control(button) as HTMLElement).click()
    expect(submitted).toBe(0)
  })

  /* A native submit button acts once its click has reached the page, so a
     listener that asks for a confirmation first can cancel it. This one
     submitted from its own control, before a listener on the form heard the
     click, and `preventDefault()` there changed nothing. */
  test('a click listener that prevents the default cancels a submit or a reset', async () => {
    for (const type of ['submit', 'reset']) {
      document.body.innerHTML = `<form><helix-headless-button type="${type}">Go</helix-headless-button></form>`
      const form = document.querySelector('form') as HTMLFormElement
      const button = document.querySelector('helix-headless-button') as Updatable
      await button.updateComplete

      let acted = 0
      form.requestSubmit = () => {
        acted += 1
      }
      form.reset = () => {
        acted += 1
      }
      let pressed = 0
      button.addEventListener('helix-press', () => {
        pressed += 1
      })
      form.addEventListener('click', (event) => event.preventDefault())
      ;(control(button) as HTMLElement).click()
      await new Promise((done) => setTimeout(done, 0))
      expect([type, acted, pressed]).toEqual([type, 0, 0])
    }
  })

  test('and a click stopped on its way still submits, as a native button’s does', async () => {
    document.body.innerHTML =
      '<form><helix-headless-button type="submit">Send</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete

    let submitted = 0
    form.requestSubmit = () => {
      submitted += 1
    }
    button.addEventListener('click', (event) => event.stopPropagation())
    ;(control(button) as HTMLElement).click()
    await new Promise((done) => setTimeout(done, 0))
    expect(submitted).toBe(1)
  })
})

/* The five submission overrides, the name and the value, and the submitter.
 *
 * `requestSubmit(submitter)` refuses the inner control twice over, so a hidden
 * native submit button carrying all of them stands in for this one, for one
 * synchronous call. A `submit` handler reads it as `event.submitter`, which
 * was `null` before: a page could not tell which of two buttons submitted
 * without reading the form data. */
describe('button submission overrides', () => {
  const submitter = async (
    attributes: string,
  ): Promise<{ form: HTMLFormElement; stand: HTMLButtonElement | undefined }> => {
    document.body.innerHTML = `<form action="/base" method="get"><helix-headless-button type="submit" ${attributes}>Send</helix-headless-button></form>`
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete

    const seen: { stand?: HTMLButtonElement } = {}
    form.requestSubmit = (stand?: HTMLElement | null) => {
      expect(stand?.parentElement).toBe(form)
      seen.stand = stand as HTMLButtonElement
    }
    ;(control(button) as HTMLElement).click()
    return { form, stand: seen.stand }
  }

  test('each override is on the submitter for the submission it starts', async () => {
    const { stand } = await submitter(
      'formaction="/elsewhere" formenctype="multipart/form-data" formmethod="post" formnovalidate formtarget="_blank"',
    )
    expect(stand?.type).toBe('submit')
    expect(stand?.hidden).toBe(true)
    expect(stand?.getAttribute('formaction')).toBe('/elsewhere')
    expect(stand?.getAttribute('formenctype')).toBe('multipart/form-data')
    expect(stand?.getAttribute('formmethod')).toBe('post')
    expect(stand?.formNoValidate).toBe(true)
    expect(stand?.getAttribute('formtarget')).toBe('_blank')
  })

  test('and the form is exactly as it was afterwards', async () => {
    /* The overrides belong to one press. A form left holding them, or the
       button that carried them, would send the next submission, started by
       anything at all, where this button alone asked. */
    const { form } = await submitter(
      'formaction="/elsewhere" formmethod="post" formnovalidate formtarget="_blank"',
    )
    expect(form.getAttribute('action')).toBe('/base')
    expect(form.getAttribute('method')).toBe('get')
    expect(form.hasAttribute('novalidate')).toBe(false)
    expect(form.querySelector('button')).toBeNull()
  })

  test('a button that overrides nothing writes no override', async () => {
    // An override written at its empty default would send every submission to
    // `action=""`, which is the current page.
    const { stand } = await submitter('')
    expect(stand?.hasAttribute('formaction')).toBe(false)
    expect(stand?.hasAttribute('formmethod')).toBe(false)
    expect(stand?.formNoValidate).toBe(false)
    expect(stand?.hasAttribute('name')).toBe(false)
  })

  test('a named button submits its value through the submitter and reports none itself', async () => {
    /* What a native submitter contributes, and the reason this cannot be a
       standing report: a form-associated element that reported continuously
       would contribute `name=value` on every submission whoever started it. */
    const { stand } = await submitter('name="action" value="publish"')
    expect(stand?.name).toBe('action')
    expect(stand?.value).toBe('publish')
    const button = document.querySelector('helix-headless-button') as HTMLElement
    expect(formValue(button)).toBe(undefined)
  })
})

/* The two properties a parent writes and a consumer never does.
 *
 * Both are `attribute: false`, which is the point: a toolbar moving the tab
 * stop and a disclosure reporting its panel are coordination between elements,
 * and writing either as an attribute onto markup a consumer served is a
 * hydration mismatch React reports and does not patch up. So the state travels
 * to the inner control inside this shadow root, and reading it back is the only
 * way to tell the property from a no-op. */
describe('button coordination properties', () => {
  test('the tab stop moves into the shadow root rather than onto the host', async () => {
    /* A toolbar keeps one stop across its children by setting this. Dropped,
       every control in the row is a stop and the keyboard walks all of them. */
    const button = (await mount(
      '<helix-headless-button>Go</helix-headless-button>',
    )) as Updatable & {
      focusable: boolean
    }
    expect(control(button)?.hasAttribute('tabindex')).toBe(false)
    expect(button.hasAttribute('tabindex')).toBe(false)

    button.focusable = false
    await button.updateComplete
    expect(control(button)?.getAttribute('tabindex')).toBe('-1')
    expect(button.hasAttribute('tabindex')).toBe(false)
  })

  test('a trigger says whether its panel is open, and says nothing when it is not one', async () => {
    /* `undefined` renders no attribute at all, which is what a button that is
       not a disclosure owes a screen reader: `aria-expanded="false"` on an
       ordinary button announces a collapsed thing that does not exist. */
    const button = (await mount(
      '<helix-headless-button>Go</helix-headless-button>',
    )) as Updatable & {
      expanded?: boolean
    }
    expect(control(button)?.hasAttribute('aria-expanded')).toBe(false)

    button.expanded = false
    await button.updateComplete
    expect(control(button)?.getAttribute('aria-expanded')).toBe('false')

    button.expanded = true
    await button.updateComplete
    expect(control(button)?.getAttribute('aria-expanded')).toBe('true')
  })
})

describe('button invokers', () => {
  /* **A target that arrives after the button rendered still gets the command.**
   *
   * Linking the command from `updated` alone resolves the target once and never
   * again, and a button whose properties do not change does not update again: one
   * rendered before its target existed stays wired to nothing permanently.
   * Measured that way, `commandForElement` read null with the target absent, null
   * again after it was inserted, and resolved only when an unrelated property
   * forced an update.
   *
   * **The environment decides which half of the component this exercises**, and
   * both halves are worth having. Under happy-dom there are no invokers, so this
   * is `sendCommand` and its live lookup, which was always correct. In the
   * browser suite it is the native path, which was the broken one. The assertion
   * is the same either way because the fallback event is named `command` to
   * match the platform's. */
  test('a command reaches a target inserted after the button rendered', async () => {
    const button = await mount(
      '<helix-headless-button command="--go" commandfor="late">Go</helix-headless-button>',
    )

    const target = document.createElement('div')
    target.id = 'late'
    document.body.append(target)

    let received: string | null = null
    target.addEventListener('command', (event) => {
      received = (event as Event & { command?: string }).command ?? null
    })

    ;(control(button) as HTMLElement).click()
    expect<string | null>(received).toBe('--go')
  })

  /* The browser sends its own command after the click has finished
     dispatching, and none for a canceled click, so the event sent where it
     has no invokers waits and reads the click too. */
  test('a click listener that prevents the default sends no command', async () => {
    const button = await mount(
      '<helix-headless-button command="--go" commandfor="refused">Go</helix-headless-button>',
    )
    const target = document.createElement('div')
    target.id = 'refused'
    document.body.append(target)

    let received = 0
    target.addEventListener('command', () => {
      received += 1
    })
    button.addEventListener('click', (event) => event.preventDefault())
    ;(control(button) as HTMLElement).click()
    await new Promise((done) => setTimeout(done, 0))
    expect(received).toBe(0)
  })
})

describe('button as its form’s default button', () => {
  /* The platform cannot see a submit button in a shadow root, so a form whose
     only submit button was this one had no default button, and Enter in either
     of two fields did nothing. happy-dom leaves a custom element out of
     `form.elements`, which a browser does not, so the list is supplied. */
  test('is pressed by Enter in a native field of its form', async () => {
    document.body.innerHTML =
      '<form><input name="a" /><input name="b" /><helix-headless-button type="submit" name="act" value="save">Save</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete
    Object.defineProperty(form, 'elements', { value: [...form.querySelectorAll('input'), button] })
    let submitted = 0
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      submitted += 1
    })
    const pressed: string[] = []
    button.addEventListener('helix-press', (event) => {
      pressed.push((event as CustomEvent<{ pointerType: string }>).detail.pointerType)
    })
    const enter = new KeyboardEvent('keypress', { bubbles: true, cancelable: true, key: 'Enter' })
    form.querySelector('input')?.dispatchEvent(enter)
    expect(submitted).toBe(1)
    expect(enter.defaultPrevented).toBe(true)
    /* Enter pressed it, where the script click it makes read as `virtual`. */
    expect(pressed).toEqual(['keyboard'])
    /* The same Enter, still held. It is taken, so the browser submits nothing either. */
    const init = { bubbles: true, cancelable: true, key: 'Enter', repeat: true }
    const repeated = new KeyboardEvent('keypress', init)
    form.querySelector('input')?.dispatchEvent(repeated)
    expect(submitted).toBe(1)
    expect(repeated.defaultPrevented).toBe(true)
  })

  test('and not where a native submit button comes first', async () => {
    document.body.innerHTML =
      '<form><input name="a" /><button>Native</button><helix-headless-button type="submit">Save</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Updatable
    await button.updateComplete
    Object.defineProperty(form, 'elements', {
      value: [form.querySelector('input'), form.querySelector('button'), button],
    })
    const enter = new KeyboardEvent('keypress', { bubbles: true, cancelable: true, key: 'Enter' })
    form.querySelector('input')?.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(false)
  })
})

describe('button state and name written on the host', () => {
  /* Read from Chromium's tree, a `helix-button aria-pressed="true"` was a plain
     button, and an icon-only one named with `aria-label` was unnamed: both
     stayed on the generic host. */
  test('aria-pressed reaches the inner control', async () => {
    const button = await mount(
      '<helix-headless-button aria-pressed="true">Bold</helix-headless-button>',
    )
    expect(control(button)?.getAttribute('aria-pressed')).toBe('true')
  })

  test('and so does aria-label', async () => {
    const button = await mount(
      '<helix-headless-button aria-label="Close">X</helix-headless-button>',
    )
    expect(control(button)?.getAttribute('aria-label')).toBe('Close')
  })
})

describe('a button with no name', () => {
  /* WA warns about an icon-only button with no label. A button with nothing in
     it a reader can hear is announced as "button" and nothing else. */
  test('is reported once, after it renders', async () => {
    const warnings = await warnedOn('<helix-headless-button><svg></svg></helix-headless-button>')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('<helix-headless-button> has no accessible name')
  })

  test('words, a label or an aria-label name it', async () => {
    for (const markup of [
      '<helix-headless-button>Save</helix-headless-button>',
      '<helix-headless-button label="Close"><svg></svg></helix-headless-button>',
      '<helix-headless-icon-button aria-label="Delete row"><svg></svg></helix-headless-icon-button>',
    ]) {
      expect(await warnedOn(markup)).toEqual([])
    }
  })

  test('an icon button with no label is reported', async () => {
    expect(
      await warnedOn('<helix-headless-icon-button><svg></svg></helix-headless-icon-button>'),
    ).toHaveLength(1)
  })
})

describe('a pending button', () => {
  type Pending = Updatable & { pending: boolean; updateComplete: Promise<unknown> }

  /* React Aria's isPending: the press is refused, focus stays, and the wait
     is said. A disabled button would drop focus to the page. */
  test('is busy and refuses the press, and stays a focusable button', async () => {
    const button = (await mount(
      '<helix-headless-button pending>Save</helix-headless-button>',
    )) as Pending
    const inner = control(button) as HTMLButtonElement
    expect(inner.getAttribute('aria-busy')).toBe('true')
    expect(inner.getAttribute('aria-disabled')).toBe('true')
    expect(inner.disabled).toBe(false)
    expect(hasState(button, 'pending')).toBe(true)
    button.pending = false
    await button.updateComplete
    expect(inner.hasAttribute('aria-busy')).toBe(false)
    expect(hasState(button, 'pending')).toBe(false)
  })

  /* Web Awesome's button has a spinner part. The ring was the control's own
     `::after`, which no page's stylesheet can reach. */
  test('renders its ring as a part, hidden from a reader, only while pending', async () => {
    const button = (await mount(
      '<helix-headless-button pending>Save</helix-headless-button>',
    )) as Pending
    expect(part(button, 'spinner')?.getAttribute('aria-hidden')).toBe('true')
    expect(part(button, 'spinner')?.parentElement).toBe(control(button) as HTMLElement)
    button.pending = false
    await button.updateComplete
    expect(part(button, 'spinner')).toBeNull()
  })

  test('a press reaches no listener and submits nothing', async () => {
    document.body.innerHTML =
      '<form><helix-headless-button type="submit" pending>Send</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Pending
    await button.updateComplete
    let submitted = 0
    let heard = 0
    form.requestSubmit = () => {
      submitted += 1
    }
    button.addEventListener('click', () => {
      heard += 1
    })
    ;(control(button) as HTMLElement).click()
    expect([submitted, heard]).toEqual([0, 0])
    button.pending = false
    await button.updateComplete
    ;(control(button) as HTMLElement).click()
    expect([submitted, heard]).toEqual([1, 1])
  })

  test('says the wait when it becomes pending under focus, and clears it after', async () => {
    const button = (await mount(
      '<helix-headless-button pending-label="Saving">Save</helix-headless-button>',
    )) as Pending
    expect(part(button, 'live')).toBeNull()
    ;(control(button) as HTMLElement).focus()
    button.pending = true
    await button.updateComplete
    await nextFrame()
    await button.updateComplete
    expect(part(button, 'live')?.textContent).toBe('Saving')
    expect(part(button, 'live')?.getAttribute('role')).toBe('status')
    button.pending = false
    await button.updateComplete
    await nextFrame()
    await button.updateComplete
    expect(part(button, 'live')?.textContent).toBe('')
  })

  test('says nothing when it becomes pending without focus', async () => {
    const button = (await mount('<helix-headless-button>Save</helix-headless-button>')) as Pending
    button.pending = true
    await button.updateComplete
    await new Promise((done) => setTimeout(done, 40))
    expect(part(button, 'live')).toBeNull()
  })
})

describe('what pressed the button', () => {
  /* React Aria's onPress carries pointerType. A click says it only in some
     engines, and a keyboard press and a script's click() arrive alike. */
  const heard = (host: HTMLElement): string[] => {
    const kinds: string[] = []
    host.addEventListener('helix-press', (event) => {
      kinds.push((event as CustomEvent<{ pointerType: string }>).detail.pointerType)
    })
    return kinds
  }

  test('a script click is virtual, and a click after Enter is the keyboard', async () => {
    const host = await mount('<helix-headless-button>Save</helix-headless-button>')
    const kinds = heard(host)
    const inner = control(host) as HTMLButtonElement
    inner.click()
    inner.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    inner.click()
    inner.click()
    expect(kinds).toEqual(['virtual', 'keyboard', 'virtual'])
  })

  test('the host’s own click() presses it, and is virtual', async () => {
    const host = await mount('<helix-headless-button>Save</helix-headless-button>')
    const kinds = heard(host)
    host.click()
    expect(kinds).toEqual(['virtual'])
  })

  test('and so does an icon button’s', async () => {
    const host = await mount(
      '<helix-headless-icon-button label="Save"></helix-headless-icon-button>',
    )
    const kinds = heard(host)
    host.click()
    expect(kinds).toEqual(['virtual'])
  })

  test('a click after a pen goes down is the pen', async () => {
    const host = await mount('<helix-headless-button>Save</helix-headless-button>')
    const kinds = heard(host)
    const inner = control(host) as HTMLButtonElement
    const down = new Event('pointerdown', { bubbles: true })
    Object.defineProperty(down, 'pointerType', { value: 'pen' })
    inner.dispatchEvent(down)
    inner.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(kinds).toEqual(['pen'])
  })

  test('a pending button sends none', async () => {
    const host = await mount('<helix-headless-button pending>Save</helix-headless-button>')
    const kinds = heard(host)
    ;(control(host) as HTMLButtonElement).click()
    expect(kinds).toEqual([])
  })
})

/* A browser clicks a native button for every repeat of a held Enter, unless the
   repeat is prevented. A made event clicks nothing, so the prevention is held. */
describe('a key held down', () => {
  const pressed = (inner: Element, key: string, repeat: boolean): boolean => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, repeat })
    inner.dispatchEvent(event)
    return !event.defaultPrevented
  }

  for (const tag of ['button', 'icon-button', 'copy-button']) {
    test(`presses once on ${tag}, and other keys repeat`, async () => {
      const host = await mount(`<helix-headless-${tag} label="Save">Save</helix-headless-${tag}>`)
      const inner = control(host) as HTMLButtonElement
      expect(pressed(inner, 'Enter', false)).toBe(true)
      expect(pressed(inner, 'Enter', true)).toBe(false)
      /* A browser clicks as Space comes up, on the button its press began on. */
      expect(pressed(inner, ' ', false)).toBe(true)
      expect(pressed(inner, ' ', true)).toBe(false)
      expect(pressed(inner, 'Tab', true)).toBe(true)
    })
  }
})

describe('a disabled button kept in the tab order', () => {
  type Held = Updatable & {
    disabled: boolean
    focusableWhenDisabled: boolean
    formDisabledCallback(disabled: boolean): void
    updateComplete: Promise<unknown>
  }

  /* Base UI's focusableWhenDisabled: the button stays a stop, so a tooltip
     around it can say why it is disabled. */
  test('stays focusable, and says it is disabled with aria-disabled', async () => {
    const button = (await mount(
      '<helix-headless-button disabled focusable-when-disabled>Save</helix-headless-button>',
    )) as Held
    const inner = control(button) as HTMLButtonElement
    expect(inner.disabled).toBe(false)
    expect(inner.getAttribute('aria-disabled')).toBe('true')
    expect(inner.hasAttribute('tabindex')).toBe(false)
    button.focus()
    expect(button.shadowRoot?.activeElement).toBe(inner)
  })

  test('takes the native attribute again once the property is unset', async () => {
    const button = (await mount(
      '<helix-headless-button disabled focusable-when-disabled>Save</helix-headless-button>',
    )) as Held
    button.focusableWhenDisabled = false
    await button.updateComplete
    const inner = control(button) as HTMLButtonElement
    expect(inner.disabled).toBe(true)
    expect(inner.hasAttribute('aria-disabled')).toBe(false)
  })

  test('and so does an icon button', async () => {
    const button = (await mount(
      '<helix-headless-icon-button disabled focusable-when-disabled label="Back"></helix-headless-icon-button>',
    )) as Held
    const inner = control(button) as HTMLButtonElement
    expect(inner.disabled).toBe(false)
    expect(inner.getAttribute('aria-disabled')).toBe('true')
  })

  test('one disabled while it has focus keeps it', async () => {
    for (const how of ['attribute', 'fieldset'] as const) {
      const set = (await mount(
        '<fieldset><helix-headless-button focusable-when-disabled>Save</helix-headless-button><input></fieldset>',
      )) as unknown as HTMLFieldSetElement
      const button = set.querySelector('helix-headless-button') as Held
      await button.updateComplete
      const inner = control(button) as HTMLButtonElement
      button.focus()
      if (hasLayout()) {
        if (how === 'attribute') {
          button.disabled = true
        } else {
          set.disabled = true
        }
      } else {
        /* The order Chromium keeps, which the test DOM has none of: the blur,
           with the host disabled already, and then the callback. */
        button.disabled = true
        const matches = button.matches.bind(button)
        button.matches = ((selector: string) =>
          selector === ':disabled' || matches(selector)) as typeof button.matches
        inner.blur()
        button.formDisabledCallback(true)
      }
      await button.updateComplete
      expect(document.activeElement).toBe(button)
      expect(button.shadowRoot?.activeElement).toBe(inner)
      /* And leaving it, disabled, is the reader's own move. */
      inner.blur()
      await button.updateComplete
      expect(button.shadowRoot?.activeElement ?? null).toBeNull()
      /* Where the page moved focus as it was lost, the page has it. */
      const next = set.querySelector('input') as HTMLInputElement
      if (how === 'attribute') {
        button.disabled = false
        await button.updateComplete
        button.formDisabledCallback(false)
        button.focus()
        button.addEventListener('focusout', () => next.focus(), { once: true })
        inner.blur()
        button.disabled = true
        button.formDisabledCallback(true)
        expect(document.activeElement).toBe(next)
      }
    }
  })

  test('and an enabled one carries no aria-disabled', async () => {
    const button = (await mount(
      '<helix-headless-button focusable-when-disabled>Save</helix-headless-button>',
    )) as Held
    const inner = control(button) as HTMLButtonElement
    expect(inner.hasAttribute('aria-disabled')).toBe(false)
    expect(inner.disabled).toBe(false)
  })

  test('a press reaches no listener and sends no helix-press', async () => {
    const button = (await mount(
      '<helix-headless-button disabled focusable-when-disabled>Save</helix-headless-button>',
    )) as Held
    let heard = 0
    let pressed = 0
    button.addEventListener('click', () => {
      heard += 1
    })
    button.addEventListener('helix-press', () => {
      pressed += 1
    })
    const inner = control(button) as HTMLButtonElement
    inner.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    inner.click()
    button.click()
    expect([heard, pressed]).toEqual([0, 0])
  })

  test('as a submit button, submits nothing, by a press or by Enter in a field', async () => {
    document.body.innerHTML =
      '<form><input name="a" /><input name="b" /><helix-headless-button type="submit" disabled focusable-when-disabled>Send</helix-headless-button></form>'
    const form = document.querySelector('form') as HTMLFormElement
    const button = document.querySelector('helix-headless-button') as Held
    await button.updateComplete
    Object.defineProperty(form, 'elements', { value: [...form.querySelectorAll('input'), button] })
    let submitted = 0
    form.requestSubmit = () => {
      submitted += 1
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      submitted += 1
    })
    ;(control(button) as HTMLElement).click()
    const enter = new KeyboardEvent('keypress', { bubbles: true, cancelable: true, key: 'Enter' })
    form.querySelector('input')?.dispatchEvent(enter)
    expect(submitted).toBe(0)
    button.disabled = false
    await button.updateComplete
    ;(control(button) as HTMLElement).click()
    expect(submitted).toBe(1)
  })

  test('so a tooltip around it opens on focus', async () => {
    await import('../../tooltip/index.js')
    const tip = (await mount(
      '<helix-headless-tooltip content="No changes to save"><helix-headless-button disabled focusable-when-disabled>Save</helix-headless-button></helix-headless-tooltip>',
    )) as Updatable & { open: boolean; updateComplete: Promise<unknown> }
    const button = tip.querySelector('helix-headless-button') as Held
    await button.updateComplete
    const inner = control(button) as HTMLButtonElement
    /* happy-dom never matches `:focus-visible` inside a shadow root, which a
       browser does for keyboard focus there, so the match is supplied. What is
       asserted is that the control takes focus and the tooltip hears it. */
    const matches = inner.matches.bind(inner)
    inner.matches = ((selector: string) =>
      selector === ':focus-visible' || matches(selector)) as typeof inner.matches
    /* happy-dom has no element references, so the tooltip warns that it opened
       with nothing linking it. That is the double's gap, and it is kept quiet. */
    const warn = console.warn
    console.warn = () => {}
    try {
      inner.focus()
      expect(button.shadowRoot?.activeElement).toBe(inner)
      inner.dispatchEvent(new Event('focusin', { bubbles: true, composed: true }))
      await tip.updateComplete
      expect(tip.open).toBe(true)
      /* Enter on the button is refused, and the click it would raise does not
         reach the tooltip, so the reason stays up. */
      inner.click()
      await tip.updateComplete
      expect(tip.open).toBe(true)
    } finally {
      console.warn = warn
      delete (globalThis as unknown as Record<symbol, unknown>)[
        Symbol.for('fusion.helix.tooltip.warmth')
      ]
    }
  })
})
