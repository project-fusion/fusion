import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** The scripts written right to left, whose letters decide a direction. */
const RTL =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u

/** The direction of the first letter in what a slot draws, as `dir="auto"` reads it. */
const directionOf = (slot: HTMLSlotElement): 'ltr' | 'rtl' => {
  for (const node of slot.assignedNodes({ flatten: true })) {
    /* Words with a direction of their own decide nothing around them. */
    if (node instanceof Element && (node.hasAttribute('dir') || node.localName === 'bdi')) {
      continue
    }
    const letter = node.textContent?.match(/\p{L}/u)?.[0]
    if (letter) {
      return RTL.test(letter) ? 'rtl' : 'ltr'
    }
  }
  return 'ltr'
}

/**
 * Writes the direction of a `<slot dir="auto">` itself while another slot is
 * passed into it, and leaves `auto` to the browser everywhere else.
 *
 * **Chrome 160 crashes the tab otherwise.** Removing an element from a shadow
 * tree ends the page, with no error, where the element's `<slot dir="auto">`
 * holds a slot with anything in it, words or an icon. That is any component
 * that passes its own slot to a button and then stops drawing the button, as
 * `Terminal` and `Map` do when `controls` changes. Found on December 23, 2026
 * in 160.0.8195.19; 159 is sound, and no Helix code is needed to cause it. A
 * written `ltr` or `rtl` does not crash.
 *
 * Words that change inside the passed slot without its nodes changing keep the
 * direction they had, which is the one thing `auto` does that this does not.
 *
 * Runs after an update, which a server never reaches, so a served tree and the
 * render that hydrates it both say `auto`.
 */
export class WordsDirectionController implements ReactiveController {
  private root: HTMLElement | DocumentFragment | undefined

  /** The slots this wrote a direction on, so `auto` is given back to no other. */
  private readonly written = new WeakSet<HTMLSlotElement>()

  constructor(
    private readonly host: ReactiveControllerHost & {
      readonly renderRoot: HTMLElement | DocumentFragment
    },
  ) {
    host.addController(this)
  }

  hostUpdated(): void {
    const { renderRoot } = this.host
    if (this.root !== renderRoot) {
      this.root = renderRoot
      /* A slot passed in from outside says so here as well: its event bubbles
         through the slot it is assigned to. */
      renderRoot.addEventListener('slotchange', this.write)
    }
    this.write()
  }

  private readonly write = (): void => {
    for (const slot of this.root?.querySelectorAll<HTMLSlotElement>('slot[dir]') ?? []) {
      const passed = slot.assignedNodes().some((node) => node instanceof HTMLSlotElement)
      if (passed && (slot.dir === 'auto' || this.written.has(slot))) {
        this.written.add(slot)
        slot.dir = directionOf(slot)
      } else if (!passed && this.written.delete(slot)) {
        slot.dir = 'auto'
      }
    }
  }
}
