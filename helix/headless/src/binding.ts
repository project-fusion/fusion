/**
 * How a part that names another element by `for` finds it and hears it change.
 */

import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** The host a binding serves: an element with a `for`. */
export type BoundHost = ReactiveControllerHost & HTMLElement & { for: string }

/**
 * Finds the element a part's `for` names, in the part's own tree, and asks the
 * part to draw again whenever that element does: a tool its Data Table, a
 * Graph's notes their Graph, a Canvas's minimap its Canvas.
 *
 * **By shape, and this module registers nothing.** A subclass says what it
 * accepts, so a page that writes a part and its element imports both, and a
 * part's entry does not carry the element's code.
 *
 * **Looked up on every read**, so an element defined after the part, or one
 * that replaces another under the same id, is found the next time the part
 * draws. **And watched for until it is there.** A tool parsed before its
 * table, on a page whose elements are defined before the parser reaches the
 * table, found nothing when it connected and had no reason to draw again:
 * November 17, 2026, a Table Export written above its table read "Export 0
 * rows" for good. So while the id names nothing, the binding watches the
 * part's tree for it, and stops once it appears.
 *
 * **A controller on the element, and no events.** A page that sets a table's
 * `view` fires nothing, and a table that leaves a column out at a narrow width
 * fires nothing either, and each is something a tool shows. So the binding
 * adds a controller to the element, whose `hostUpdated` runs after every
 * update it makes, as Checkbox Group hears its boxes.
 */
export abstract class ForBinding<T extends HTMLElement & ReactiveControllerHost>
  implements ReactiveController
{
  private heard: T | null = null

  /** Whether the part has drawn once, after which it looks for the element. */
  private drawn = false

  /** Watches the part's tree while its `for` names nothing in it. */
  private watching: MutationObserver | undefined

  /** The tag the binding is waiting to see defined, so it asks once. */
  private defining = ''

  /** What the binding adds to the element it follows. */
  private readonly watcher: ReactiveController = {
    hostUpdated: () => this.changed(),
  }

  constructor(protected readonly host: BoundHost) {
    host.addController(this)
  }

  /** Whether `for` found the kind of element the part reads. */
  protected abstract accepts(element: Element | null): element is T

  /** The element a part with no `for` takes. None, where a family does not say. */
  protected implied(): T | null {
    return null
  }

  /** The element has updated. The part draws again, unless a family draws it another way. */
  protected changed(): void {
    this.host.requestUpdate()
  }

  /** Told as the binding takes an element, and with nothing as it lets one go. */
  protected followed(_next: T | null, _before: T | null): void {}

  /** The element, once it is in the tree and defined, or nothing. */
  get target(): T | null {
    /* None on the first render, which hydrates what a server sent and has to
       be the server's, and the server drew no element. The render after finds
       it, since the binding asks for one once the first is done. */
    if (typeof document === 'undefined' || !this.drawn) {
      return null
    }
    if (this.host.for === '') {
      return this.implied()
    }
    const scope = this.host.getRootNode() as Document | ShadowRoot
    const found = scope.getElementById?.(this.host.for) ?? null
    return this.accepts(found) ? found : null
  }

  hostConnected(): void {
    this.listen()
    this.await()
  }

  hostDisconnected(): void {
    this.stopWatching()
    this.follow(null)
  }

  hostUpdated(): void {
    this.drawn = true
    this.listen()
    if (!this.heard) {
      this.await()
    }
  }

  /**
   * Asks the part to draw again once the element it names is there and defined:
   * when the id appears in its tree, and when its tag is defined. An
   * element defined after the part upgrades with no event the part can hear.
   */
  private await(): void {
    if (
      this.host.for === '' ||
      typeof customElements === 'undefined' ||
      typeof MutationObserver === 'undefined'
    ) {
      return
    }
    const scope = this.host.getRootNode() as Document | ShadowRoot
    const target = scope.getElementById?.(this.host.for)
    /* There already: the draw under way reads it, or its tag's definition is
       awaited. Drawing again here, on every update, would never stop where
       the id names something the part does not read. */
    if (target) {
      this.stopWatching()
      this.awaitDefined(target, false)
      return
    }
    if (this.watching) {
      return
    }
    this.watching = new MutationObserver(() => {
      const found = scope.getElementById?.(this.host.for)
      if (found) {
        this.stopWatching()
        this.awaitDefined(found, true)
      }
    })
    this.watching.observe(scope, { childList: true, subtree: true })
  }

  /**
   * Draws the part again once the element's tag is defined, or now where it
   * just appeared already defined.
   */
  private awaitDefined(target: Element, appeared: boolean): void {
    const tag = target.localName
    if (!tag.includes('-') || customElements.get(tag)) {
      if (appeared) {
        this.host.requestUpdate()
      }
      return
    }
    if (this.defining === tag) {
      return
    }
    this.defining = tag
    void customElements.whenDefined(tag).then(() => {
      this.defining = ''
      this.host.requestUpdate()
    })
  }

  private stopWatching(): void {
    this.watching?.disconnect()
    this.watching = undefined
  }

  private listen(): void {
    this.follow(this.target)
  }

  private follow(next: T | null): void {
    if (next === this.heard) {
      return
    }
    this.heard?.removeController(this.watcher)
    next?.addController(this.watcher)
    const before = this.heard
    this.heard = next
    this.followed(next, before)
    if (next) {
      this.host.requestUpdate()
    }
  }
}
