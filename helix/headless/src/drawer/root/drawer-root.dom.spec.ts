import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../../switch/index.js')
  await import('../index.js')
  await import('../../button/index.js')
})

type Updatable = HTMLElement & {
  updateComplete: Promise<unknown>
  open: boolean
  requestOpen(next: boolean): void
}

const markup = `
  <helix-headless-drawer label="Examples">
    <helix-headless-button>Inside</helix-headless-button>
  </helix-headless-drawer>`

describe('drawer', () => {
  test('the panel is a real dialog, so the platform owns the modality', async () => {
    /* `showModal()` carries `role="dialog"`, `aria-modal`, `inert`, the scrim,
       the focus trap and Escape dismissal. Writing any of them by hand puts a
       second copy of the state beside the platform's, which can drift from what
       the element actually does. */
    const drawer = await mount(markup)
    const panel = part(drawer, 'panel') as HTMLElement
    expect(panel.tagName).toBe('DIALOG')
    expect(panel.getAttribute('aria-label')).toBe('Examples')
    expect(panel.hasAttribute('role')).toBe(false)
    expect(panel.hasAttribute('aria-modal')).toBe(false)
    expect(part(drawer, 'scrim')).toBeNull()
  })

  test('content stays mounted while closed, and the dialog is what hides it', async () => {
    // Mounted so it is in the served markup and can animate. A shut `<dialog>`
    // is already out of the tab order and the accessibility tree, so no `inert`
    // is needed beside it.
    const drawer = await mount(markup)
    expect((part(drawer, 'panel') as HTMLDialogElement).open).toBe(false)
    expect(drawer.textContent).toContain('Inside')
  })

  test('opening puts it in the top layer', async () => {
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete

    expect(drawer.open).toBe(true)
    const panel = part(drawer, 'panel') as HTMLDialogElement
    expect(panel.open).toBe(true)
    if (hasLayout()) {
      // The reason for all of this: a modal that is merely visible is still
      // clipped by the first ancestor with `overflow`.
      expect(panel.matches(':modal')).toBe(true)
    }
  })

  test('modal off still reaches the top layer, without the backdrop', async () => {
    /* One decision, not two: `showModal` brings a backdrop, a focus trap and
       `inert` behind it, and `show` brings none of them. Both raise the panel,
       which is what a drawer needs either way. */
    const drawer = (await mount(markup)) as Updatable & { modal: boolean }
    drawer.modal = false
    drawer.requestOpen(true)
    await drawer.updateComplete

    const panel = part(drawer, 'panel') as HTMLDialogElement
    expect(panel.open).toBe(true)
    if (hasLayout()) {
      expect(panel.matches(':modal')).toBe(false)
    }
  })

  test('announces its own open changes, like every other open component', async () => {
    const drawer = (await mount(markup)) as Updatable
    let seen: boolean | null = null
    drawer.addEventListener('helix-before-open', (event) => {
      seen = (event as CustomEvent<{ open: boolean }>).detail.open
    })
    drawer.requestOpen(true)
    expect<boolean | null>(seen).toBe(true)
  })

  test('opening moves focus into the panel', async () => {
    /* Browser-only: `showModal()` is what moves focus, and happy-dom implements
       the method as a no-op, so the only place this can be observed is a
       browser that actually has a top layer. */
    if (!hasLayout()) {
      return
    }
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete
    await new Promise((resolve) => requestAnimationFrame(resolve))

    const inside = drawer.querySelector('helix-headless-button')
    expect(drawer.contains(document.activeElement) || document.activeElement === inside).toBe(true)
  })

  test('Escape closes it, and comes back through the request', async () => {
    /* `cancel` rather than a keydown on the document: Escape belongs to the
       platform, and a native dialog fires `cancel` for it. Intercepted rather
       than left alone, because a dialog left to close itself shuts while the
       consumer's state still says open, which is the bug that makes a modal
       impossible to reopen. */
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete

    const panel = part(drawer, 'panel') as HTMLDialogElement
    panel.dispatchEvent(new Event('cancel', { cancelable: true }))
    await drawer.updateComplete
    expect(drawer.open).toBe(false)
  })

  test('a refused Escape leaves it open', async () => {
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete

    drawer.addEventListener('helix-before-close', (event) => event.preventDefault())
    ;(part(drawer, 'panel') as HTMLDialogElement).dispatchEvent(
      new Event('cancel', { cancelable: true }),
    )
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
  })
})

describe('a press on the drawer', () => {
  /* The panel is the `<dialog>`, so a press in its own padding has the dialog
     as its target, the same as a press on the backdrop. Only the point says
     which of the two it was. */
  const press = (panel: HTMLElement, x: number, y: number): void => {
    panel.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
  }

  test('inside the panel’s own box leaves it open', async () => {
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete
    const panel = part(drawer, 'panel') as HTMLElement
    const box = panel.getBoundingClientRect()
    /* A made `MouseEvent` holds its point in whole pixels in Chromium, so a
       corner at 603.66 would be pressed at 603, outside the box. The press is
       on the first whole pixel inside it. */
    press(panel, Math.ceil(box.left), Math.floor(box.bottom))
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
  })

  test('and on the backdrop beside it closes it', async () => {
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete
    const panel = part(drawer, 'panel') as HTMLElement
    const box = panel.getBoundingClientRect()
    press(panel, box.left - 10, box.top)
    await drawer.updateComplete
    expect(drawer.open).toBe(false)
  })

  test('that began in the panel, as a text selection does, and ended beside it leaves it open', async () => {
    const drawer = (await mount(markup)) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete
    const panel = part(drawer, 'panel') as HTMLElement
    const box = panel.getBoundingClientRect()
    part(drawer, 'content')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    press(panel, box.left - 10, box.top)
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
  })
})

describe('a drawer that is not modal', () => {
  /* `show()` gives a `<dialog>` no close watcher of its own, so Escape did
     nothing. `closerequest` asks for one, and its `cancel` comes back through
     the request as the modal drawer's does. */
  test('asks the platform for Escape', async () => {
    const drawer = await mount(
      '<helix-headless-drawer label="Side" modal="false">Body</helix-headless-drawer>',
    )
    expect((part(drawer, 'panel') as HTMLElement).getAttribute('closedby')).toBe('closerequest')
  })

  test('unless `closedby` says otherwise, and a modal one leaves it to the platform', async () => {
    const chosen = await mount(
      '<helix-headless-drawer label="Side" modal="false" closedby="any">Body</helix-headless-drawer>',
    )
    const modal = await mount(markup)
    expect([
      (part(chosen, 'panel') as HTMLElement).getAttribute('closedby'),
      (part(modal, 'panel') as HTMLElement).hasAttribute('closedby'),
    ]).toEqual(['any', false])
  })

  test('leaves the page scrolling, where a modal one holds it still', async () => {
    const root = document.documentElement
    const side = (await mount(
      '<helix-headless-drawer label="Side" modal="false">Body</helix-headless-drawer>',
    )) as Updatable
    side.requestOpen(true)
    await side.updateComplete
    const free = root.style.overflow
    side.requestOpen(false)
    await side.updateComplete
    const modal = (await mount(markup)) as Updatable
    modal.requestOpen(true)
    await modal.updateComplete
    const held = root.style.overflow
    modal.requestOpen(false)
    await modal.updateComplete
    expect([free, held, root.style.overflow]).toEqual(['', 'hidden', ''])
  })
})

describe('the drawer’s name', () => {
  test('is the heading in the header when no label is given', async () => {
    const drawer = (await mount(
      `<helix-headless-drawer>
        <div slot="header"><h2>Cart</h2><button>Close</button></div>
      </helix-headless-drawer>`,
    )) as Updatable & { requestUpdate(): void }
    /* happy-dom has no ARIA element reflection, so the accessor is stood in. */
    const panel = part(drawer, 'panel') as HTMLElement & Record<string, unknown>
    if (!('ariaLabelledByElements' in panel)) {
      Object.defineProperty(panel, 'ariaLabelledByElements', { value: null, writable: true })
    }
    drawer.requestUpdate()
    await drawer.updateComplete
    const named = (panel.ariaLabelledByElements as Element[] | null) ?? []
    expect(named.map((one) => one.textContent)).toEqual(['Cart'])
  })
})

type Drawer = Updatable & {
  close(value?: string): void
  returnValue: string
  show(): void
}

describe('the footer', () => {
  test('is a region of its own below the scrolling content, and holds the footer slot', async () => {
    const drawer = await mount(markup)
    const footer = part(drawer, 'footer') as HTMLElement
    expect(footer.querySelector('slot')?.getAttribute('name')).toBe('footer')
    expect(part(drawer, 'content')?.nextElementSibling).toBe(footer)
  })
})

describe('show() and close()', () => {
  test('open and close it through the request, and close() keeps what it closed with', async () => {
    const drawer = (await mount(markup)) as Drawer
    drawer.show()
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
    /* Read while the close is still a request: happy-dom's `close()` resets
       `returnValue`, where a browser's keeps it. */
    let returned = ''
    drawer.addEventListener('helix-before-close', () => {
      returned = drawer.returnValue
    })
    drawer.close('saved')
    await drawer.updateComplete
    expect(drawer.open).toBe(false)
    expect(returned).toBe('saved')
  })

  test('a refused close keeps the drawer open and the value it had', async () => {
    const drawer = (await mount(markup)) as Drawer
    drawer.show()
    await drawer.updateComplete
    drawer.addEventListener('helix-before-close', (event) => event.preventDefault())
    drawer.close('saved')
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
    expect(drawer.returnValue).toBe('')
  })
})

describe('a --close button', () => {
  /* A drawer's Apply and Discard both close it with `--close`, and the value
     of the one pressed never reached `returnValue`. */
  test('closes it with its value', async () => {
    const trigger = (await mount(
      `<helix-headless-button command="--close" commandfor="filters" value="apply">Apply</helix-headless-button>
       <helix-headless-drawer id="filters" label="Filters">Body</helix-headless-drawer>`,
    )) as HTMLElement & { updateComplete: Promise<unknown> }
    const drawer = trigger.nextElementSibling as Drawer
    await trigger.updateComplete
    drawer.show()
    await drawer.updateComplete
    let returned = ''
    drawer.addEventListener('helix-before-close', () => {
      returned = drawer.returnValue
    })
    trigger.shadowRoot?.querySelector('button')?.click()
    await drawer.updateComplete
    expect([drawer.open, returned]).toEqual([false, 'apply'])
  })
})

describe('a form in the drawer', () => {
  /* The platform closes the nearest `<dialog>` ancestor of a `method="dialog"`
     form, and a slotted form's ancestors are the light DOM, where there is
     none. So the drawer stayed open where `Dialog` closed for the same markup. */
  test('closes it with `method="dialog"` from the footer, and the button’s value is the return value', async () => {
    const drawer = (await mount(
      `<helix-headless-drawer label="Filters">
        <form method="dialog" slot="footer"><button value="apply">Apply</button></form>
      </helix-headless-drawer>`,
    )) as Drawer
    drawer.show()
    await drawer.updateComplete
    const form = drawer.querySelector('form') as HTMLFormElement
    const submit = new SubmitEvent('submit', {
      bubbles: true,
      cancelable: true,
      submitter: form.querySelector('button'),
    })
    let returned = ''
    drawer.addEventListener('helix-before-close', () => {
      returned = drawer.returnValue
    })
    form.dispatchEvent(submit)
    await drawer.updateComplete
    expect([drawer.open, returned, submit.defaultPrevented]).toEqual([false, 'apply', true])
  })

  test('and leaves any other form alone', async () => {
    const drawer = (await mount(
      `<helix-headless-drawer label="Search">
        <form><button>Go</button></form>
      </helix-headless-drawer>`,
    )) as Drawer
    drawer.show()
    await drawer.updateComplete
    const form = drawer.querySelector('form') as HTMLFormElement
    form.addEventListener('submit', (event) => event.preventDefault())
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
  })
})

describe('Escape on a drawer that is not modal', () => {
  const browserKnows = 'closedBy' in HTMLDialogElement.prototype

  test('closes it where the browser has no `closedby` to ask', async () => {
    const drawer = (await mount(
      markup.replace('<helix-headless-drawer', '<helix-headless-drawer modal="false"'),
    )) as Drawer
    drawer.show()
    await drawer.updateComplete
    const key = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' })
    ;(part(drawer, 'panel') as HTMLElement).dispatchEvent(key)
    await drawer.updateComplete
    expect(drawer.open).toBe(browserKnows)
    expect(key.defaultPrevented).toBe(!browserKnows)
  })

  test('and leaves a modal one to the platform', async () => {
    const drawer = (await mount(markup)) as Drawer
    drawer.show()
    await drawer.updateComplete
    const key = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' })
    ;(part(drawer, 'panel') as HTMLElement).dispatchEvent(key)
    expect(key.defaultPrevented).toBe(false)
  })
})

describe('dragging it closed', () => {
  /* happy-dom has no layout, so the panel is given a size, and the pointer is
     a touch, which is what drags. Each step is a second after the last, so a
     drag is slow unless a test says otherwise, and the release lands at once:
     the headless tier sets no release timing. */
  const swipe = async (
    drawer: Drawer,
    to: number,
    {
      pointerType = 'touch',
      steps = [to],
      every = 1000,
    }: { every?: number; pointerType?: string; steps?: number[] } = {},
  ): Promise<HTMLElement> => {
    const panel = part(drawer, 'panel') as HTMLElement
    panel.getBoundingClientRect = () => ({ height: 600, width: 320 }) as DOMRect
    const at = (type: string, x: number, time: number, target: EventTarget = window): void => {
      const event = new PointerEvent(type, {
        bubbles: true,
        button: 0,
        clientX: x,
        clientY: 100,
        composed: true,
        pointerId: 7,
        pointerType,
      })
      Object.defineProperty(event, 'timeStamp', { value: time })
      target.dispatchEvent(event)
    }
    at('pointerdown', 0, 0, panel)
    for (const [index, x] of steps.entries()) {
      at('pointermove', x, (index + 1) * every)
    }
    return panel
  }
  const release = (x: number, time: number): void => {
    const event = new PointerEvent('pointerup', {
      bubbles: true,
      button: 0,
      clientX: x,
      clientY: 100,
      pointerId: 7,
    })
    Object.defineProperty(event, 'timeStamp', { value: time })
    window.dispatchEvent(event)
  }
  const open = async (attributes = ''): Promise<Drawer> => {
    const drawer = (await mount(
      markup.replace('<helix-headless-drawer', `<helix-headless-drawer ${attributes}`),
    )) as Drawer
    drawer.show()
    await drawer.updateComplete
    return drawer
  }

  test('follows the finger toward the edge it came from, and says it is dragging', async () => {
    const drawer = await open()
    const panel = await swipe(drawer, 60)
    expect(panel.style.translate).toMatch(/^60px( 0px)?$/)
    expect(hasState(drawer, 'dragging')).toBe(true)
    expect(panel.style.getPropertyValue('--drawer-drag-progress')).toBe('0.188')
    release(60, 3000)
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
    expect(panel.style.translate).toBe('')
    expect(panel.style.getPropertyValue('--drawer-drag-progress')).toBe('')
    expect(hasState(drawer, 'dragging')).toBe(false)
  })

  test('marks the panel with the axis it drags along, while it is open', async () => {
    const drawer = (await mount(markup)) as Drawer
    const panel = part(drawer, 'panel') as HTMLElement
    expect(panel.hasAttribute('data-drags')).toBe(false)
    drawer.show()
    await drawer.updateComplete
    expect(panel.getAttribute('data-drags')).toBe('x')
    const sheet = await open('placement="bottom"')
    expect((part(sheet, 'panel') as HTMLElement).getAttribute('data-drags')).toBe('y')
  })

  test('marks the content for the drag while it does not scroll along it', async () => {
    const sheet = (await open('placement="bottom"')) as Drawer & { placement: string }
    const content = part(sheet, 'content') as HTMLElement
    expect(content.getAttribute('data-drags')).toBe('y')
    Object.defineProperty(content, 'scrollHeight', { value: 900 })
    Object.defineProperty(content, 'clientHeight', { value: 300 })
    sheet.placement = 'top'
    await sheet.updateComplete
    expect(content.hasAttribute('data-drags')).toBe(false)
  })

  test('closes it past halfway, through the request', async () => {
    const drawer = await open()
    const heard: string[] = []
    drawer.addEventListener('helix-before-close', () => heard.push('helix-before-close'))
    drawer.addEventListener('toggle', () => heard.push('toggle'))
    const panel = await swipe(drawer, 200)
    release(200, 3000)
    await drawer.updateComplete
    expect(heard).toEqual(['helix-before-close', 'toggle'])
    expect(drawer.open).toBe(false)
    expect((panel as HTMLDialogElement).open).toBe(false)
  })

  test('a quick flick closes it from a short distance', async () => {
    const drawer = await open()
    await swipe(drawer, 50, { every: 10, steps: [15, 30, 50] })
    release(50, 30)
    await drawer.updateComplete
    expect(drawer.open).toBe(false)
  })

  test('a refused close springs back', async () => {
    const drawer = await open()
    drawer.addEventListener('helix-before-close', (event) => event.preventDefault())
    const panel = await swipe(drawer, 200)
    release(200, 3000)
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
    expect(panel.style.translate).toBe('')
  })

  test('toward the left on a right-to-left page, where its end is', async () => {
    document.documentElement.dir = 'rtl'
    try {
      const drawer = await open()
      const panel = await swipe(drawer, -200)
      expect(panel.style.translate).toMatch(/^-200px( 0px)?$/)
      release(-200, 3000)
      await drawer.updateComplete
      expect(drawer.open).toBe(false)
    } finally {
      document.documentElement.removeAttribute('dir')
    }
  })

  test('a persistent drawer gives, and stays', async () => {
    const drawer = await open('persistent')
    const panel = await swipe(drawer, 200)
    const moved = Number.parseFloat(panel.style.translate)
    expect(moved).toBeGreaterThan(0)
    expect(moved).toBeLessThan(200)
    release(200, 3000)
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
  })

  test('comes to rest at a snap point', async () => {
    const drawer = await open('snap-points="0.5 1"')
    const panel = await swipe(drawer, 150)
    release(150, 3000)
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
    expect(panel.style.getPropertyValue('--drawer-swipe-x')).toBe('160px')
    expect(panel.style.translate).toBe('')
  })

  test('a mouse drags nothing, and swipe="false" turns it off', async () => {
    const drawer = await open()
    const panel = await swipe(drawer, 200, { pointerType: 'mouse' })
    expect(panel.style.translate).toBe('')
    release(200, 3000)
    const off = await open('swipe="false"')
    const still = await swipe(off, 200)
    expect(still.style.translate).toBe('')
    expect(still.hasAttribute('data-drags')).toBe(false)
    release(200, 3000)
  })
})

describe('the close control', () => {
  test('is drawn only on a dismissible drawer', async () => {
    const drawer = await mount(markup)
    expect(part(drawer, 'dismiss')).toBeNull()
  })

  test('is a button named by `dismiss-label`, last in the panel, holding the dismiss-icon slot', async () => {
    const drawer = await mount(
      markup.replace(
        '<helix-headless-drawer',
        '<helix-headless-drawer dismissible dismiss-label="Schließen"',
      ),
    )
    const dismiss = part(drawer, 'dismiss') as HTMLButtonElement
    expect(dismiss.localName).toBe('button')
    expect(dismiss.getAttribute('aria-label')).toBe('Schließen')
    expect(part(drawer, 'panel')?.lastElementChild).toBe(dismiss)
    expect(dismiss.querySelector('slot')?.getAttribute('name')).toBe('dismiss-icon')
    expect(part(drawer, 'dismiss-mark')).not.toBeNull()
  })

  test('closes the drawer through the request, which a listener can refuse', async () => {
    const drawer = (await mount(
      markup.replace('<helix-headless-drawer', '<helix-headless-drawer dismissible'),
    )) as Drawer
    drawer.show()
    await drawer.updateComplete
    const refuse = (event: Event): void => event.preventDefault()
    drawer.addEventListener('helix-before-close', refuse)
    ;(part(drawer, 'dismiss') as HTMLButtonElement).click()
    await drawer.updateComplete
    expect(drawer.open).toBe(true)
    drawer.removeEventListener('helix-before-close', refuse)
    ;(part(drawer, 'dismiss') as HTMLButtonElement).click()
    await drawer.updateComplete
    expect(drawer.open).toBe(false)
  })
})

describe('the snap point it rests at', () => {
  type Snapping = Drawer & { snap: number; snapTo(point: number): void }
  const sheet = async (): Promise<Snapping> => {
    const drawer = (await mount(
      `<helix-headless-drawer label="Sheet" placement="bottom" snap-points="0.5 1">
        <button id="top">Top</button>
        <button id="low">Low</button>
      </helix-headless-drawer>`,
    )) as Snapping
    drawer.show()
    await drawer.updateComplete
    return drawer
  }

  test('is `snap`, and the host says when it is short of the whole panel', async () => {
    const drawer = await sheet()
    expect(drawer.snap).toBe(0.5)
    expect(hasState(drawer, 'snapped')).toBe(true)
    drawer.snapTo(0.9)
    expect(drawer.snap).toBe(1)
    expect(hasState(drawer, 'snapped')).toBe(false)
    drawer.snapTo(0.4)
    drawer.close()
    await drawer.updateComplete
    expect([drawer.snap, hasState(drawer, 'snapped')]).toEqual([1, false])
  })

  test('is the whole panel on a drawer without snap points', async () => {
    const drawer = (await mount(markup)) as Drawer & { snap: number }
    drawer.show()
    await drawer.updateComplete
    expect(drawer.snap).toBe(1)
    expect(hasState(drawer, 'snapped')).toBe(false)
  })

  test('opens to the largest when focus moves to a control past the window’s edge', async () => {
    const drawer = await sheet()
    const low = drawer.querySelector('#low') as HTMLElement
    low.getBoundingClientRect = () =>
      ({
        bottom: window.innerHeight + 40,
        left: 0,
        right: 80,
        top: window.innerHeight + 8,
      }) as DOMRect
    ;(drawer.querySelector('#top') as HTMLElement).focus()
    expect(hasState(drawer, 'snapped')).toBe(true)
    low.focus()
    expect(hasState(drawer, 'snapped')).toBe(false)
    expect(drawer.snap).toBe(1)
  })

  test('stays where it rests when focus lands on the panel itself', async () => {
    const drawer = await sheet()
    const panel = drawer.shadowRoot?.querySelector('[part~="panel"]') as HTMLElement
    panel.getBoundingClientRect = () =>
      ({
        bottom: window.innerHeight * 1.5,
        left: 0,
        right: 80,
        top: window.innerHeight / 2,
      }) as DOMRect
    panel.tabIndex = -1
    panel.focus()
    expect(drawer.snap).toBe(0.5)
  })
})

describe('Tab at either end of a modal drawer', () => {
  type Opening = HTMLElement & { modal: boolean; show(): void; updateComplete: Promise<unknown> }
  const press = (from: Element, shiftKey = false): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      composed: true,
      key: 'Tab',
      shiftKey,
    })
    from.dispatchEvent(event)
    return event
  }
  const opened = async (extra = ''): Promise<Opening> => {
    const host = (await mount(
      `<helix-headless-drawer label="Filters" dismissible ${extra}>
        <input id="query" aria-label="Query">
        <button id="apply" slot="footer">Apply</button>
      </helix-headless-drawer>`,
    )) as Opening
    host.show()
    await host.updateComplete
    return host
  }

  test('wraps to the other end, the close control included, rather than leaving the page', async () => {
    const host = await opened()
    const dismiss = part(host, 'dismiss') as HTMLElement
    dismiss.focus()
    expect(press(dismiss).defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('query')
    const query = host.querySelector('#query') as HTMLElement
    expect(press(query, true).defaultPrevented).toBe(true)
    expect(host.shadowRoot?.activeElement).toBe(dismiss)
    query.focus()
    /* Safari may pass over the buttons, so there the drawer moves focus to the next. */
    const { onWebKit } = await import('@fusion.dev/helix-core')
    expect(press(query).defaultPrevented).toBe(onWebKit())
    expect(document.activeElement?.id).toBe(onWebKit() ? 'apply' : 'query')
  })

  test('lets Tab go on where the drawer is not modal', async () => {
    const host = await opened('modal="false"')
    const dismiss = part(host, 'dismiss') as HTMLElement
    dismiss.focus()
    expect(press(dismiss).defaultPrevented).toBe(false)
  })
})

describe('a drawer that refuses dismissal', () => {
  const opened = async (extra: string): Promise<Updatable> => {
    const drawer = (await mount(
      markup.replace('<helix-headless-drawer', `<helix-headless-drawer ${extra}`),
    )) as Updatable
    drawer.requestOpen(true)
    await drawer.updateComplete
    return drawer
  }
  const pressOutside = async (drawer: Updatable): Promise<void> => {
    const panel = part(drawer, 'panel') as HTMLElement
    const box = panel.getBoundingClientRect()
    panel.dispatchEvent(
      new MouseEvent('click', { bubbles: true, clientX: box.left - 10, clientY: box.top }),
    )
    await drawer.updateComplete
  }
  const pressEscape = async (drawer: Updatable): Promise<void> => {
    ;(part(drawer, 'panel') as HTMLDialogElement).dispatchEvent(
      new Event('cancel', { cancelable: true }),
    )
    await drawer.updateComplete
  }

  for (const extra of ['persistent', 'closedby="none"']) {
    test(`stays open on Escape and on a press outside with ${extra}`, async () => {
      const drawer = await opened(extra)
      await pressEscape(drawer)
      await pressOutside(drawer)
      expect(drawer.open).toBe(true)
    })
  }

  test('stays open on a press outside with closedby="closerequest", and closes on Escape', async () => {
    const drawer = await opened('closedby="closerequest"')
    await pressOutside(drawer)
    expect(drawer.open).toBe(true)
    await pressEscape(drawer)
    expect(drawer.open).toBe(false)
  })

  test('still closes through its close control', async () => {
    const drawer = await opened('persistent dismissible')
    ;(part(drawer, 'dismiss') as HTMLElement).click()
    await drawer.updateComplete
    expect(drawer.open).toBe(false)
  })
})

describe('the drawer’s description', () => {
  test('is the words at the start of the body, and stops at the first control', async () => {
    const drawer = (await mount(
      `<helix-headless-drawer label="Filters">
        <p>Narrow the list of orders.</p>
        <label>Status <input /></label>
      </helix-headless-drawer>`,
    )) as Updatable & { requestUpdate(): void }
    /* happy-dom has no ARIA element reflection, so the accessor is stood in. */
    const panel = part(drawer, 'panel') as HTMLElement & Record<string, unknown>
    if (!('ariaDescribedByElements' in panel)) {
      Object.defineProperty(panel, 'ariaDescribedByElements', { value: null, writable: true })
    }
    drawer.requestUpdate()
    await drawer.updateComplete
    const said = ((panel.ariaDescribedByElements as Element[] | null) ?? []).map((one) =>
      one.textContent?.trim(),
    )
    expect(said).toEqual(['Narrow the list of orders.'])
  })
})

describe('a drawer with no name', () => {
  /* The missing-name warning is in development builds only, which the
     package's `test:dom` script asks for with `--conditions helix-development`. */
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

  test('is reported once it opens, by its tag', async () => {
    const warnings = await warnedOn(
      '<helix-headless-drawer default-open>Body</helix-headless-drawer>',
    )
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('<helix-headless-drawer> has no accessible name')
  })

  test('and a drawer named by its label or a header heading, or not yet open, is not', async () => {
    for (const named of [
      '<helix-headless-drawer default-open label="Filters">Body</helix-headless-drawer>',
      '<helix-headless-drawer default-open><h2 slot="header">Filters</h2>Body</helix-headless-drawer>',
      '<helix-headless-drawer>Body</helix-headless-drawer>',
    ]) {
      expect([named, ...(await warnedOn(named))]).toEqual([named])
    }
  })
})

describe('the on-screen keyboard', () => {
  /** A visual viewport as a phone gives it: `covered` pixels less than the window. */
  const phone = (): { cover: (covered: number) => void; restore: () => void } => {
    const view = Object.assign(new EventTarget(), {
      height: window.innerHeight,
      offsetTop: 0,
      pageTop: 0,
      scale: 1,
    })
    const was = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: view })
    return {
      cover: (covered) => {
        view.height = window.innerHeight - covered
        view.dispatchEvent(new Event('resize'))
      },
      restore: () => {
        if (was) {
          Object.defineProperty(window, 'visualViewport', was)
        } else {
          delete (window as { visualViewport?: unknown }).visualViewport
        }
      },
    }
  }

  const opened = async (attributes: string): Promise<{ drawer: Drawer; inset: () => string }> => {
    const drawer = (await mount(
      `<helix-headless-drawer label="Filters" ${attributes}><input></helix-headless-drawer>`,
    )) as Drawer
    drawer.show()
    await drawer.updateComplete
    const panel = part(drawer, 'panel') as HTMLElement
    return { drawer, inset: () => panel.style.getPropertyValue('--sheet-keyboard-inset') }
  }

  test('lifts a bottom drawer, and no other placement', async () => {
    const { cover, restore } = phone()
    try {
      for (const [attributes, lifted] of [
        ['placement="bottom"', '300px'],
        ['placement="top"', ''],
        ['', ''],
      ] as const) {
        cover(0)
        const { inset } = await opened(attributes)
        cover(300)
        expect([attributes, inset()]).toEqual([attributes, lifted])
      }
    } finally {
      restore()
    }
  })

  test('leaves a drawer that is not modal, whose page may own the keyboard', async () => {
    const { cover, restore } = phone()
    try {
      const { drawer, inset } = await opened('placement="bottom"')
      expect((drawer as unknown as { modal: boolean }).modal).toBe(true)
      ;(drawer as unknown as { modal: boolean }).modal = false
      drawer.close()
      await drawer.updateComplete
      drawer.show()
      await drawer.updateComplete
      cover(300)
      expect(inset()).toBe('')
    } finally {
      restore()
    }
  })

  test('opens one resting short of the whole to its largest snap point', async () => {
    const { cover, restore } = phone()
    try {
      const { drawer } = await opened('placement="bottom" snap-points="0.5 1"')
      const snap = (): number => (drawer as unknown as { snap: number }).snap
      expect(snap()).toBe(0.5)
      cover(300)
      expect(snap()).toBe(1)
    } finally {
      restore()
    }
  })
})

describe('where focus starts', () => {
  test('is a switch before the first button, whatever the browser chose', async () => {
    const host = (await mount(`<helix-headless-drawer label="Schedule">
      <helix-headless-switch id="sw">On</helix-headless-switch><button id="save">Save</button>
    </helix-headless-drawer>`)) as HTMLElement & { open: boolean; updateComplete: Promise<unknown> }
    const native = host.shadowRoot?.querySelector('dialog') as HTMLDialogElement
    const show = native.showModal.bind(native)
    /* The browser's choice, as WebKit makes it: past what is in a component. */
    native.showModal = () => {
      show()
      host.querySelector<HTMLElement>('#save')?.focus()
    }
    host.open = true
    await host.updateComplete
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(document.activeElement?.id).toBe('sw')
    host.open = false
    await host.updateComplete
  })
})
