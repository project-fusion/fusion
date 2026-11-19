import {
  AriaForwardController,
  auditName,
  autofocusTarget,
  CommandController,
  coversPress,
  customElement,
  drawDismiss,
  drawDismissGlyph,
  FocusScopeController,
  focusAs,
  focusableElements,
  HelixElement,
  headingsIn,
  hostAria,
  internalsOf,
  lockScroll,
  MixinControllerOpen,
  OpenPhaseController,
  openingFocus,
  raiseAbove,
  reflectElements,
  refocusWithin,
  scrollHolders,
  unlockScroll,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { wordsIn } from '../description.js'
import { closeOnDialogSubmit, commandValue } from '../form-method.js'

/** Whether `outer` contains `inner`, across shadow roots. */
const holds = (outer: Element, inner: Element): boolean => {
  for (let node: Node | null = inner; node; ) {
    if (node === outer) {
      return true
    }
    node = node instanceof ShadowRoot ? node.host : (node.parentNode ?? null)
  }
  return false
}

/**
 * @summary A modal window built on the native `<dialog>` element.
 *
 * @description
 * Renders a native `<dialog>` opened with `showModal()`. The platform provides:
 *
 * - the top layer, so the dialog is above everything whatever the `z-index`
 * - a backdrop
 * - closing with Escape
 * - an inert page behind the dialog, unreachable by pointer, keyboard, or
 *   virtual cursor
 *
 * The dialog adds one thing to those: `Tab` from its last control goes to its
 * first, and `Shift+Tab` from its first to its last. A native modal lets `Tab`
 * past its last control out to the browser's own controls.
 *
 * `open` calls `showModal()`, and every way the dialog closes goes through
 * `requestOpen`. A native dialog closes three ways: the property, Escape, and a
 * `<form method="dialog">` submit. Routing all three through `requestOpen`
 * keeps your state in step, so the dialog never closes while your state still
 * says it is open, which would leave it impossible to reopen.
 *
 * The dialog's name is `label` when you set it. Otherwise it is the heading in
 * the `header` slot, or the elements an `aria-labelledby` on the host names,
 * and `fallback-label` where nothing names it.
 * While it is open, the page behind it does not scroll.
 *
 * The dialog is described by the words at the start of its body: the elements
 * in the default slot before the first one that is or holds a control. A
 * question above a form describes the dialog, and the form does not. A Helix
 * component that draws words and no control, such as `Text`, counts as words. An
 * `aria-describedby` on the host replaces it.
 *
 * Set `alert` for a dialog that interrupts to ask for an answer, such as a
 * confirmation before a deletion. It is an `alertdialog`, which a screen reader
 * announces with its description as it opens. Set `dismissible` to draw a
 * close control, labeled by `dismiss-label`.
 *
 * **Keyboard.** Opening moves focus to the first control in the dialog.
 *
 * | Key | What it does |
 * |---|---|
 * | Tab, Shift+Tab | Moves through the controls in the dialog, from the last round to the first and from the first round to the last. |
 * | Escape | Asks to close the dialog. A `helix-before-close` listener can refuse, and `persistent` or `closedby="none"` keeps it open. |
 * | Enter, Space | On the close control, closes the dialog. |
 *
 * Closing puts focus back on the element that had it before the dialog opened.
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @aliases Modal, Sheet
 * @use A decision or a short task that blocks the page until it is done.
 * @instead drawer - Details or settings beside the page's content.
 * @instead popover - Content tied to one trigger, with the page still in use.
 * @anatomy surface
 * @anatomy header
 * @anatomy footer
 * @practice {alert} Under `alert`, put the action that dismisses first in the footer, and give it autofocus. - Focus then starts on the action that destroys nothing.
 * @documentation https://fusion.dev/design/components/dialog
 *
 * @slot - The dialog's content.
 * @slot dismiss-icon - Replaces the glyph inside the close control.
 * @slot footer - The dialog's actions, written in the order they are drawn: the one that dismisses first, and the primary one last, at the trailing edge.
 * @slot header - The title, and anything beside it.
 * @slot icon - An icon above the title, for a warning dialog.
 *
 * @event {Event} close - Sent from the host after the dialog closes, because the native `close` event does not leave the shadow root.
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before it closes, and cancelable.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before it opens, and cancelable.
 * @event {ToggleEvent} toggle - Sent when the dialog opens or closes, with `newState` and `oldState`.
 *
 * @csspart body - The slot the content is in. It draws no box until you give it one.
 * @csspart dismiss - The close control, drawn when the dialog is `dismissible`.
 * @csspart dismiss-mark - The glyph on the close control, where none is slotted.
 * @csspart footer - The slot the actions are in. It draws no box until you give it one.
 * @csspart header - The slot the title is in. It draws no box until you give it one.
 * @csspart surface - The panel, which is the native dialog element.
 *
 * @cssstate entering - From the moment the dialog opens until its entrance has finished.
 * @cssstate exiting - From the moment the dialog closes until its exit has finished.
 * @cssstate open - While the dialog is open.
 * @cssstate stacked - While the dialog is open over another modal surface that does not hold it, such as a second Dialog or a Drawer.
 */
@customElement('helix-headless-dialog')
export class HelixHeadlessDialog extends MixinControllerOpen(HelixElement) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-dialog': { dismissLabel: 'Schließen' } })`.
   */
  static words = 'helix-dialog'

  /**
   * Makes the dialog an alert dialog, for a message that interrupts to ask for
   * an answer, such as a confirmation before something is deleted.
   *
   * The `<dialog>` takes `role="alertdialog"`, so a screen reader announces the
   * dialog and its description as it opens. Everything else stays the same:
   * the dialog is modal, Escape asks to close it, and `persistent` still
   * refuses that.
   *
   * Not reflected, because no stylesheet selects on it.
   */
  @property({ type: Boolean })
  alert = false

  /**
   * Which close requests the browser handles on its own.
   *
   * `<dialog closedby>`, forwarded, and safe to forward because every path it
   * opens still comes back through this element: a close request fires `cancel`
   * first, `handleCancel` prevents it, and `requestOpen` decides. So
   * `closedby="any"` gains light dismiss without giving up the refusal, which is
   * the property this component exists to keep.
   *
   * The press on the backdrop that this element handles itself follows it too:
   * `closerequest` and `none` leave the dialog open on that press, as the
   * platform does, and `none` also keeps it open on Escape in a browser without
   * `closedby`.
   *
   * Absent by default, which is the platform's `auto` and this library's rule
   * that a resting value is an attribute's absence. Absent, a press on the
   * backdrop closes the dialog.
   */
  @property({ attribute: 'closedby', reflect: true })
  closedBy?: 'any' | 'closerequest' | 'none'

  /**
   * Draws a control that closes the dialog, in the corner where the title is.
   *
   * Pressing it is `close()`, so it sends `helix-before-close` like every other
   * way out, and `persistent` does not disable it.
   */
  @property({ reflect: true, type: Boolean })
  dismissible = false

  /**
   * The close control's accessible name. Translate it with the rest of your
   * interface.
   */
  @words
  @property({ attribute: 'dismiss-label' })
  dismissLabel = 'Close'

  /**
   * The dialog's name where nothing names it: no `label`, no heading in the
   * `header` slot, and no `aria-labelledby` on the host.
   */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Dialog'

  /**
   * Accessible name for the dialog. When it is empty, the heading in the
   * `header` slot names the dialog.
   */
  @property()
  label = ''

  /* `:state(entering)` and `:state(exiting)`, for a stylesheet drawing the
     journey in or out. */
  protected readonly phases = new OpenPhaseController(this, {
    mark: {
      entering: (on) => this.toggleState('entering', on),
      exiting: (on) => this.toggleState('exiting', on),
    },
    open: () => this.open,
    surface: () => this.dialog,
  })

  /* `aria-labelledby` and `aria-describedby` written on the host, carried to
     the `<dialog>` that is the node a reader is on. */
  protected readonly aria = new AriaForwardController(this, { target: () => this.dialog })

  /* Opened and closed from anywhere on the page, without a line of script:
     `<helix-headless-button commandfor="…" command="--show">`. See `CommandController`
     for why this is the platform's invoker rather than a `data-` recipe. */
  protected readonly commands = new CommandController(this, {
    commands: {
      '--close': (source) => this.close(commandValue(source)),
      '--show': () => this.show(),
      '--toggle': () => this.toggleOpen(),
    },
    expanded: () => this.open,
  })

  /**
   * Stops Escape and a press on the backdrop from closing the dialog.
   *
   * Off for a dialog that must be answered. It does not disable the close
   * control a consumer slots in: refusing to be dismissed is not the same as
   * refusing to be closed, and a dialog with no way out at all is a trap.
   *
   * A persistent dialog does not ignore that press. It answers it: see
   * `refuse`, which is the only way a dialog that will not be dismissed can say
   * so at the moment a reader asks.
   */
  @property({ reflect: true, type: Boolean })
  persistent = false

  /**
   * What the dialog closed with, the way `<dialog>` reports it. A
   * `command="--close"` button closes it with its `value`, as
   * `command="close"` closes a native `<dialog>`.
   *
   * **The whole point of a `<dialog>` returning a value is lost behind a shadow
   * boundary**, which is where this one is: the platform's contract is
   * `close(value)` then read `returnValue`, and `querySelector` does not reach
   * the element to do either. A confirmation asking which button was pressed is
   * the ordinary case.
   *
   * Held here as well as on the element, so a value set before the first render
   * survives to it and a consumer reading one back gets what they wrote.
   */
  get returnValue(): string {
    return this.dialog?.returnValue ?? this.returned
  }

  set returnValue(value: string) {
    this.returned = value
    const dialog = this.dialog
    if (dialog) {
      dialog.returnValue = value
    }
  }

  /** What a value set before the element existed is kept in. */
  private returned = ''

  /** The native dialog, or nothing where there is no DOM to hold one. */
  private get dialog(): HTMLDialogElement | null {
    return this.renderRoot?.querySelector('dialog') ?? null
  }

  /** Opens the dialog, moves focus into it, and makes the rest of the page inert. */
  show(): void {
    this.requestOpen(true)
  }

  /**
   * Requests that the dialog close. A `helix-before-close` listener can cancel
   * the request.
   *
   * Takes what the dialog closed with, the way `<dialog>.close(value)` does, so
   * the button that dismissed it can say which one it was. Set before the
   * request rather than after, because a `close` listener reads `returnValue`
   * and would otherwise read the previous one.
   *
   * Not set where the request is refused, since nothing closed and a value
   * saying it did would outlive the refusal.
   */
  close(returnValue?: string): void {
    const previous = this.returnValue
    if (returnValue !== undefined) {
      this.returnValue = returnValue
    }
    if (!this.requestOpen(false) && returnValue !== undefined) {
      this.returnValue = previous
    }
  }

  /**
   * Escape, intercepted so it is a request rather than an act.
   *
   * The native `cancel` event fires before the dialog closes, so preventing it
   * leaves the dialog open and lets `requestOpen` decide. Without this a reader
   * pressing Escape would close a dialog its consumer had said was open, and
   * the two would disagree until something else moved.
   */
  private readonly handleCancel = (event: Event): void => {
    event.preventDefault()
    if (this.persistent || this.closedBy === 'none') {
      return
    }
    this.requestOpen(false)
  }

  /**
   * A close that happened anyway, reflected back.
   *
   * `<form method="dialog">` closes the dialog directly and there is no event
   * to prevent. Rather than fight it, the state follows: the dialog is shut, so
   * saying otherwise would be a lie the next `showModal()` would trip over.
   */
  private readonly handleClose = (event: Event): void => {
    if (this.open) {
      this.requestOpen(false)
    }
    /* And under the platform's own name, from the host. `close` on a `<dialog>`
       neither bubbles nor is composed, so the one the browser just fired reaches
       nobody outside this shadow root, which is the same reason `Avatar` relays
       `load`. Announced after the state has moved, so a consumer binding
       `onClose` reads a dialog that is already shut.

       `cancel` is deliberately not relayed. `handleCancel` prevents it so that
       Escape is a request rather than an act, so the native one never completes:
       relaying it would announce a dismissal that was refused. */
    this.relayNativeEvent(event)
  }

  /** A `<form method="dialog">` slotted into the dialog closes it. */
  private readonly handleSubmit = (event: SubmitEvent): void => {
    closeOnDialogSubmit(event, (value) => this.close(value))
  }

  /** Whether the `header` slot's heading is what currently names the dialog. */
  private namedByHeader = false

  /**
   * Names the dialog by its heading, where nothing else names it.
   *
   * An element reference, because the heading is in the light DOM and the
   * `<dialog>` is in this shadow root, which an IDREF cannot cross. `label` and
   * an `aria-labelledby` on the host come first, so this steps aside for
   * either. A browser without element reflection keeps the fallback name.
   */
  private nameByHeader(): void {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot[name="header"]')
    const heading =
      this.label || this.hasAttribute('aria-labelledby')
        ? []
        : headingsIn(slot?.assignedElements({ flatten: true }) ?? [])
    this.namedByHeader = reflectElements(
      this.dialog,
      'ariaLabelledByElements',
      heading,
      this.namedByHeader,
    )
  }

  /* `Tab` from the last control goes to the first, and `Shift+Tab` from the
     first to the last. A native modal lets `Tab` past its last control out to
     the browser's own controls, which takes a keyboard reader out of the page. */
  protected readonly scope = new FocusScopeController(this, {
    contain: () => this.open,
    contents: () => [
      ...['icon', 'header', '', 'footer'].flatMap(
        (name) =>
          this.renderRoot
            ?.querySelector<HTMLSlotElement>(name ? `slot[name="${name}"]` : 'slot:not([name])')
            ?.assignedElements({ flatten: true }) ?? [],
      ),
      /* And what the dialog draws itself besides its slots and the body's box, its
         close control. */
      ...[...(this.dialog?.children ?? [])].filter(
        (one) => !(one instanceof HTMLSlotElement) && one.getAttribute('part') !== 'body',
      ),
    ],
    surface: () => this.dialog,
  })

  /** Whether the body's words are what currently describe the dialog. */
  private describedByBody = false

  /**
   * Describes the dialog by the words at the start of its body, where nothing
   * else describes it.
   *
   * An element reference, for the reason `nameByHeader` gives. Only the leading
   * run of elements that hold no control, so a dialog asking a question above a
   * form is described by the question: a description that read out every field
   * label would repeat what a reader hears again as they reach each field. An
   * `aria-describedby` on the host comes first.
   */
  private describeByBody(): void {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot:not([name])')
    const said = this.hasAttribute('aria-describedby') ? [] : wordsIn(slot)
    this.describedByBody = reflectElements(
      this.dialog,
      'ariaDescribedByElements',
      said,
      this.describedByBody,
    )
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    hostAria(internalsOf(this), { label: this.label })
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('submit', this.handleSubmit)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('submit', this.handleSubmit)
    unlockScroll(this)
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.nameByHeader()
    this.describeByBody()
    if (this.open) {
      lockScroll(this)
    } else {
      unlockScroll(this)
    }
    this.toggleState('stacked', this.open && this.overAnother())
    /* After render, because the element has to exist to be opened, and only on
       a difference: `showModal()` on an open dialog throws, and `close()` on a
       shut one fires a second `close` event. */
    const dialog = this.dialog
    if (!dialog) {
      return
    }
    if (this.open && !dialog.open) {
      /* Asked once the dialog first opens, since a closed dialog is no one's
         to hear: a modal with no name is announced as "dialog" alone. */
      auditName(
        this,
        () => null,
        'dialog',
        () =>
          this.label !== '' ||
          this.namedByHeader ||
          headingsIn(
            this.renderRoot
              .querySelector<HTMLSlotElement>('slot[name="header"]')
              ?.assignedElements({ flatten: true }) ?? [],
          ).length > 0,
      )
      /* **After the slotted elements have rendered, or the modal focuses
         itself.** `showModal()` moves focus to the first focusable descendant,
         and a custom element that has not rendered its shadow yet has none: the
         browser falls back to the dialog. Markup never showed this, the parser
         having upgraded everything before this element's first update, and
         React does: it creates and connects the dialog before the chat inside
         it has rendered, so a `default-open` dialog opened with focus on the
         dialog rather than on the field, measured against the markup twin.

         Awaited only for children that are Lit elements and only on the way
         open; a dialog with no such children resolves on the same microtask and
         is unchanged. */
      void this.openWhenSlotted(dialog)
    } else if (!this.open && dialog.open) {
      dialog.close()
    }
  }

  /**
   * Whether a modal surface opened before this one is still holding the page
   * and is not an ancestor of this one. A dialog written inside another already
   * takes the panel's raised rungs; one opened beside it does not, and in dark
   * the two were one fill under the scrim, measured 1.07:1.
   */
  private overAnother(): boolean {
    const holders = scrollHolders()
    const at = holders.indexOf(this)
    return holders.slice(0, at < 0 ? holders.length : at).some((one) => !holds(one, this))
  }

  /** Opens once anything slotted has had its first render. See `updated`. */
  private async openWhenSlotted(dialog: HTMLDialogElement): Promise<void> {
    /* Before anything moves it, while the opener still holds focus. */
    const focusing = openingFocus()
    await Promise.all(
      [...this.children]
        .map((one) => (one as Partial<{ updateComplete: Promise<unknown> }>).updateComplete)
        .filter((one): one is Promise<unknown> => one instanceof Promise),
    )
    /* Re-checked, because both facts can have moved while that resolved. */
    if (this.open && !dialog.open && this.isConnected) {
      dialog.showModal()
      /* A toast showing before it stays on top. See `keepAbove`. */
      raiseAbove()
      /* **`autofocus` on a slotted component is honored here**, where the
         browser's own focusing steps skip it. See `autofocusTarget`. */
      const marked = await autofocusTarget(this)
      if (marked && this.open && dialog.open) {
        focusAs(marked, focusing)
        return
      }
      /* **WebKit leaves focus on the dialog** where the first control is
         inside a component's shadow root, as a text area's field is: its
         focusing steps do not count a host that delegates focus, where
         Chromium's do. Measured in both on the same page, Chromium's focus
         was in the field and WebKit's on the dialog, so the first control is
         focused here when the browser chose none, or put focus nowhere in the
         dialog at all. */
      const chose =
        this.matches(':focus-within') &&
        !(this.renderRoot instanceof ShadowRoot && this.renderRoot.activeElement === dialog)
      if (!chose) {
        const first = focusableElements(this)[0]
        if (first) {
          focusAs(first, focusing)
        }
      } else {
        refocusWithin(this, focusing)
      }
    }
  }

  /**
   * A press on the backdrop, which lands on the dialog element itself.
   *
   * **The target alone is not enough.** A modal `<dialog>` attributes backdrop
   * clicks to itself, which is the usual trick, and this panel also carries
   * `--dialog-padding` of padding: a press in that padding has the same target
   * as a press on the backdrop, so the trick alone closes a dialog when a reader
   * clicks just inside its own edge. So the point is compared against the
   * panel's box. `Drawer` does the same.
   */
  private readonly handleBackdrop = (event: MouseEvent): void => {
    const panel = this.dialog
    if (!panel || event.target !== panel) {
      return
    }
    /* A press on a toast kept above the backdrop is not one on the backdrop. */
    if (coversPress(event)) {
      return
    }
    const box = panel.getBoundingClientRect()
    if (
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom
    ) {
      return
    }
    if (this.persistent || this.closedBy === 'none' || this.closedBy === 'closerequest') {
      this.refuse()
      return
    }
    this.requestOpen(false)
  }

  /**
   * Says no to a dismissal, by moving.
   *
   * A persistent dialog that ignores a press on the backdrop is
   * indistinguishable from one that did not notice, and a reader's next move is
   * to press again harder. A short swell and settle is the smallest thing that
   * reads as "I heard you, and no": it is the same gesture a native alert makes
   * on macOS and the one every reader has already been taught.
   *
   * An attribute for the length of the animation rather than a class, cleared
   * on `animationend`, so the styled tier decides what refusing looks like and
   * this decides only when it happens. Removed first so a second press
   * restarts it: without that, pressing twice does nothing the second time,
   * which is the impression the whole thing exists to avoid.
   *
   * **`once: true` is not a release when the event cannot arrive.** A sheet
   * that sets `animation: none` under `prefers-reduced-motion: reduce` runs
   * none, so `animationend` never fires, and every refused press left a
   * listener that could not be removed and an attribute that stayed on. The
   * controller bounds it to one listener, aborted before the next is added.
   *
   * **And the attribute is cleared at once when no animation is running**, asked
   * of the platform rather than of a media query: this tier does not know what
   * refusing looks like, and the same silence arrives from a consumer's
   * stylesheet, from reduced motion, and from no styled tier being loaded at
   * all.
   *
   * **`CSSAnimation` specifically, because `getAnimations` returns transitions
   * too.** A panel that is still running its entrance transition answers the
   * bare `length` check with a truthy number while no animation exists to end,
   * so a refusal landing inside that window took the listener branch and waited
   * for an `animationend` that was never coming: the attribute stayed on until
   * the next refused press. That is the same bug this method exists to close,
   * one window narrower. `getAnimations` flushes pending style itself, so no
   * reflow is forced for it.
   */
  private refuse(): void {
    const panel = this.dialog
    if (!panel) {
      return
    }
    this.refusal?.abort()
    panel.removeAttribute('data-refused')
    // Read forces the removal to land before the attribute goes back on, or the
    // two happen in one frame and the animation never restarts.
    void panel.offsetWidth
    panel.setAttribute('data-refused', '')
    const animating = panel.getAnimations().some((one) => one instanceof CSSAnimation)
    if (!animating) {
      panel.removeAttribute('data-refused')
      return
    }
    this.refusal = new AbortController()
    panel.addEventListener('animationend', () => panel.removeAttribute('data-refused'), {
      once: true,
      signal: this.refusal.signal,
    })
  }

  /** Bounds the refusal listener to one, whether or not it ever fires. */
  private refusal: AbortController | undefined

  /**
   * The glyph on the close control, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting, and a method, so a
   * tier above replaces it by overriding. The same pair `Toast.Item` draws.
   */
  protected renderDismissIcon(): TemplateResult {
    return html`<slot name="dismiss-icon">
      ${drawDismissGlyph()}
    </slot>`
  }

  protected override render(): TemplateResult {
    /* The three regions are parts on their slots, with no wrapper, so a region
       nobody filled still draws no box, and a stylesheet that wants a box gives
       the slot a `display`. The close control comes last, so
       opening still focuses the first control in the content. */
    return html`<dialog
      part="surface"
      role=${this.alert ? 'alertdialog' : nothing}
      closedby=${this.closedBy ?? nothing}
      aria-label=${this.label || this.fallbackLabel}
      @cancel=${this.handleCancel}
      @click=${this.handleBackdrop}
      @close=${this.handleClose}
    >
      <slot name="icon"></slot>
      <slot name="header" part="header" @slotchange=${this.nameByHeader}></slot>
      <div part="body"><slot @slotchange=${this.describeByBody}></slot></div>
      <slot name="footer" part="footer"></slot>
      ${
        this.dismissible
          ? drawDismiss({
              label: this.dismissLabel,
              mark: this.renderDismissIcon(),
              onDismiss: () => this.close(),
            })
          : nothing
      }
    </dialog>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-dialog': HelixHeadlessDialog
  }
}
