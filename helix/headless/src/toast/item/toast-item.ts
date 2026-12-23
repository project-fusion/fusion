import {
  animationsSettled,
  CountdownController,
  customElement,
  DRAGS_RULE,
  DragDismissController,
  drawDismiss,
  drawDismissGlyph,
  HelixElement,
  hostAria,
  internalsOf,
  isRtl,
  MixinDismissible,
  requestChange,
  swipeEdge,
  type ToneMark,
  timeConverter,
  toneMark,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { keyed } from 'lit/directives/keyed.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'

/**
 * @summary One message in the toast region.
 *
 * @description
 * Each message is an element because it has a timeout, a tone, a dismiss
 * control, and a lifetime that pauses.
 *
 * **Each item runs its own timer.** A timer held by the region would restart
 * with each new message, and the last of three messages would stay for nine
 * seconds. It pauses while the pointer or focus is on the message or anywhere
 * in the region's stack, and while the page is hidden, so a message is not
 * spent in a background tab.
 *
 * **Each message is an `alertdialog` named by its words**, which is how a reader
 * who moves into the stack hears which message they are on. Give it a
 * `heading` and a `description`, and the heading names it and the description
 * describes it, for a message with a title and a line of detail. The region
 * says each message once as it arrives, a `danger` one assertively, so a
 * message is never a live region of its own.
 *
 * **A touch or a pen swipes a message away**, toward the edge its stack sits
 * at, or toward the edge the region's `swipe-direction` names. The message
 * follows the finger, and past halfway, or at a quick flick from any
 * distance, it is dismissed through the same `helix-dismiss` as its control.
 * Let go, it carries on at the speed it was moving: off the window, or back to
 * its place along `--toast-release-easing` when it stays, as it does when a
 * listener refuses `helix-dismiss`. The `item` part takes an inline
 * `translate` only while a swipe and its release run, and the message has
 * `:state(dragging)` for that time. A mouse does not swipe, since a mouse drag
 * selects the message's text.
 *
 * **Escape dismisses the message holding focus**, through the same
 * `helix-dismiss`, and focus moves to the next message.
 *
 * **Messages are inverted by default.** The item flips `color-scheme`, so a new
 * message stands out from the page without using a color that carries meaning.
 *
 * @since 0.1.0
 * @status stable
 * @documentation https://fusion.dev/design/components/toast
 *
 * @slot - The message.
 * @slot actions - Actions for the message, usually a button or a link.
 * @slot description - A line of detail under the heading, which describes the message.
 * @slot dismiss-icon - Replaces the glyph inside the dismiss control.
 * @slot heading - The message's title, which names it.
 * @slot icon - Replaces the tone mark. The name matches `Callout`. The dismiss
 *   control's glyph uses `dismiss-icon`, because two slots cannot share a name:
 *   content goes to whichever slot comes first in the tree, and the tone mark is
 *   the one you are more likely to replace.
 *
 * @event {HelixDismissEvent} helix-dismiss - Fired when the message is dismissed, by the control or by its timer, and cancelable. Canceling it keeps the message.
 *
 * @csspart actions - The region that holds the actions.
 * @csspart content - The message.
 * @csspart description - The slot the description is in. It draws no box until you give it one.
 * @csspart dismiss - The control that dismisses the message.
 * @csspart dismiss-mark - The glyph on the dismiss control, where none is slotted.
 * @csspart heading - The slot the heading is in. It draws no box until you give it one.
 * @csspart icon - The tone mark, where the message has one.
 * @csspart icon-mark - The tone glyph, where none is slotted.
 * @csspart item - The message's own surface.
 * @csspart timer - The bar showing how long is left, where a duration was given.
 *
 * @cssproperty --toast-duration - How long this message stays, in milliseconds, for a progress hint.
 * @cssproperty --toast-release-duration - The longest a released message takes to go, or to go back to its place. Unset, it lands at once.
 * @cssproperty --toast-release-easing - The curve a released message goes back to its place along, with the speed it was let go carried in.
 *
 * @cssstate closed - The message has been dismissed and is hidden, or leaving.
 * @cssstate dragging - From the moment a finger starts swiping the message until its release has come to rest, on screen or off it.
 * @cssstate entering - While a message shown again by `open` runs its entrance.
 * @cssstate exiting - While a dismissed message runs its exit, before it has gone.
 * @cssstate paused - The dismiss timer is paused, while a pointer or focus is on the message or in the stack, or while the page is hidden.
 * @cssstate waiting - The region holds the message back, past its `max-visible`, until there is room for it.
 */
@customElement('helix-headless-toast-item')
export class HelixHeadlessToastItem extends MixinDismissible(HelixElement) {
  protected static override markRules = [DRAGS_RULE]

  /**
   * The key this part's words are registered under, its styled tag. The close
   * control's `dismiss-label` comes from a mixin other families share, and
   * registers as `{ 'helix-toast-item': { dismissLabel: 'Schließen' } }` once
   * that mixin declares it a word.
   */
  static words = 'helix-toast-item'

  /**
   * How long the message stays, in milliseconds. When it is not set, the
   * message stays until it is dismissed. The attribute also takes a CSS time,
   * such as `5s`.
   *
   * Read once when the item is first rendered. Changing it afterwards does not
   * restart a message the reader is already partway through. The region's
   * `add()` starts the time over where it updates a message already there.
   */
  @property({ converter: timeConverter('duration', undefined) })
  duration?: number

  /**
   * Whether the message is still showing.
   *
   * The item always applies: it goes when it is asked to, having announced
   * `helix-dismiss` first, and a consumer who owns the list refuses that event
   * to take the decision instead.
   *
   * **No `default-open`, unlike the four mixins.** A `default-` seed exists so
   * markup can choose a starting state without claiming ownership, and there is
   * only one starting state that makes sense: a message that has been rendered
   * is showing. An attribute whose only legal value is the default is an
   * attribute nobody can use.
   */
  @property({ type: Boolean })
  get open(): boolean {
    return this.openState ?? true
  }

  set open(next: boolean) {
    const previous = this.open
    this.openState = next
    this.requestUpdate('open', previous)
  }

  /**
   * @internal Set by the region: whether a pointer or focus in the stack holds
   * this message's timer.
   */
  @property({ attribute: false, type: Boolean })
  regionHeld = false

  /**
   * @internal Set by the region: the edge a swipe dismisses toward, from its
   * `swipe-direction`, or else the inline edge its `placement` sits at.
   */
  @property({ attribute: false })
  swipeToward: 'bottom' | 'end' | 'start' | 'top' = 'end'

  /** Whether the timer is held for `regionHeld`, so the hold is let go once. */
  private regionHolding = false

  /** Holds the timer while the region asks, and lets it go once. */
  private holdForRegion(): void {
    const want = this.regionHeld && this.isConnected
    if (want === this.regionHolding) {
      return
    }
    this.regionHolding = want
    if (want) {
      this.countdown.hold()
    } else {
      this.countdown.release()
    }
  }

  /** The physical edge a swipe dismisses toward. */
  private get swipeTo(): ReturnType<typeof swipeEdge> {
    return swipeEdge(this.swipeToward, isRtl(this))
  }

  /* Swiped toward an edge to dismiss, the one the region names. Touch and pen
     only: a mouse drags to select the message's text. */
  protected readonly drags = new DragDismissController(this, {
    dismiss: () => this.dismiss(),
    edge: () => (this.open ? this.swipeTo : undefined),
    mark: (on) => this.toggleState('dragging', on),
    start: (_target, event) => event.pointerType !== 'mouse',
    surface: () => this.partNamed('item'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--toast-release-duration'),
        easing: style.getPropertyValue('--toast-release-easing'),
      }
    },
  })

  /**
   * The dismiss timer, which pauses while a reader is on the message, and
   * while the page is hidden, and continues from what was left. A message that
   * arrives in a background tab waits for the reader to come back, as React
   * Aria's toast queue does.
   *
   * Paused is said on the host so the indicator can freeze with the clock. A
   * `data-` attribute rather than a property, because it is written after
   * upgrade from a pointer moving: nothing declares it and no server rendered
   * it, which is the same reason `Carousel` names its slides from here.
   */
  private readonly countdown = new CountdownController(this, {
    done: () => {
      this.dismiss()
    },
    holdWhileHidden: true,
    paused: (paused) => {
      this.toggleAttribute('data-paused', paused)
      this.toggleState('paused', paused)
    },
  })

  /**
   * The kind of message, which sets its mark and the mark's accessible name.
   *
   * A subset of the tone axis: a toast reports a status and never a brand role.
   */
  @property({ reflect: true })
  tone?: 'danger' | 'info' | 'success' | 'warning'

  /**
   * Whether the region holds the message back, because more messages are
   * showing than its `max-visible`. The region sets it. A waiting message is
   * hidden, and its timer waits with it: it starts, or carries on from what was
   * left, once the message shows.
   */
  @property({ attribute: false, type: Boolean })
  waiting = false

  /** Whether the dismiss timer has started, which it does once the message first shows. */
  private started = false

  /** Whether the timer is held for `waiting`, so the hold is let go once. */
  private holding = false

  /**
   * How much of `duration` was spent when the message last went behind. The
   * bar's animation starts over as the message shows again, so it starts this
   * far in, where the clock is.
   */
  private spent = 0

  /** Counts the times the message was started over, so its bar starts over too. */
  private round = 0

  /** Starts the timer when the message first shows, and holds it while it waits again. */
  private wait(waiting: boolean): void {
    if (waiting) {
      if (this.started && !this.holding) {
        this.holding = true
        this.countdown.hold()
        this.spent = Math.max((this.duration ?? 0) - (this.countdown.left ?? 0), 0)
      }
      return
    }
    if (this.holding) {
      this.holding = false
      this.countdown.release()
    } else if (!this.started && this.hasUpdated) {
      this.started = true
      this.countdown.start(this.duration)
    }
  }

  /**
   * @internal Starts the message over with the `duration` it has now, for a
   * region that has given it new words.
   */
  renew(): void {
    this.countdown.cancel()
    this.spent = 0
    this.round += 1
    this.requestUpdate()
    if (!this.hasUpdated) {
      return
    }
    if (this.waiting) {
      /* Nothing is left to carry on, so it starts as a new one once it shows. */
      this.started = false
      if (this.holding) {
        this.holding = false
        this.countdown.release()
      }
      return
    }
    this.started = true
    this.countdown.start(this.duration)
  }

  /**
   * @internal Whether a dismissal is being asked for, so a region adding a
   * message with the same words from a `helix-dismiss` handler makes a new
   * one: new words in this one would close with it.
   */
  leaving = false

  /** Whether it is showing, whoever said so, and `undefined` until somebody has. */
  private openState: boolean | undefined = undefined

  /**
   * Dismisses the message, and returns whether the dismissal went ahead.
   *
   * Announced before anything happens, so `preventDefault()` is a refusal and
   * the message stays. The event still carries the label, because a consumer
   * removing this from their own state has to know which one went, and that is
   * true whether or not the item hid itself first.
   */
  override dismiss(): boolean {
    if (!this.open) {
      return true
    }
    /* The clock stops either way. A timer left running on a message that has
       gone would fire into nothing, and would hold the item alive until it
       did. */
    this.countdown.cancel()
    this.leaving = true
    const gone = requestChange({
      apply: () => {
        const previous = this.open
        this.openState = false
        this.requestUpdate('open', previous)
      },
      /* `helix-dismiss` answers a controlled `open`, which reads oddly and is
         exact. A toast is not an overlay that opens and closes: `next` below is
         `false` and nothing here ever calls `requestOpen(true)`, so it only
         ever asks in one direction, and the verb for that direction is
         `dismiss`. A consumer controlling `open` therefore answers
         `onhelix-dismiss`, and the generated types ask for exactly that. */
      event: () => this.dismissEvent(),
      host: this,
      next: false,
    })
    this.leaving = false
    return gone
  }

  /** Pauses the dismiss timer and keeps the time that is left. */
  pause(): void {
    this.countdown.pause()
  }

  /** Restarts the dismiss timer from where it paused. */
  resume(): void {
    this.countdown.resume()
  }

  /* Arrows, so `this` is the item wherever the listener ends up. Lit does bind
     a template listener to its host, and relying on that puts a load-bearing
     fact about a library in a place nobody reading this file would look. Hover
     and focus are counted by the countdown, so only the last one out starts the
     clock again. */
  private readonly handlePause = (): void => {
    this.countdown.hold()
  }

  private readonly handleResume = (): void => {
    this.countdown.release()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    /* The clock again after a move, from what was left of it: the disconnect
       paused it, and `firstUpdated` happens once, so a message a framework
       moved stayed on screen for good. */
    if (this.hasUpdated && this.open) {
      if (this.waiting) {
        this.wait(true)
      } else {
        this.resume()
      }
      this.holdForRegion()
    }
    this.addEventListener('keydown', this.handleKeydown)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    /* The countdown drops its holds as the host leaves. */
    this.holding = false
    this.regionHolding = false
    this.removeEventListener('keydown', this.handleKeydown)
  }

  /**
   * Escape dismisses the message holding focus, as Radix's toast does. Taken
   * only when the dismissal goes ahead, so a refused one leaves the key to
   * the page.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.open) {
      return
    }
    if (this.dismiss()) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* Mirrored for CSS rather than reflected onto `open` itself, which is the
       library's rule about state: a reflected `open` is indistinguishable from
       one the consumer declared, and that attribute is what ownership is read
       from. `data-closed` can never be mistaken for a declaration. */
    /* **`data-closed`, because open is the resting state.** A toast opens by
       default, so a `data-open` would appear on a consumer's server-rendered
       `<helix-headless-toast-item>` without React having sent it. Inverting keeps the
       `data-` hook for the headless consumer this publishes it for, and moves
       the write to the side that only happens after somebody dismisses the
       message, which is long past hydration. */
    this.toggleAttribute('data-closed', !this.open)
    /* And `hidden` beside it, because `data-closed` is a hook and not a
       mechanism. With the hiding living only in the styled sheet's
       `opacity: 0` and `visibility: hidden`, a consumer on this tier has a
       dismissed message that never goes away: measured, a closed base toast
       printed its text on the page.
       It costs the styled tier nothing, the same as the accordion: `:host` sets
       `display: grid` unconditionally so the author rule beats the UA sheet,
       and the exit still animates its row down from `1fr`. */
    this.toggleAttribute('hidden', !this.open || this.waiting)
    this.toggleState('closed', !this.open)
    this.toggleState('waiting', this.waiting)
    /* A dialog a reader can move into, named by its words. Through internals,
       so nothing is written onto the consumer's element. Not a live region:
       the region says the message as it arrives, in the voice of its tone. */
    hostAria(internalsOf(this), { role: 'alertdialog' })
    internalsOf(this).ariaModal = 'false'
  }

  /** Counts each way out and back in, so a journey cut short by the next one ends nothing. */
  private turn = 0

  /**
   * The way out after a dismissal, or back in after `open` is set again:
   * `:state(exiting)` or `:state(entering)` holds until every animation on
   * the message has finished, as Callout's does.
   */
  private journey(): void {
    this.turn += 1
    const turn = this.turn
    const open = this.open
    this.toggleState('entering', open)
    this.toggleState('exiting', !open)
    void animationsSettled(this).then(() => {
      if (turn === this.turn) {
        this.toggleState('entering', false)
        this.toggleState('exiting', false)
      }
    })
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    /* A turn, and not the page writing what it already was. */
    const was = changed.get('open') as boolean | undefined
    if (changed.has('open') && was !== undefined && was !== this.open) {
      this.journey()
    }
    this.name()
    if (changed.has('waiting')) {
      this.wait(this.waiting)
    }
    if (changed.has('regionHeld')) {
      this.holdForRegion()
    }
  }

  /** The elements assigned to one of the message's named slots. */
  private assigned(name: string): Element[] {
    return (
      this.renderRoot
        ?.querySelector<HTMLSlotElement>(`slot[name="${name}"]`)
        ?.assignedElements({ flatten: true }) ?? []
    )
  }

  /**
   * Names the message by its heading and describes it by its description,
   * where it has them, and otherwise names it by all its words.
   */
  private readonly name = (): void => {
    const words = this.partNamed('content')
    if (!words) {
      return
    }
    const heading = this.assigned('heading')
    hostAria(internalsOf(this), {
      describedBy: this.assigned('description'),
      labelledBy: heading.length > 0 ? heading : [words],
    })
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    /* Here rather than in `connectedCallback`, which the server never calls, and
       started only once: the clock belongs to this message's life on screen. */
    if (!this.waiting) {
      this.started = true
      this.countdown.start(this.duration)
    }
  }

  /**
   * The mark for the message's tone, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting; and a method, so the
   * tier above replaces it by overriding. Those answer different people: the
   * slot is for the page and the method is for whoever is building the styled
   * layer, and a fallback with only the first is one a tier can restyle and
   * cannot change.
   *
   * The mark is passed in rather than looked up again, since `render` has
   * already resolved the tone and a second lookup is a second place for the
   * fallback to disagree with the tone around it.
   */
  protected renderIcon(mark: ToneMark): TemplateResult {
    return html`<slot name="icon">
      <svg part="icon-mark"
        fill="currentColor"
        viewBox=${mark.icon.viewBox}
        role="img"
        aria-label=${mark.label}
      >
        ${unsafeSVG(mark.icon.content)}
      </svg>
    </slot>`
  }

  /**
   * The mark on the dismiss control, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting; and a method, so the
   * tier above replaces it by overriding. Those answer different people: the
   * slot is for the page and the method is for whoever is building the styled
   * layer, and a fallback with only the first is one a tier can restyle and
   * cannot change.
   */
  protected renderDismissIcon(): TemplateResult {
    return html`<slot name="dismiss-icon">
      ${drawDismissGlyph()}
    </slot>`
  }

  protected override render(): TemplateResult {
    /* Nothing when no tone was given, which is the common message: "Project
       saved" is not an error, a warning or an announcement, and an icon there
       would be decoration standing where meaning is supposed to be. `Callout`
       falls back to `info` because a callout exists to set a passage apart and
       is always *about* something; a toast is just the next thing that
       happened. */
    const mark = toneMark(this.tone)

    return html`<div
      part="item"
      @mouseenter=${this.handlePause}
      @mouseleave=${this.handleResume}
      @focusin=${this.handlePause}
      @focusout=${this.handleResume}
    >
      ${
        mark
          ? html`<span part="icon">
              ${this.renderIcon(mark)}
            </span>`
          : nothing
      }
      <div part="content">
        <slot name="heading" part="heading" @slotchange=${this.name}></slot>
        <slot name="description" part="description" @slotchange=${this.name}></slot>
        <slot></slot>
      </div>
      <div part="actions"><slot name="actions"></slot></div>
      ${
        this.dismissible
          ? drawDismiss({
              label: this.dismissLabel,
              mark: this.renderDismissIcon(),
              onDismiss: () => this.dismiss(),
            })
          : nothing
      }
      ${
        this.duration
          ? keyed(
              this.round,
              html`<div
              part="timer"
              style=${`--toast-duration: ${this.duration}ms${this.spent > 0 ? `; animation-delay: -${this.spent}ms` : ''}`}
              aria-hidden="true"
            ></div>`,
            )
          : nothing
      }
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-toast-item': HelixHeadlessToastItem
  }
}
