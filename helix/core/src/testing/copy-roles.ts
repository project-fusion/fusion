/**
 * Copies each element's role and states into attributes, for a test tool that
 * reads only attributes, such as Playwright's `getByRole`. For tests alone.
 * Call it in the page before Helix loads:
 *
 * ```ts
 * await page.addInitScript(copyRoles)
 * ```
 *
 * **Why Helix does not write them itself.** An attribute the server did not
 * send is a hydration mismatch in React, and nothing tells an element that
 * React is done: a Suspense boundary can hydrate long after the page loads. So
 * the elements keep their semantics on `ElementInternals`, which the browser's
 * accessibility tree reads and Playwright does not.
 *
 * **No names are copied**, since an element reads an `aria-label` on its own
 * tag as words its author wrote.
 *
 * **It uses nothing outside its own body**, because Playwright sends its
 * source to the page as text.
 */
export const copyRoles = (): void => {
  const attributes = {
    ariaChecked: 'aria-checked',
    ariaDisabled: 'aria-disabled',
    ariaExpanded: 'aria-expanded',
    ariaLevel: 'aria-level',
    ariaSelected: 'aria-selected',
    role: 'role',
  }
  const hosts = new WeakMap<ElementInternals, HTMLElement>()
  const { attachInternals } = HTMLElement.prototype
  HTMLElement.prototype.attachInternals = function (this: HTMLElement) {
    const internals = attachInternals.call(this)
    hosts.set(internals, this)
    return internals
  }

  /* A second after the page loads, once a framework has compared the page with
     the server's markup. */
  const settled = new Promise<void>((done) => {
    const later = (): void => {
      setTimeout(done, 1000)
    }
    if (document.readyState === 'complete') {
      later()
    } else {
      addEventListener('load', later, { once: true })
    }
  })

  for (const [property, attribute] of Object.entries(attributes)) {
    const native = Object.getOwnPropertyDescriptor(ElementInternals.prototype, property)
    if (!native?.get || !native.set) {
      continue
    }
    const { get, set } = native
    const copied = new WeakMap<HTMLElement, string | null>()
    Object.defineProperty(ElementInternals.prototype, property, {
      ...native,
      set(this: ElementInternals, value: string | null) {
        set.call(this, value)
        void settled.then(() => {
          const host = hosts.get(this)
          const written = host?.getAttribute(attribute) ?? null
          /* An attribute the page wrote itself stays. */
          if (!host || (written !== null && written !== copied.get(host))) {
            return
          }
          const now: string | null = get.call(this)
          copied.set(host, now)
          if (now === null) {
            host.removeAttribute(attribute)
          } else {
            host.setAttribute(attribute, now)
          }
        })
      },
    })
  }
}
