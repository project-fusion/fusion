import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom, settle } from '@fusion.dev/helix-testing/dom'

/**
 * One change, one pair of native announcements, however many elements are inside.
 *
 * **A composed control announces twice unless it stops its child.** A
 * `<helix-headless-select>` renders a `<helix-headless-listbox>`: the listbox
 * dispatches `input` and `change` from its own host, `input` is composed by
 * specification, and the pair crosses the select's shadow boundary to arrive
 * beside the select's own. Measured on the styled tier before the fix, one
 * choice made on the inner listbox produced `input` twice and `change` three
 * times. The prefixed request never had this, every one of those components
 * already stopping the child's `helix-before-change` and speaking for itself.
 *
 * Across families rather than in each family's own file, because what is being
 * asserted is a property of the composition and the bug was invisible from
 * inside any one of them: each component was individually correct.
 *
 * The inner control is found rather than named, so a family that gains one is
 * covered without this file being edited, and a family that stops rendering one
 * says so instead of quietly passing.
 */
beforeAll(async () => {
  registerDom()
  /* The families this exercises, not the barrel.
   *
   * `hydration.dom.spec.ts` collects its tag list by patching
   * `customElements.define` and importing the barrel, so whichever file
   * evaluates the barrel first is the one that sees the registrations: a second
   * import is a module-cache hit and defines nothing. Importing it here leaves
   * that spec with an empty list and a `mounted` count of zero, which it reports
   * as a floor failure rather than as the collision it is.
   *
   * Naming the families is the right shape for this file anyway: it is a
   * cross-family spec, not an every-family one. */
  await Promise.all([
    import('../chat/index.js'),
    import('../checkbox/index.js'),
    import('../color-picker/index.js'),
    import('../checkbox-group/index.js'),
    import('../color-input/index.js'),
    import('../combobox/index.js'),
    import('../command/index.js'),
    import('../date-input/index.js'),
    import('../file-input/index.js'),
    import('../input/index.js'),
    import('../listbox/index.js'),
    import('../number-input/index.js'),
    import('../pin-input/index.js'),
    import('../option/index.js'),
    import('../pagination/index.js'),
    import('../select/index.js'),
    import('../slider/index.js'),
    import('../switch/index.js'),
    import('../textarea/index.js'),
    import('../time-input/index.js'),
    import('../video/index.js'),
  ])
})

const OPTIONS = `<helix-headless-option value="a">A</helix-headless-option><helix-headless-option value="b">B</helix-headless-option>`

const COMPOSED: Array<[string, string]> = [
  ['helix-headless-select', `<helix-headless-select label="L">${OPTIONS}</helix-headless-select>`],
  [
    'helix-headless-combobox',
    `<helix-headless-combobox label="L">${OPTIONS}</helix-headless-combobox>`,
  ],
  [
    'helix-headless-date-input',
    `<helix-headless-date-input label="L"></helix-headless-date-input>`,
  ],
  [
    'helix-headless-time-input',
    `<helix-headless-time-input label="L"></helix-headless-time-input>`,
  ],
  [
    'helix-headless-color-input',
    `<helix-headless-color-input label="L"></helix-headless-color-input>`,
  ],
  [
    'helix-headless-pagination-size',
    `<helix-headless-pagination-size default-value="10" sizes="10,25"></helix-headless-pagination-size>`,
  ],
]

/** The control this one renders, whichever it is, found by the API it answers to. */
const innerControl = (
  host: HTMLElement,
): (HTMLElement & { requestValue(next: string): boolean }) | undefined => {
  const root = (host as unknown as { renderRoot?: ParentNode }).renderRoot
  return [...(root?.querySelectorAll('*') ?? [])].find(
    (element) =>
      element !== host &&
      typeof (element as { requestValue?: unknown }).requestValue === 'function',
  ) as (HTMLElement & { requestValue(next: string): boolean }) | undefined
}

/**
 * A whole change in the inner control: its request, and for one that is
 * dragged, the release that settles it.
 *
 * Color Picker sends `change` when a drag or a key settles, as
 * `<input type="color">` does, so a request alone is one step of a drag and
 * Color Input rightly relays `input` alone for it. The release is the inner
 * range's own `change`.
 */
const changeInner = (
  tag: string,
  inner: HTMLElement & { requestValue(next: string): boolean },
): void => {
  if (tag === 'helix-headless-pagination-size') {
    /* A size, which is all its select offers. */
    inner.requestValue('25')
    return
  }
  if (tag !== 'helix-headless-color-input') {
    inner.requestValue('b')
    return
  }
  inner.requestValue('#336699')
  ;(inner as unknown as { renderRoot: ParentNode }).renderRoot
    .querySelector('input[type="range"]')
    ?.dispatchEvent(new Event('change'))
}

describe('a control that renders another control', () => {
  test.each(COMPOSED)('%s announces once, not once per element', async (tag, markup) => {
    const host = (await mount(markup)) as HTMLElement
    /* A field draws a long picker once the reader points at it. */
    host.dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    await settle(host)
    const inner = innerControl(host)
    expect(inner, `${tag} renders no inner value control`).toBeDefined()

    const heard: string[] = []
    for (const type of ['change', 'input']) {
      host.addEventListener(type, (event) => {
        heard.push(`${type}@${(event.composedPath()[0] as Element).localName}`)
      })
    }
    if (inner) {
      changeInner(tag, inner)
    }
    await settle(host)

    /* Named by element rather than counted, so a failure says which one spoke
       out of turn instead of only that the total was wrong. */
    expect(heard.toSorted()).toEqual([`change@${tag}`, `input@${tag}`])
  })
})

describe('a palette, which is the case that announces nothing', () => {
  /* `Command` renders a listbox and is deliberately not a value control: a
     command ran, nothing changed value. So the correct native count here is
     zero, and the leak to guard against is the listbox's `input` crossing the
     boundary and describing a value the palette does not have. Same leak as the
     five above and the opposite expectation, which is why it is asserted
     separately rather than folded into the table. */
  test('command relays no native, because nothing changed', async () => {
    const host = (await mount(
      `<helix-headless-command label="L">${OPTIONS}</helix-headless-command>`,
    )) as HTMLElement
    await settle(host)
    const inner = innerControl(host)
    expect(inner, 'command renders no inner listbox').toBeDefined()

    const heard: string[] = []
    for (const type of ['change', 'input']) {
      host.addEventListener(type, (event) => {
        heard.push(`${type}@${(event.composedPath()[0] as Element).localName}`)
      })
    }
    inner?.requestValue('b')
    await settle(host)

    expect(heard).toEqual([])
  })
})

describe('a group whose members are controls in their own right', () => {
  /* Checkbox Group is the one where this is not obvious. Each box is
     form-associated and submits itself, so each announces, and the group has a
     value of its own and announces too: unstopped, one click puts three events
     at a consumer listening on the group, two of them describing one box rather
     than the set. Radio Group and Toggle Group never had it, their members being
     option-shaped and announcing nothing. */
  test('the group is the single voice for the set', async () => {
    const host = (await mount(
      `<helix-headless-checkbox-group label="L"><helix-headless-checkbox value="a">A</helix-headless-checkbox><helix-headless-checkbox value="b">B</helix-headless-checkbox></helix-headless-checkbox-group>`,
    )) as HTMLElement
    await settle(host)

    const heard: string[] = []
    for (const type of ['change', 'input']) {
      host.addEventListener(type, (event) => {
        heard.push(`${type}@${(event.composedPath()[0] as Element).localName}`)
      })
    }
    const box = host.querySelector('helix-headless-checkbox') as HTMLElement
    const inner = (box as unknown as { renderRoot: ParentNode }).renderRoot.querySelector(
      'input',
    ) as HTMLInputElement
    inner.click()
    await settle(host)

    expect(heard.toSorted()).toEqual([
      'change@helix-headless-checkbox-group',
      'input@helix-headless-checkbox-group',
    ])
  })

  /* The other half, and the reason the stop is `stopImmediatePropagation` at
     the group rather than something the box does: a box remains a control and a
     consumer listening on one still hears it. */
  test('a listener on the box still hears the box', async () => {
    const host = (await mount(
      `<helix-headless-checkbox-group label="L"><helix-headless-checkbox value="a">A</helix-headless-checkbox></helix-headless-checkbox-group>`,
    )) as HTMLElement
    await settle(host)

    const box = host.querySelector('helix-headless-checkbox') as HTMLElement
    const heard: string[] = []
    for (const type of ['change', 'input']) {
      box.addEventListener(type, () => heard.push(type))
    }
    const inner = (box as unknown as { renderRoot: ParentNode }).renderRoot.querySelector(
      'input',
    ) as HTMLInputElement
    inner.click()
    await settle(host)

    expect(heard.toSorted()).toEqual(['change', 'input'])
  })
})

describe('a control that renders a native control', () => {
  /* **`input` is composed by specification, so the inner control's own event
     leaves the shadow root.** Every form control here renders a real `<input>`
     or `<textarea>` and announces `input` from the host beside it, so one
     keystroke reaches a consumer twice and one of the two carries the value from
     before the change. Measured in Chrome 148 on `<helix-headless-checkbox>`: `input`
     from the inner control with `checked` still false, then
     `helix-before-check`, then `input` from the host with it true. Stopping the
     inner `change` and not the inner `input` is half the pair. */
  const NATIVE: Array<[string, string, 'bare' | 'check' | 'text']> = [
    ['helix-headless-input', `<helix-headless-input label="L"></helix-headless-input>`, 'text'],
    [
      'helix-headless-textarea',
      `<helix-headless-textarea label="L"></helix-headless-textarea>`,
      'text',
    ],
    [
      'helix-headless-number-input',
      `<helix-headless-number-input label="L"></helix-headless-number-input>`,
      'text',
    ],
    ['helix-headless-slider', `<helix-headless-slider label="L"></helix-headless-slider>`, 'text'],
    [
      'helix-headless-checkbox',
      `<helix-headless-checkbox label="L"></helix-headless-checkbox>`,
      'check',
    ],
    ['helix-headless-switch', `<helix-headless-switch label="L"></helix-headless-switch>`, 'check'],
    /* The two that announce through no value mixin, so a sweep starting from
       `MixinControllerValue` does not reach them. File Input declares `input`
       and the escape is the inner `<input type="file">`'s; Color Picker stops
       its hue and alpha rails and its two area axes are inline. */
    [
      'helix-headless-file-input',
      `<helix-headless-file-input label="L"></helix-headless-file-input>`,
      'bare',
    ],
    [
      'helix-headless-color-picker',
      `<helix-headless-color-picker></helix-headless-color-picker>`,
      'text',
    ],
  ]

  test.each(NATIVE)('%s announces once, not once per element', async (tag, markup, kind) => {
    const host = (await mount(markup)) as HTMLElement
    await settle(host)
    const inner = (host as unknown as { renderRoot: ParentNode }).renderRoot.querySelector(
      'input, textarea',
    ) as HTMLInputElement | HTMLTextAreaElement
    expect(inner, `${tag} renders no native control`).toBeDefined()

    const heard: string[] = []
    host.addEventListener('input', (event) => {
      heard.push((event.composedPath()[0] as Element).localName)
    })
    if (kind === 'check') {
      ;(inner as HTMLInputElement).click()
    } else if (kind === 'bare') {
      /* A file input refuses a programmatic `value`, which is the platform
         protecting the filesystem rather than anything about this element, and
         it announces off `change` rather than off `input`: the inner control
         sends both and this element answers the second. Both are dispatched so
         the assertion sees whatever escapes, which before the fix was the inner
         `input` and nothing of this element's. */
      inner.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
      inner.dispatchEvent(new Event('change', { bubbles: true }))
    } else {
      inner.value = '7'
      inner.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    }
    await settle(host)

    /* Named by element rather than counted, so a failure says which one spoke
       out of turn rather than only that the total was wrong. */
    expect(heard).toEqual([tag])
  })
})

describe('the native pair a control sends', () => {
  /* Measured in Chrome 148 rather than recalled: `change` is `bubbles: true,
     composed: false` and `input` is `bubbles: true, composed: true`. The
     difference matters where a consumer puts a Helix control inside a shadow
     root of their own, which is where a composed `change` would escape and a
     native `<input>`'s would not. */
  test('change does not cross a shadow boundary, the way the platform sends it', async () => {
    const host = (await mount(
      `<helix-headless-input label="L"></helix-headless-input>`,
    )) as HTMLElement
    await settle(host)

    const flags: Record<string, boolean> = {}
    host.addEventListener('change', (event) => {
      flags.bubbles = event.bubbles
      flags.composed = event.composed
    })
    /* Through the control's own commit path rather than by dispatching the
       event under test, which would assert the flags the test just wrote. The
       inner field commits and the host relays. */
    const field = (host as unknown as { renderRoot: ParentNode }).renderRoot.querySelector(
      'input',
    ) as HTMLInputElement
    field.value = 'Ada'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settle(host)

    expect(flags).toEqual({ bubbles: true, composed: false })
  })

  test('input still crosses one, because the platform composes that half', async () => {
    const host = (await mount(
      `<helix-headless-listbox label="L">${OPTIONS}</helix-headless-listbox>`,
    )) as HTMLElement & { requestValue(next: string): boolean }
    await settle(host)

    const flags: Record<string, boolean> = {}
    host.addEventListener('input', (event) => {
      flags.bubbles = event.bubbles
      flags.composed = event.composed
    })
    host.requestValue('b')
    await settle(host)

    expect(flags).toEqual({ bubbles: true, composed: true })
  })
})

describe('no family lets an inner native control speak in its name', () => {
  /* **The population is what a family renders, not whether it is a form
     control.** Read the narrower way this misses Video, whose scrubber and
     volume rail are `<input type="range">` in a component that declares no
     `input` at all: a media component with two rails in its chrome is neither a
     form control nor exempt from the leak.

     So every family that renders an `<input>`, `<textarea>` or `<select>` is
     listed here, and the assertion is the one thing true of all of them however
     they differ: whatever a consumer hears on the host is the host's. What each
     family announces of its own is the table above and the two cases either side
     of it. This is only about what escapes. */
  const RENDERS_NATIVE: Array<[string, string]> = [
    [
      'helix-headless-chat',
      `<helix-headless-chat label="L"><helix-headless-chat-composer slot="composer"></helix-headless-chat-composer></helix-headless-chat>`,
    ],
    ['helix-headless-checkbox', `<helix-headless-checkbox label="L"></helix-headless-checkbox>`],
    [
      'helix-headless-checkbox-group',
      `<helix-headless-checkbox-group label="L"><helix-headless-checkbox label="a" value="a"></helix-headless-checkbox></helix-headless-checkbox-group>`,
    ],
    [
      'helix-headless-color-input',
      `<helix-headless-color-input label="L"></helix-headless-color-input>`,
    ],
    ['helix-headless-color-picker', `<helix-headless-color-picker></helix-headless-color-picker>`],
    ['helix-headless-combobox', `<helix-headless-combobox label="L"></helix-headless-combobox>`],
    [
      'helix-headless-date-input',
      `<helix-headless-date-input label="L"></helix-headless-date-input>`,
    ],
    [
      'helix-headless-file-input',
      `<helix-headless-file-input label="L"></helix-headless-file-input>`,
    ],
    ['helix-headless-input', `<helix-headless-input label="L"></helix-headless-input>`],
    [
      'helix-headless-listbox',
      `<helix-headless-listbox filterable label="L"></helix-headless-listbox>`,
    ],
    [
      'helix-headless-number-input',
      `<helix-headless-number-input label="L"></helix-headless-number-input>`,
    ],
    ['helix-headless-pin-input', `<helix-headless-pin-input label="L"></helix-headless-pin-input>`],
    ['helix-headless-slider', `<helix-headless-slider label="L"></helix-headless-slider>`],
    ['helix-headless-switch', `<helix-headless-switch label="L"></helix-headless-switch>`],
    ['helix-headless-textarea', `<helix-headless-textarea label="L"></helix-headless-textarea>`],
    [
      'helix-headless-time-input',
      `<helix-headless-time-input label="L"></helix-headless-time-input>`,
    ],
    ['helix-headless-video', `<helix-headless-video label="L"></helix-headless-video>`],
  ]

  test.each(RENDERS_NATIVE)('%s speaks for its own controls', async (_tag, markup) => {
    const host = (await mount(markup)) as HTMLElement
    await settle(host)
    for (const child of host.querySelectorAll('*')) {
      await settle(child as HTMLElement)
    }
    /* Down through every shadow root, not just this element's own. Several of
       these render their native control inside a child's: Chat's composer, a
       group's members, the pickers' field. That is exactly where a composed
       `input` starts its journey, so a query stopping at the host's own root
       would report them clean by never looking at them. */
    const inners: HTMLInputElement[] = []
    const dig = (root: ParentNode): void => {
      for (const node of root.querySelectorAll('*')) {
        if (['input', 'select', 'textarea'].includes(node.localName)) {
          inners.push(node as HTMLInputElement)
        }
        if (node.shadowRoot) {
          dig(node.shadowRoot)
        }
      }
    }
    /* Both trees. A group's members are slotted rather than rendered, so they are
       light-DOM children of the host and are not in its render root at all. */
    dig(host)
    dig((host as unknown as { renderRoot: ParentNode }).renderRoot)
    /* Not an empty list: a family listed here that stops rendering one should
       say so rather than pass by having nothing to leak. */
    expect(inners.length).toBeGreaterThan(0)

    /* A control the consumer slotted in speaks under its own name, which is
       its own: Chat's composer is a field of its own, and its `input` bubbles
       as a native field's does, so a listener on the transcript hears the
       composer as the target. A native control is never one of these. */
    const placed = (from: Element): boolean =>
      from.parentElement === host && from.localName.includes('-')
    const escaped: string[] = []
    host.addEventListener('input', (event) => {
      const from = event.composedPath()[0] as Element
      if (from !== host && !placed(from)) {
        escaped.push(`${from.localName}[${(from as HTMLInputElement).type}]`)
      }
    })
    for (const inner of inners) {
      inner.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    }
    await settle(host)

    expect(escaped).toEqual([])
  })
})
