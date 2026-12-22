import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import {
  formValue,
  hasLayout,
  hasState,
  mount,
  notYetDefined,
  part,
  registerDom,
  settle,
  type Updatable,
} from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../option/index.js')
})

const select = async (extra = ''): Promise<Updatable> => {
  document.body.innerHTML = `<helix-headless-select label="L" name="c" ${extra}>
    <helix-headless-option value="one">Alpha</helix-headless-option>
    <helix-headless-option value="two">Beta</helix-headless-option>
  </helix-headless-select>`
  const host = document.body.firstElementChild as Updatable
  await settle(host)
  return host
}

/* The panel is positioned in a microtask after the render that reveals it, so
   a spec that reads straight after `updateComplete` sees the stylesheet's
   position and not the controller's. Waiting on the flag rather than on a timer
   keeps it honest: if placement never happens this hangs and is reported,
   rather than passing because a guessed delay happened to be long enough. */
const placed = async (surface: HTMLElement): Promise<void> => {
  for (let attempt = 0; attempt < 50 && !surface.hasAttribute('data-placed'); attempt += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

const trigger = (host: Updatable): HTMLElement =>
  part(host as HTMLElement, 'trigger') as HTMLElement
const shown = (host: Updatable): string =>
  (part(host as HTMLElement, 'value') as HTMLElement).textContent?.trim() ?? ''

describe('select', () => {
  test('the options reach the listbox through the slot', async () => {
    /* The options are the consumer's light DOM, slotted into a listbox in this
       component's shadow root, so from the listbox's side its only child is a
       slot: a plain `querySelectorAll` finds the slot and no options, and the
       whole thing comes up empty. */
    const host = await select()
    const listbox = part(host as HTMLElement, 'listbox') as HTMLElement & {
      options: HTMLElement[]
    }
    expect(listbox.options.length).toBe(2)
  })

  test('nothing chosen shows the placeholder', async () => {
    const host = await select('placeholder="Pick one"')
    expect(shown(host)).toBe('Pick one')
  })

  test('the trigger says whether the list is open', async () => {
    const host = await select()
    expect(trigger(host).getAttribute('aria-expanded')).toBe('false')
    ;(host as Updatable & { open: boolean }).open = true
    await settle(host)
    expect(trigger(host).getAttribute('aria-expanded')).toBe('true')
  })

  /* `readonly` was not a Select property at all: the attribute did nothing,
     the list opened and the keys on the trigger changed the answer. */
  test('a read-only select keeps its answer, submits it, and does not open', async () => {
    const host = (await select('readonly value="one"')) as Updatable & {
      open: boolean
      readOnly: boolean
      value: string
    }
    expect(host.readOnly).toBe(true)
    trigger(host).click()
    await settle(host)
    expect(host.open).toBe(false)
    for (const key of ['ArrowRight', 'b', 'ArrowDown']) {
      trigger(host).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }))
      await settle(host)
    }
    expect(host.open).toBe(false)
    expect(host.value).toBe('one')
    expect(formValue(host)).toBe('one')
  })

  test('the answer is the select own, and is what the form submits', async () => {
    // The listbox is the thing being operated, not a second place the answer
    // lives.
    const host = await select('value="one"')
    expect(formValue(host)).toBe('one')
  })

  /* An option whose value held a comma was never shown as chosen: the value
     was split on the comma and neither half was an option. With `multiple`
     the form sent the halves as two answers. */
  test('an option whose value holds a comma is chosen whole', async () => {
    const markup = (extra: string): string => `<helix-headless-select label="M" name="m" ${extra}>
      <helix-headless-option value="x,y">XY</helix-headless-option>
      <helix-headless-option value="z">Zed</helix-headless-option>
    </helix-headless-select>`
    const one = (await mount(markup('value="x,y"'))) as HTMLElement & { value: string }
    await settle(one as unknown as Updatable)
    expect(shown(one as unknown as Updatable)).toBe('XY')
    expect(formValue(one)).toBe('x,y')
    const several = (await mount(markup('multiple value="z,x,y"'))) as HTMLElement
    await settle(several as unknown as Updatable)
    expect(shown(several as unknown as Updatable)).toBe('XY, Zed')
    expect((formValue(several) as FormData).getAll('m')).toEqual(['z', 'x,y'])
    const options = [...several.querySelectorAll('helix-headless-option')] as (HTMLElement & {
      selected: boolean
    })[]
    expect(options.map((option) => option.selected)).toEqual([true, true])
  })

  test('required says so in its own words once asked', async () => {
    const host = await select('required')
    expect(part(host as HTMLElement, 'feedback')).toBeNull()

    host.dispatchEvent(new Event('invalid'))
    await settle(host)
    expect((part(host as HTMLElement, 'feedback') as HTMLElement).textContent?.trim()).toBe(
      'Choose one to continue.',
    )
  })

  test('the inner list is named by the label, not labeled with it', async () => {
    /* The select already shows the words above its trigger, so the listbox
       inside the panel rendering them again put a heading in the dropdown.
       It still needs the name, which is why this is `aria-label` and not a
       dropped attribute: the mixin renders it clipped, so the list keeps a
       name a screen reader reads. */
    const host = (await select()) as unknown as HTMLElement
    const listbox = part(host, 'listbox')
    expect(listbox?.getAttribute('aria-label')).toBe('L')
    expect(listbox?.hasAttribute('label')).toBe(false)
  })

  test('a select named by `aria-label` names its list with it too', async () => {
    /* An inline select has no visible label and is named by `aria-label`, and
       its list opened unnamed, which the missing-name warning reported. */
    const host = await mount(
      `<helix-headless-select aria-label="Sort by" name="c">
        <helix-headless-option value="one">Alpha</helix-headless-option>
      </helix-headless-select>`,
    )
    expect(part(host, 'listbox')?.getAttribute('aria-label')).toBe('Sort by')
  })

  /* Named from outside, the list opened unnamed: neither an id nor the host's
     labels reach a listbox inside another shadow root, so it carries the words. */
  test('a select named by `aria-labelledby` names its list with those words', async () => {
    const host = await mount(
      `<helix-headless-select aria-labelledby="sort-heading" name="c">
        <helix-headless-option value="a">A</helix-headless-option>
      </helix-headless-select>
      <p id="sort-heading">Sort  by</p>`,
    )
    expect(part(host, 'listbox')?.getAttribute('aria-label')).toBe('Sort by')
  })
})

if (hasLayout()) {
  test('the panel is placed rather than left where the stylesheet put it', async () => {
    // The controller was constructed and never started, which is invisible in
    // review: the field renders, the list opens, and the panel simply sits at
    // the host's own top-left, over the label and above the trigger. What says
    // it ran is `position: fixed`, which the controller writes inline and the
    // stylesheet does not: the sheet says `absolute`.
    const host = (await select('open')) as unknown as HTMLElement
    const surface = part(host, 'surface') as HTMLElement
    // Placement is async, so this waits for the flag rather than for a render.
    await placed(surface)
    expect(surface.style.position).toBe('fixed')
  })

  test('the panel is told how wide its trigger is, because CSS cannot ask', async () => {
    // `min-inline-size: 100%` on a `position: fixed` panel is the viewport, so
    // the list came out the full width of the window. The controller publishes
    // the anchor's width and the stylesheet reads that instead.
    const host = (await select('open')) as unknown as HTMLElement
    const surface = part(host, 'surface') as HTMLElement
    await placed(surface)
    expect(surface.style.getPropertyValue('--floating-anchor-inline-size')).toMatch(/^\d+px$/)
  })

  describe('select trigger text', () => {
    /* Only in a browser, and not for layout: what these need is slot
       flattening across two roots. The options are the select's light DOM,
       assigned to a slot that is itself inside a listbox in the select's shadow
       root, and `assignedElements({ flatten: true })` does not resolve that
       chain in happy-dom. `hasLayout` is standing in for "a real engine",
       which is the same thing being asked for. */
    test('the trigger says what is chosen, once the options have arrived', async () => {
      /* Read off the options rather than stored, because the words are the
         consumer's content and a copy goes stale. Which is why it waits: on the
         first render the slot is not assigned, so a select with a value came up
         showing its placeholder. */
      const host = await select('value="two"')
      expect(shown(host)).toBe('Beta')
    })

    test('several chosen are read out together', async () => {
      const host = await select('multiple value="one,two"')
      expect(shown(host)).toBe('Alpha, Beta')
    })
  })
}

if (hasLayout()) {
  describe('select in a browser', () => {
    test('the open panel is in the top layer, not merely positioned', async () => {
      /* A `FloatingController` and a `DismissController` without `showPopover`
         leave the panel an ordinary positioned element: placed correctly, and
         clipped by the first ancestor with `overflow: hidden`.

         `:popover-open` is the only thing that distinguishes the two. A panel
         that is merely visible passes every other spec in this file. */
      const host = (await mount(
        `<helix-headless-select label="Fruit" open>
          <helix-headless-option value="apple">Apple</helix-headless-option>
          <helix-headless-option value="pear">Pear</helix-headless-option>
        </helix-headless-select>`,
      )) as HTMLElement & { updateComplete: Promise<boolean> }
      await host.updateComplete
      const surface = part(host, 'surface') as HTMLElement
      expect(surface.matches(':popover-open')).toBe(true)
    })

    test('a closed panel is not in it, and paints nothing', async () => {
      const host = (await mount(
        `<helix-headless-select label="Fruit">
          <helix-headless-option value="apple">Apple</helix-headless-option>
        </helix-headless-select>`,
      )) as HTMLElement & { updateComplete: Promise<boolean> }
      await host.updateComplete
      const surface = part(host, 'surface') as HTMLElement
      expect(surface.matches(':popover-open')).toBe(false)
      expect(surface.getBoundingClientRect().height).toBe(0)
    })
  })
}

if (hasLayout()) {
  describe('choosing an option with a pointer', () => {
    /* Browser-only because the chain crosses a slot: the option is the
       consumer's element, slotted into the listbox inside the select's shadow
       root, and happy-dom does not propagate an event from slotted content
       through the `<slot>`. Every other spec here chooses by setting `value` or
       by calling `select()`, neither of which exercises a pointer at all. */
    const opened = async (attrs = ''): Promise<Updatable & { value: string }> => {
      const host = (await mount(
        `<helix-headless-select label="Fruit" name="fruit" ${attrs}>
          <helix-headless-option value="apple">Apple</helix-headless-option>
          <helix-headless-option value="pear">Pear</helix-headless-option>
        </helix-headless-select>`,
      )) as Updatable & { value: string }
      await host.updateComplete
      ;(part(host as HTMLElement, 'trigger') as HTMLElement).click()
      await host.updateComplete
      return host
    }

    const press = async (host: HTMLElement, value: string): Promise<void> => {
      const option = host.querySelector(`helix-headless-option[value="${value}"]`) as HTMLElement
      await (option as unknown as { updateComplete: Promise<boolean> }).updateComplete
      const row = option.shadowRoot?.querySelector('[part~="item"]') as HTMLElement | null
      if (!row) {
        throw new Error('the option renders no row, so there is nothing to press')
      }
      row.click()
      await (host as unknown as { updateComplete: Promise<boolean> }).updateComplete
      await new Promise((done) => setTimeout(done, 20))
    }

    test('a click chooses the option and the trigger says so', async () => {
      const host = await opened()
      await press(host as HTMLElement, 'pear')
      expect(host.value).toBe('pear')
      expect((part(host as HTMLElement, 'trigger') as HTMLElement).textContent?.trim()).toBe('Pear')
    })

    test('and it closes, because the question has been answered', async () => {
      const host = await opened()
      await press(host as HTMLElement, 'pear')
      expect(hasState(host as HTMLElement, 'open')).toBe(false)
    })

    test('a multiple stays open, and the answers accumulate', async () => {
      /* A multi-select that shut after each pick is a control the reader has to
         reopen to use again. */
      const host = await opened('multiple')
      await press(host as HTMLElement, 'pear')
      expect(hasState(host as HTMLElement, 'open')).toBe(true)
      await press(host as HTMLElement, 'apple')
      expect(host.value).toBe('pear,apple')
      expect(hasState(host as HTMLElement, 'open')).toBe(true)
    })
  })
}

describe('the trigger closes the panel it opened', () => {
  /* A real press is `pointerdown` then `click`, and the order is the whole bug:
     the dismisser listens on `pointerdown` and the trigger toggles on `click`.
     Dispatching `click` alone never reaches the dismisser and the spec passes
     on the broken code. */
  const press = (el: Element): void => {
    for (const type of ['pointerdown', 'pointerup']) {
      el.dispatchEvent(new Event(type, { bubbles: true, composed: true }))
    }
    el.dispatchEvent(new Event('click', { bubbles: true, composed: true }))
  }

  test('a second press closes it, rather than closing and reopening', async () => {
    const host = (await select()) as Updatable & { open: boolean }
    const trigger = part(host, 'trigger') as HTMLElement

    press(trigger)
    await settle(host)
    expect(host.open).toBe(true)

    press(trigger)
    await settle(host)
    expect(host.open).toBe(false)

    press(trigger)
    await settle(host)
    expect(host.open).toBe(true)
  })

  test('and a press outside still closes it, which is what the boundary is for', async () => {
    // The trigger joined the boundary; the rest of the document must not have.
    const host = (await select()) as Updatable & { open: boolean }
    press(part(host, 'trigger') as HTMLElement)
    await settle(host)
    expect(host.open).toBe(true)

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
    await settle(host)
    expect(host.open).toBe(false)
  })
})

describe('select holding several, in its form', () => {
  test('sends one entry per answer, and one answer as the string it is', async () => {
    /* A server read `c=one,two` from this and `c=one&c=two` from Date
       Picker for the same shape of answer. One entry each is what a native
       `<select multiple>` sends. */
    const several = await select('multiple default-value="one,two"')
    expect((formValue(several as unknown as HTMLElement) as FormData).getAll('c')).toEqual([
      'one',
      'two',
    ])
    const one = await select('default-value="two"')
    expect(formValue(one as unknown as HTMLElement)).toBe('two')
  })
})

describe('the keyboard in a select', () => {
  type Select = Updatable & { open: boolean; selectedIndex: number; value: string }

  const key = (target: Element, name: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: name,
    })
    target.dispatchEvent(event)
    return event
  }

  const list = (host: Updatable): HTMLElement => part(host as HTMLElement, 'listbox') as HTMLElement

  const active = (host: Updatable): string | undefined =>
    [
      ...(host as HTMLElement).querySelectorAll<HTMLElement & { active: boolean }>(
        'helix-headless-option',
      ),
    ]
      .find((option) => option.active)
      ?.textContent?.trim()

  test('in the open list the arrows move without choosing, and Enter chooses and closes', async () => {
    /* Measured before this: each ArrowDown chose the next option, sent
       `change` and shut the panel, so a reader moved one option per opening. */
    const host = (await select()) as Select
    key(trigger(host), 'Enter')
    await settle(host)
    expect(host.open).toBe(true)
    expect(active(host)).toBe('Alpha')
    key(list(host), 'ArrowDown')
    await settle(host)
    expect(host.value).toBe('')
    expect(host.open).toBe(true)
    expect(active(host)).toBe('Beta')
    key(list(host), 'Enter')
    await settle(host)
    expect(host.value).toBe('two')
    expect(host.open).toBe(false)
  })

  test('Enter or a press on the option already chosen closes the list, as a native select does', async () => {
    /* Measured before this: the list saw no change, so nothing closed it. */
    const host = (await select('value="two"')) as Select
    key(trigger(host), 'Enter')
    await settle(host)
    expect(host.open).toBe(true)
    key(list(host), 'Enter')
    await settle(host)
    expect(host.open).toBe(false)
    expect(host.value).toBe('two')
    /* A press reaches the list through a slot, which happy-dom does not
       propagate from slotted content: the browser run checks it. */
    if (hasLayout()) {
      host.open = true
      await settle(host)
      ;(host as unknown as HTMLElement)
        .querySelector<HTMLElement & { select(): void }>('[value="two"]')
        ?.select()
      await settle(host)
      expect(host.open).toBe(false)
    }
  })

  test('Tab closes the list and leaves focus to move on', async () => {
    const host = (await select('open')) as Select
    const event = key(list(host), 'Tab')
    await settle(host)
    expect(host.open).toBe(false)
    expect(event.defaultPrevented).toBe(false)
  })

  test('a letter on the closed trigger chooses the option it starts', async () => {
    const host = (await select()) as Select
    key(trigger(host), 'b')
    await settle(host)
    expect(host.value).toBe('two')
    expect(host.open).toBe(false)
  })

  test('ArrowRight and ArrowLeft choose the next and the previous option, closed', async () => {
    /* React Aria's Select, and a native select on Windows. Nothing chosen,
       either arrow takes the first; at either end the choice stays. */
    const host = (await select()) as Select
    key(trigger(host), 'ArrowRight')
    await settle(host)
    expect(host.value).toBe('one')
    key(trigger(host), 'ArrowRight')
    await settle(host)
    expect(host.value).toBe('two')
    expect(host.open).toBe(false)
    key(trigger(host), 'ArrowRight')
    await settle(host)
    expect(host.value).toBe('two')
    key(trigger(host), 'ArrowLeft')
    await settle(host)
    expect(host.value).toBe('one')
    expect(shown(host)).toBe('Alpha')
  })

  /* `inlineStep`'s rule, which every horizontal pair here follows. Measured
     before this: ArrowLeft on a closed right-to-left select picked the option
     before. */
  test('the other way round on a right-to-left page', async () => {
    const host = (await select('dir="rtl" default-value="one"')) as Select
    key(trigger(host), 'ArrowLeft')
    await settle(host)
    expect(host.value).toBe('two')
    key(trigger(host), 'ArrowRight')
    await settle(host)
    expect(host.value).toBe('one')
  })

  test('and choose nothing with multiple, where a choice is made in the list', async () => {
    const host = (await select('multiple')) as Select
    const event = key(trigger(host), 'ArrowRight')
    await settle(host)
    expect(host.value).toBe('')
    expect(event.defaultPrevented).toBe(false)
  })

  test('ArrowUp opens the list on the last option where none is chosen', async () => {
    const host = (await select()) as Select
    key(trigger(host), 'ArrowUp')
    await settle(host)
    expect(host.open).toBe(true)
    expect(active(host)).toBe('Beta')
  })
})

describe('select and the options it holds', () => {
  type Select = Updatable & { selectedIndex: number; value: string }

  test('selectedIndex moves the value, the trigger and the form together', async () => {
    const host = (await select('default-value="two"')) as Select
    host.selectedIndex = 0
    await settle(host)
    expect(host.value).toBe('one')
    expect(shown(host)).toBe('Alpha')
    expect(formValue(host as unknown as HTMLElement)).toBe('one')
  })

  test('an option marked selected in the markup is the default value', async () => {
    document.body.innerHTML = `<helix-headless-select label="L" name="c">
      <helix-headless-option value="one">Alpha</helix-headless-option>
      <helix-headless-option value="two" selected>Beta</helix-headless-option>
    </helix-headless-select>`
    const host = document.body.firstElementChild as Select
    await settle(host)
    expect(host.value).toBe('two')
    expect(shown(host)).toBe('Beta')
  })

  test('removing the chosen option takes it out of the value and the form', async () => {
    const host = (await select('default-value="two"')) as Select
    ;(host as HTMLElement).querySelector('[value="two"]')?.remove()
    await settle(host)
    await settle(host)
    expect(host.value).toBe('')
    expect(shown(host)).toBe('Choose')
    expect(formValue(host as unknown as HTMLElement)).toBeNull()
  })

  test('relabeling the chosen option relabels the trigger', async () => {
    const host = (await select('default-value="two"')) as Select
    const chosen = (host as HTMLElement).querySelector('[value="two"]') as HTMLElement
    chosen.textContent = 'Bravo'
    await new Promise((resolve) => setTimeout(resolve, 0))
    await settle(host)
    expect(shown(host)).toBe('Bravo')
  })
})

describe('what the trigger shows', () => {
  /* React Aria's SelectValue draws the trigger from the chosen item; Helix
     showed the words alone. */
  test('value-content draws it from the chosen options', async () => {
    const host = (await select('default-value="two"')) as Updatable & {
      valueContent?: (chosen: readonly { text: string; value: string }[]) => unknown
    }
    host.valueContent = (chosen) => `★ ${chosen.map((one) => one.text).join('')}`
    await settle(host)
    expect(shown(host)).toBe('★ Beta')
  })

  test('and nothing chosen still shows the placeholder', async () => {
    const host = (await select('placeholder="Pick one"')) as Updatable & {
      valueContent?: () => unknown
    }
    host.valueContent = () => 'never'
    await settle(host)
    expect(shown(host)).toBe('Pick one')
  })

  test('several chosen are a list in the reader’s language', async () => {
    const english = await select('multiple default-value="one,two"')
    expect(shown(english)).toBe('Alpha, Beta')
    const japanese = await select('multiple lang="ja" default-value="one,two"')
    expect(shown(japanese)).toBe('Alpha Beta')
  })
})

describe('a select with an option that is a link', () => {
  const followed: string[] = []
  /* Caught on the way down and kept from navigating, for one test at a time:
     left on the document, it would cancel every link click in the files after
     this one. */
  const follow = (event: Event): void => {
    if (event.target instanceof HTMLAnchorElement) {
      followed.push(event.target.getAttribute('href') ?? '')
      event.preventDefault()
    }
  }
  const catchLinks = (): void => {
    followed.length = 0
    document.addEventListener('click', follow, { capture: true })
  }
  afterEach(() => document.removeEventListener('click', follow, { capture: true }))
  const linked = async (): Promise<Updatable & { open: boolean; value: string }> => {
    document.body.innerHTML = `<helix-headless-select label="L">
      <helix-headless-option value="home">Home</helix-headless-option>
      <helix-headless-option value="docs" href="/docs">Docs</helix-headless-option>
    </helix-headless-select>`
    const host = document.body.firstElementChild as Updatable & { open: boolean; value: string }
    host.open = true
    await settle(host)
    return host
  }

  test('follows it, selects nothing, and closes as a choice does', async () => {
    catchLinks()
    const host = await linked()
    ;(host.children[1] as HTMLElement & { select(): void }).select()
    await settle(host)
    expect(followed).toEqual(['/docs'])
    expect(host.value).toBe('')
    expect(host.open).toBe(false)
  })

  test('stays open and follows nothing where the page cancels it', async () => {
    catchLinks()
    const host = await linked()
    host.addEventListener('helix-before-select', (event) => event.preventDefault())
    ;(host.children[1] as HTMLElement & { select(): void }).select()
    await settle(host)
    expect(followed).toEqual([])
    expect(host.open).toBe(true)
  })
})

describe('a list opened over its trigger', () => {
  /* The geometry is `align.pure.spec.ts`'s and the browser's; this is that the
     select places the list itself, as a floating panel is placed, and takes it
     back on close. */
  test('is placed by the select, on no side of the trigger, and released on close', async () => {
    const host = (await select('position="item-aligned" default-value="two"')) as Updatable & {
      open: boolean
    }
    host.open = true
    await settle(host)
    await settle(part(host as unknown as HTMLElement, 'listbox') as unknown as Updatable)
    await settle(host)
    const surface = part(host as unknown as HTMLElement, 'surface') as HTMLElement
    expect(surface.hasAttribute('data-placed')).toBe(true)
    expect(surface.hasAttribute('data-placement')).toBe(false)
    expect(surface.style.position).toBe('fixed')
    expect(surface.style.translate).toMatch(/px .*px$/)
    host.open = false
    await settle(host)
    expect(surface.hasAttribute('data-placed')).toBe(false)
  })
})

/**
 * Runs a mount against a stated platform rather than the one running the suite,
 * as Kbd's spec does: this file also runs in a browser, on the host's own agent.
 */
const onPlatform = async <T>(agent: string, run: () => Promise<T>): Promise<T> => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: agent })
  try {
    return await run()
  } finally {
    if (original === undefined) {
      delete (navigator as { userAgent?: string }).userAgent
    } else {
      Object.defineProperty(navigator, 'userAgent', original)
    }
  }
}

describe('a choice made on the closed trigger', () => {
  const press = (host: Updatable, name: string): void => {
    trigger(host).dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: name }),
    )
  }
  const said = async (host: Updatable): Promise<string | undefined> => {
    /* The region fills a frame after it is drawn, so that a reader hears it. */
    await new Promise((resolve) => requestAnimationFrame(resolve))
    await settle(host)
    return part(host as HTMLElement, 'live')?.textContent?.trim()
  }

  test('is said aloud on an Apple device, where VoiceOver does not read the new name', async () => {
    await onPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', async () => {
      const host = await select()
      press(host, 'b')
      expect(await said(host)).toBe('Beta')
      press(host, 'ArrowLeft')
      expect(await said(host)).toBe('Alpha')
    })
  })

  test('and draws no region elsewhere, where screen readers read the new name', async () => {
    await onPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', async () => {
      const host = await select()
      press(host, 'b')
      await settle(host)
      expect((host as unknown as { value: string }).value).toBe('two')
      expect(part(host as HTMLElement, 'live')).toBeNull()
    })
  })
})

describe('a select a browser can autofill', () => {
  const hidden = (host: Updatable): HTMLSelectElement | null =>
    (host as HTMLElement).shadowRoot?.querySelector('select') ?? null

  test('keeps a hidden native select with the same options, and takes what is filled', async () => {
    /* React Aria's HiddenSelect: a browser fills native fields only. */
    const host = (await select('autocomplete="country"')) as Updatable & { value: string }
    const field = hidden(host) as HTMLSelectElement
    expect(field.getAttribute('autocomplete')).toBe('country')
    expect(field.getAttribute('aria-hidden')).toBe('true')
    expect(field.tabIndex).toBe(-1)
    expect(field.hasAttribute('name')).toBe(false)
    expect([...field.options].map((option) => [option.value, option.text])).toEqual([
      ['', ''],
      ['one', 'Alpha'],
      ['two', 'Beta'],
    ])
    field.value = 'two'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settle(host)
    expect(host.value).toBe('two')
    expect(shown(host)).toBe('Beta')
    expect(formValue(host as unknown as HTMLElement)).toBe('two')
  })

  test('follows the value chosen in the list', async () => {
    const host = (await select('autocomplete="country"')) as Updatable & { value: string }
    host.value = 'two'
    await settle(host)
    expect(hidden(host)?.value).toBe('two')
  })

  test('takes every option filled in, with multiple', async () => {
    const host = (await select('autocomplete="country" multiple')) as Updatable & {
      value: string
    }
    const field = hidden(host) as HTMLSelectElement
    expect(field.multiple).toBe(true)
    for (const option of field.options) {
      option.selected = option.value !== ''
    }
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settle(host)
    expect(host.value).toBe('one,two')
  })

  test('draws nothing without autocomplete', async () => {
    const host = await select()
    expect(hidden(host)).toBeNull()
  })

  test('sends the page one input, with the filled value', async () => {
    /* A fill as Chromium sends it: the select's composed `input`, then its
       `change`. Measured before this, the page heard `input` twice, the
       first with the old value. */
    const host = (await select('autocomplete="country"')) as Updatable & { value: string }
    const heard: string[] = []
    ;(host as unknown as HTMLElement).addEventListener('input', () => heard.push(host.value))
    const field = hidden(host) as HTMLSelectElement
    field.value = 'two'
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settle(host)
    expect(heard).toEqual(['two'])
  })
})

describe('an option whose definition loads after it was added', () => {
  /* The host hears the definition from `whenDefined`, a microtask after it,
     and both elements then render. */
  const upgraded = async (...elements: Element[]): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
      await new Promise((done) => setTimeout(done, 0))
      await Promise.all(
        elements.map((one) => (one as Element & { updateComplete?: unknown }).updateComplete),
      )
    }
  }
  /* The options are this element's children, which reach the listbox through
     a slot, so the select is what hears the upgrade and tells the listbox. */
  test('is selected by the value the select names, and its words are on the trigger', async () => {
    const host = await mount(
      '<helix-headless-select label="L" name="c" default-value="two"><helix-headless-option value="one">One</helix-headless-option></helix-headless-select>',
    )
    const late = notYetDefined('helix-headless-option')
    Object.assign(late.element, { value: 'two' })
    late.element.textContent = 'Two'
    host.append(late.element)
    await upgraded(host)
    late.define()
    await upgraded(host, late.element, part(host, 'listbox') as Element)
    expect(hasState(late.element, 'selected')).toBe(true)
    expect(part(host, 'value')?.textContent?.trim()).toBe('Two')
  })
})

/* A pointer opens the list with no option lit until one is pointed at, as
   Menu has it; Enter and Space light the chosen option, or the first. A click
   from a mouse, pen or touch counts its presses in `detail`, and one a key
   makes has none. */
describe('how the list opens', () => {
  const click = (target: HTMLElement, detail: number) =>
    target.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, detail }),
    )
  const lit = (host: HTMLElement) =>
    [...host.querySelectorAll('helix-headless-option')].filter((option) =>
      hasState(option as HTMLElement, 'active'),
    )

  test('opened by a pointer, lights no option', async () => {
    const host = (await select('value="two"')) as Updatable & { open: boolean }
    click(part(host, 'trigger') as HTMLElement, 1)
    await settle(host)
    expect(host.open).toBe(true)
    expect(lit(host)).toHaveLength(0)
  })

  test('opened by Enter or Space, lights the chosen option', async () => {
    const host = (await select('value="two"')) as Updatable & { open: boolean }
    click(part(host, 'trigger') as HTMLElement, 0)
    await settle(host)
    expect(host.open).toBe(true)
    expect(lit(host).map((option) => option.getAttribute('value'))).toEqual(['two'])
  })
})

test('a refused choice is not marked in the list', async () => {
  const host = (await mount(
    '<helix-headless-select label="L" value="a"><helix-headless-option value="a">A</helix-headless-option><helix-headless-option value="b">B</helix-headless-option></helix-headless-select>',
  )) as HTMLElement & { renderRoot: ShadowRoot; updateComplete: Promise<unknown>; value: string }
  host.addEventListener('helix-before-change', (event) => event.preventDefault())
  const list = host.renderRoot.querySelector('helix-headless-listbox') as HTMLElement & {
    requestValue(next: string): boolean
    value: string
  }
  list.requestValue('b')
  await host.updateComplete
  expect([host.value, list.value]).toEqual(['a', 'a'])
})
