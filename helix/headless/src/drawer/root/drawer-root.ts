import {
  AriaForwardController,
  auditName,
  autofocusTarget,
  CommandController,
  coversPress,
  customElement,
  DRAGS_RULE,
  DragDismissController,
  drawDismiss,
  drawDismissGlyph,
  edgeOffset,
  FocusScopeController,
  focusAs,
  focusableElements,
  HelixElement,
  headingsIn,
  isRtl,
  lockScroll,
  MixinControllerOpen,
  nearest,
  OpenPhaseController,
  onUnlessFalse,
  openingFocus,
  parseSnapPoints,
  raiseAbove,
  reflectElements,
  refocusWithin,
  type SwipeEdge,
  settleSwipe,
  snapTravel,
  swipeAxis,
  swipeEdge,
  unlockScroll,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { wordsIn } from '../../dialog/description.js'
import { closeOnDialogSubmit, commandValue } from '../../dialog/form-method.js'
import { DrawerHandOff } from '../hand-off.js'
import { beyondWindow } from '../reveal.js'
import { onScrim, startsSwipe } from '../swipe-start.js'

/**
 * @summary A panel that slides in from an edge.
 *
 * @description
 * Uses `MixinControllerOpen`, so `open`, `defaultOpen`, and the
 * `helix-before-open` and `helix-before-close` events work the same way as on
 * an accordion item.
 *
 * The drawer is modal by default, which means four things:
 *
 * - focus is trapped inside: `Tab` from the last control goes to the first,
 *   and `Shift+Tab` from the first to the last, as in `Dialog`
 * - Escape and a press outside close it
 * - the page behind is covered
 * - the page behind does not scroll
 *
 * A drawer with `modal="false"` leaves the page usable and still closes on
 * Escape, in a browser without `closedby` as well.
 *
 * Set `persistent` for a drawer that has to be answered: Escape, a press
 * outside, and a swipe leave it open, and the close control and `close()`
 * still close it. `closedby="none"` keeps it open on all three as well, and
 * `closedby="closerequest"` keeps it open on a press outside.
 *
 * **A touch or a pen drags it closed**, toward the edge it came from, resolved
 * against the writing direction, from anywhere on the panel but a field or
 * content that scrolls along the drag. The panel follows the finger, and past
 * its open end it gives less and less. A drag past halfway, or a quick flick
 * from any distance, closes it through the same request as every other way
 * out, so a `helix-before-close` listener can refuse it, and then the panel
 * springs back. Let go, the panel carries on at the speed it was moving: off
 * the edge, or back to rest along `--drawer-release-easing`. The panel takes
 * an inline `translate` only while a drag and its release run, and the host
 * has `:state(dragging)` for that time. While it moves, the backdrop can fade
 * with `--drawer-drag-progress`. A mouse does not drag it, since a mouse drag
 * selects text, and `swipe="false"` turns dragging off.
 *
 * `snap-points` lists the fractions of the panel a reader can leave on screen,
 * such as `0.5 1` for a sheet that rests half open: it opens at the smallest,
 * and a drag settles at the nearest, or at the next one along for a flick.
 * The offset of the snap point it rests at is written on the panel as
 * `--drawer-swipe-x` and `--drawer-swipe-y`.
 *
 * **A list inside the panel hands its drag to the panel** once the list can
 * scroll no further that way, its top for a drawer at the bottom, and has
 * stood still for half a second, as iOS's sheets and Vaul's drawer do: the
 * momentum of a list flung to its top then carries no drawer with it. While
 * the panel rests short of the whole, a drag away from its edge opens it
 * further before the list scrolls. The browser owns a touch once it has
 * started to scroll the list, so a list that reaches its top during a drag
 * hands over on the next touch.
 *
 * `snap` is the snap point the panel rests at, and `:state(snapped)` is on the
 * host while that is less than the whole panel. `snapTo()` moves it to
 * another. **Focus moving to a control past the
 * window's edge opens the panel to its largest snap point**, so a reader
 * moving through a half open sheet with `Tab` never lands on a control they
 * cannot see.
 *
 * Set `dismissible` to draw a close control in the corner, labeled by
 * `dismiss-label`, as `Dialog` draws one.
 *
 * The panel's name is `label` when you set it. Otherwise it is the heading in
 * the `header` slot, or the elements an `aria-labelledby` on the host names,
 * and `fallback-label` where nothing names it. A development build warns
 * when a drawer opens with nothing but `fallback-label` to name it.
 *
 * The panel is described by the words at the start of its body, as `Dialog`
 * is: the elements in the default slot before the first one that is or holds
 * a control. An `aria-describedby` on the host replaces it.
 *
 * **Keyboard.** Opening a modal drawer moves focus to the control marked
 * `autofocus`, or else to the control that closes it: a slotted one whose
 * `command` closes this drawer, such as a Close or Cancel button, and else
 * the close control `dismissible` draws.
 *
 * | Key | What it does |
 * |---|---|
 * | Tab, Shift+Tab | In a modal drawer, moves through the controls in the panel, from the last round to the first and from the first round to the last. In a drawer that is not modal, moves on to the page. |
 * | Escape | Asks to close the drawer. A `helix-before-close` listener can refuse, and `persistent` or `closedby="none"` keeps it open. |
 * | Enter, Space | On the close control, closes the drawer. |
 *
 * Content stays mounted when the drawer is closed, so it is in the server
 * markup and can animate. A closed `<dialog>` is already out of the tab order
 * and the accessibility tree, so the drawer does not write `inert`. The `role`,
 * `aria-modal`, and the scrim also come from the `<dialog>` element.
 * `drawer-root.ssr.spec.ts` checks that the panel has no hand-written `inert`
 * or `role`.
 *
 * From its first press, a button that opens the drawer through the invoker
 * attributes says whether the drawer is open: a Helix button through
 * `expanded`, and any other element with `aria-expanded`.
 *
 * @since 0.1.0
 * @status stable
 * @category overlays
 * @aliases Sheet, Sidebar, Panel, Off-canvas
 * @use Details, filters, or navigation that slide in from an edge, with the page still in view.
 * @instead dialog - A decision you answer before going on.
 * @instead drilldown - Pages you step into and back out of.
 * @anatomy panel
 * @anatomy header
 * @anatomy dismiss?
 * @anatomy content
 * @practice {unsaved} Open the drawer from a button with `commandfor="<id>"` naming the drawer and `command="--show"`. - The platform's invoker attributes open it with no script.
 * @documentation https://fusion.dev/design/components/drawer
 *
 * @slot - The drawer's content.
 * @slot dismiss-icon - Replaces the glyph inside the close control.
 * @slot footer - Content pinned below the scrolling area, such as the drawer's actions. Write the action that dismisses first and the primary one last.
 * @slot header - Content pinned above the scrolling area.
 *
 * @event {Event} close - Sent from the host after the drawer closes, because the native `close` event does not leave the shadow root.
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before the panel closes, and cancelable.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before the panel opens, and cancelable. Canceling it keeps the panel closed.
 * @event {ToggleEvent} toggle - Sent when the drawer opens or closes, with `newState` and `oldState`.
 *
 * @csspart content - The scrolling content region.
 * @csspart dismiss - The close control, drawn when the drawer is `dismissible`.
 * @csspart dismiss-mark - The glyph on the close control, where none is slotted.
 * @csspart footer - The footer region.
 * @csspart header - The header region.
 * @csspart panel - The sliding panel.
 *
 * @cssproperty --drawer-drag-progress - How far a drag, and the glide after it, has taken the panel from its smallest snap point to off its edge, from `0` to `1`. Written only while the host has `:state(dragging)`.
 * @cssproperty --drawer-release-duration - The longest a released panel takes to go, or to go back to rest. Unset, it lands at once.
 * @cssproperty --drawer-release-easing - The curve a released panel goes back to rest along, with the speed it was let go carried in.
 * @cssproperty --drawer-swipe-x - How far the snap point the panel rests at moves it across, in pixels, toward the right.
 * @cssproperty --drawer-swipe-y - How far the snap point the panel rests at moves it down, in pixels.
 *
 * @cssstate dragging - From the moment a finger starts dragging the panel until its release has come to rest, on screen or off it.
 * @cssstate entering - From the moment the drawer opens until its entrance has finished.
 * @cssstate exiting - From the moment the drawer closes until its exit has finished.
 * @cssstate open - While the drawer is open.
 * @cssstate snapped - While the panel rests at a snap point that shows less than the whole panel.
 */
@customElement('helix-headless-drawer')
export class HelixHeadlessDrawer extends MixinControllerOpen(HelixElement) {
  protected static override markRules = [DRAGS_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-drawer': { dismissLabel: 'Schließen' } })`.
   */
  static words = 'helix-drawer'

  /* Opened and closed from anywhere on the page, without a line of script:
     `<helix-headless-button commandfor="…" command="--show">`. The same three commands
     the dialog answers, because they are the same act: a drawer and a dialog
     differ in where they sit, not in what opening one means. */
  protected readonly commands = new CommandController(this, {
    commands: {
      '--close': (source) => this.close(commandValue(source)),
      '--show': () => this.requestOpen(true),
      '--toggle': () => this.toggleOpen(),
    },
    expanded: () => this.open,
  })

  /**
   * Which close requests the browser handles on its own.
   *
   * `<dialog closedby>`, forwarded, and safe to forward because every path it
   * opens still comes back through this element: a close request fires `cancel`
   * first, `handleCancel` prevents it, and `requestOpen` decides. So
   * `closedby="any"` gains light dismiss without giving up the refusal, which is
   * the property this component exists to keep.
   *
   * Absent by default, which is the platform's `auto` and this library's rule
   * that a resting value is an attribute's absence.
   */
  @property({ attribute: 'closedby', reflect: true })
  closedBy?: 'any' | 'closerequest' | 'none'

  /**
   * Draws a control that closes the drawer, in the corner where the title is.
   *
   * Pressing it is `close()`, so it sends `helix-before-close` like every other
   * way out.
   */
  @property({ reflect: true, type: Boolean })
  dismissible = false

  /** Whether a request to dismiss the drawer, by Escape or a swipe, is refused. */
  private get refusesDismissal(): boolean {
    return this.persistent || this.closedBy === 'none'
  }

  /**
   * The close control's accessible name. Translate it with the rest of your
   * interface.
   */
  @words
  @property({ attribute: 'dismiss-label' })
  dismissLabel = 'Close'

  /**
   * The panel's name where nothing names it: no `label`, no heading in the
   * `header` slot, and no `aria-labelledby` on the host.
   */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Drawer'

  /**
   * Accessible name for the panel. When it is empty, the heading in the
   * `header` slot names the panel.
   */
  @property()
  label = ''

  /**
   * Whether the drawer blocks the page behind it.
   *
   * Turning this off removes the focus trap and the scrim together, because
   * they are one decision: a panel that traps focus without covering the page
   * strands the reader, and one that covers without trapping lets them tab
   * behind the cover.
   *
   * Not reflected. It stays `true` by default, since a drawer that silently
   * lost its focus trap because a consumer forgot a word would be worse than an
   * attribute on the host, and nothing selects on it: the scrim is rendered or
   * not, rather than shown or hidden by CSS.
   */
  @property({ converter: onUnlessFalse })
  modal = true

  /* `aria-labelledby` and `aria-describedby` written on the host, carried to
     the `<dialog>` that is the node a reader is on. */
  protected readonly aria = new AriaForwardController(this, { target: () => this.panel })

  /**
   * Stops Escape, a press outside, and a swipe from closing the drawer, for a
   * drawer that has to be answered.
   *
   * The close control and `close()` still close it, as on `Dialog`: a panel
   * with no way out at all is a trap.
   */
  @property({ reflect: true, type: Boolean })
  persistent = false

  /**
   * Which edge the drawer comes from.
   *
   * Unset is `end`, and it stays unset rather than being written down: a
   * default assigned to the property would reflect onto every host and put a
   * `placement="end"` into markup no consumer wrote. So what this tier
   * guarantees is the absence, and a sheet selects on it.
   */
  @property({ reflect: true })
  placement?: 'start' | 'end' | 'top' | 'bottom'

  /**
   * The fractions of the panel a reader can leave on screen, as a list such as
   * `0.5 1`. The drawer opens at the smallest, and a swipe comes to rest at the
   * nearest, or closes the drawer below the smallest.
   *
   * Empty is `1`: the whole panel, and a swipe either closes it or puts it
   * back.
   */
  @property({ attribute: 'snap-points' })
  snapPoints = ''

  /**
   * Whether a touch or a pen can swipe the drawer away. `swipe="false"` turns
   * it off, for a panel whose content has its own use for the gesture, such as
   * a map.
   */
  @property({ converter: onUnlessFalse })
  swipe = true

  /**
   * What the dialog closed with, the way `<dialog>` reports it.
   *
   * **The whole point of a `<dialog>` returning a value is lost behind a shadow
   * boundary**, which is where this one is: `querySelector` does not reach the
   * element, so a consumer could neither set the value nor read it back. A
   * drawer asking which of its actions dismissed it is the ordinary case and had
   * no answer.
   *
   * Set by `close(value)`, by the `value` of a `command="--close"` button, and
   * by the value of a `<form method="dialog">` button, or written before
   * `open` is set to false.
   *
   * Held here as well as on the element, so a value set before the first render
   * survives to it and a consumer reading one back gets what they wrote.
   */
  get returnValue(): string {
    return this.panel?.returnValue ?? this.returned
  }

  set returnValue(value: string) {
    this.returned = value
    const panel = this.panel
    if (panel) {
      panel.returnValue = value
    }
  }

  /** What a value set before the element existed is kept in. */
  private returned = ''

  /* `:state(entering)` and `:state(exiting)`, as `Dialog` records them. */
  protected readonly phases = new OpenPhaseController(this, {
    mark: {
      entering: (on) => this.toggleState('entering', on),
      exiting: (on) => this.toggleState('exiting', on),
    },
    open: () => this.open,
    surface: () => this.panel,
  })

  /** How far the panel rests toward its edge, in pixels, at the snap point it settled on. */
  private rest = 0

  /** The fraction of the panel on screen at the snap point it rests at. */
  private shown = 1

  /** The edge the panel leaves through, from its placement and the writing direction. */
  private get edge(): SwipeEdge {
    return swipeEdge(this.placement ?? 'end', isRtl(this))
  }

  /** The panel's size along the swipe, in pixels. */
  private get extent(): number {
    const box = this.panel?.getBoundingClientRect()
    return (swipeAxis(this.edge) === 'x' ? box?.width : box?.height) ?? 0
  }

  /** How far toward its edge the panel rests at its smallest snap point, in pixels, on a panel `size` long. */
  private floor(size: number): number {
    return snapTravel(size, parseSnapPoints(this.snapPoints)[0] ?? 1)
  }

  /* A list inside the panel, whose drag the panel takes once it hands it over. */
  protected readonly handOff = new DrawerHandOff(this, {
    edge: () => this.edge,
    rest: () => this.rest,
    scroller: () => this.partNamed('content'),
    surface: () => this.panel,
  })

  /* Dragged closed. The controller moves the panel and carries the release;
     what a release means here, a snap point or a close, is settled by
     `settleSwipe`, and the close is the same request as every other way out.
     A drag a list keeps leaves the panel where it rests. */
  protected readonly drags = new DragDismissController(this, {
    /* A drawer that refuses to close gives past its smallest snap point. */
    bounds: (size) => ({
      max: this.refusesDismissal ? this.floor(size) : Number.POSITIVE_INFINITY,
      min: 0,
    }),
    decide: ({ size, travel, velocity }) => {
      const shown = settleSwipe({
        points: parseSnapPoints(this.snapPoints),
        size,
        travel,
        velocity,
      })
      if (shown === 0) {
        return true
      }
      this.restAt(shown)
      return false
    },
    dismiss: () => !this.refusesDismissal && this.requestOpen(false),
    edge: () => (this.open && this.swipe ? this.edge : undefined),
    landed: () => {
      this.panel?.style.removeProperty('--drawer-drag-progress')
      if (!this.open) {
        this.finishClose()
      }
    },
    mark: (on) => this.toggleState('dragging', on),
    moved: (travel, size) => {
      const floor = this.floor(size)
      const progress = size > floor ? (travel - floor) / (size - floor) : 0
      this.panel?.style.setProperty(
        '--drawer-drag-progress',
        String(Math.round(Math.min(1, Math.max(0, progress)) * 1000) / 1000),
      )
    },
    rest: () => this.rest,
    /* Never on the scrim, which a press dismisses the drawer from. */
    start: (target, event) => {
      if (onScrim(target, this.panel, event)) {
        return false
      }
      this.handOff.begin(event)
      return startsSwipe(target, event.pointerType)
    },
    surface: () => this.panel,
    takes: (dx, dy) => this.handOff.takes(dx, dy),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--drawer-release-duration'),
        easing: style.getPropertyValue('--drawer-release-easing'),
      }
    },
  })

  /**
   * Writes how far the panel rests toward its edge, as the two properties the
   * styled tier translates it by. Nothing is written at rest.
   */
  private place(travel: number): void {
    const panel = this.panel
    if (!panel) {
      return
    }
    const { x, y } = edgeOffset(this.edge, travel)
    const px = (value: number): string => (value === 0 ? '' : `${Math.round(value)}px`)
    /* An empty value takes the property off, so nothing is written at rest. */
    panel.style.setProperty('--drawer-swipe-x', px(x))
    panel.style.setProperty('--drawer-swipe-y', px(y))
  }

  /**
   * Takes the closed panel out of the top layer and puts it back at rest.
   * After a drag closed it, this waits for its glide off the edge.
   */
  private finishClose(): void {
    this.rest = 0
    this.shown = 1
    this.place(0)
    this.markSnap()
    const panel = this.panel
    if (panel?.open) {
      panel.close()
    }
  }

  /**
   * The fraction of the panel on screen at the snap point it rests at, such as
   * `0.5`. It is `1`, the whole panel, while the drawer is closed or has no
   * `snap-points`.
   */
  get snap(): number {
    return this.open ? this.shown : 1
  }

  /**
   * Puts the panel at rest at a snap point, and says on the host, as
   * `:state(snapped)`, while that is short of the whole panel.
   */
  private restAt(shown: number): void {
    this.shown = shown
    this.rest = snapTravel(this.extent, shown)
    this.place(this.rest)
    this.markSnap()
  }

  /** Says whether the panel rests short of the whole, and nothing while closed. */
  private markSnap(): void {
    this.toggleState('snapped', this.open && this.shown < 1)
  }

  /**
   * Moves the open panel to rest at the snap point nearest `point`, a fraction
   * of the panel such as `1` for the whole of it.
   */
  snapTo(point: number): void {
    if (!this.open) {
      return
    }
    const points = parseSnapPoints(this.snapPoints)
    const at = nearest(points, point)
    if (at !== undefined) {
      this.restAt(at)
    }
  }

  /**
   * Focus moving to a control past the window's edge, in a panel resting short
   * of the whole: the panel opens to its largest snap point, so the control is
   * on screen. Focus on the panel itself moves nothing: a non-modal panel
   * with no control to focus takes focus as it opens, and a panel resting
   * short of the whole always reaches past the edge.
   */
  private readonly handleFocusIn = (event: FocusEvent): void => {
    const target = event.composedPath()[0]
    if (
      this.shown >= 1 ||
      !(target instanceof Element) ||
      target === this.panel ||
      typeof window === 'undefined'
    ) {
      return
    }
    if (beyondWindow(target.getBoundingClientRect(), window.innerWidth, window.innerHeight)) {
      this.snapTo(1)
    }
  }

  /** Opens the drawer. */
  show(): void {
    this.requestOpen(true)
  }

  /**
   * Requests that the drawer close, and takes what it closed with, the way
   * `Dialog.close(value)` does. A `helix-before-close` listener can refuse it,
   * and then the value is not kept.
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
   * Escape on a drawer that is not modal, in a browser without `closedby`.
   *
   * `show()` gives a `<dialog>` no close watcher, and `closedby="closerequest"`
   * is what asks for one. Where the browser does not know the attribute, the
   * key is read here, and comes through the same request.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      this.modal ||
      !this.open ||
      closedByKnown()
    ) {
      return
    }
    event.preventDefault()
    if (!this.refusesDismissal) {
      this.requestOpen(false)
    }
  }

  /* `Tab` from the last control goes to the first, and `Shift+Tab` from the
     first to the last, while a modal drawer is open. A native modal lets `Tab`
     past its last control out to the browser's own controls, which takes a
     keyboard reader out of the page; `Dialog` wraps the same way. */
  protected readonly scope = new FocusScopeController(this, {
    contain: () => this.open && this.modal,
    contents: () => [
      ...['header', '', 'footer'].flatMap(
        (name) =>
          this.renderRoot
            ?.querySelector<HTMLSlotElement>(name ? `slot[name="${name}"]` : 'slot:not([name])')
            ?.assignedElements({ flatten: true }) ?? [],
      ),
      /* And the close control the drawer draws itself, the one control the
         panel holds besides its slots. */
      ...[...(this.panel?.children ?? [])].filter((one) => one.localName === 'button'),
    ],
    surface: () => this.panel,
  })

  /** The panel, which is a real `<dialog>`. */
  private get panel(): HTMLDialogElement | null {
    return this.partNamed<HTMLDialogElement>('panel')
  }

  /**
   * Escape, routed through the request so a listener can refuse it.
   *
   * A native dialog closes itself on Escape, which would shut the drawer while
   * the consumer's state still said open: the bug that makes a modal impossible
   * to reopen. `Dialog` intercepts it for the same reason.
   */
  private readonly handleCancel = (event: Event): void => {
    event.preventDefault()
    if (!this.refusesDismissal) {
      this.requestOpen(false)
    }
  }

  /** A close that happened anyway is reflected back rather than argued with. */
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

  /**
   * A press on the backdrop, which lands on the dialog element itself.
   *
   * A native `<dialog>` does not close on that, and it is the gesture that most
   * obviously means close.
   *
   * **The target alone is not enough.** The panel is the `<dialog>`, and a
   * press in its own padding has the dialog as its target too, the same as a
   * press on the backdrop. So the point is compared against the panel's box,
   * as `Dialog` does.
   */
  private readonly handleBackdrop = (event: MouseEvent): void => {
    const panel = this.panel
    if (!panel || event.target !== panel || !this.modal) {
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
    if (this.refusesDismissal || this.closedBy === 'closerequest') {
      return
    }
    this.requestOpen(false)
  }

  /** Whether the `header` slot's heading is what currently names the panel. */
  private namedByHeader = false

  /**
   * Names the panel by its heading, where nothing else names it.
   *
   * An element reference, because the heading is in the light DOM and the
   * `<dialog>` is in this shadow root, which an IDREF cannot cross. `label` and
   * an `aria-labelledby` on the host come first. A browser without element
   * reflection keeps the fallback name.
   */
  private nameByHeader(): void {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot[name="header"]')
    const heading =
      this.label || this.hasAttribute('aria-labelledby')
        ? []
        : headingsIn(slot?.assignedElements({ flatten: true }) ?? [])
    this.namedByHeader = reflectElements(
      this.panel,
      'ariaLabelledByElements',
      heading,
      this.namedByHeader,
    )
  }

  /** Whether the body's words are what currently describe the panel. */
  private describedByBody = false

  /**
   * Describes the panel by the words at the start of its body, where nothing
   * else describes it, as `Dialog` does. An `aria-describedby` on the host
   * comes first.
   */
  private describeByBody(): void {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot:not([name])')
    const said = this.hasAttribute('aria-describedby') ? [] : wordsIn(slot)
    this.describedByBody = reflectElements(
      this.panel,
      'ariaDescribedByElements',
      said,
      this.describedByBody,
    )
  }

  /** Watches the content region and what is slotted into it for a change of size. */
  private contentSizes: ResizeObserver | undefined

  /**
   * Marks the content region with the drag's axis while it does not scroll
   * along it, and takes the mark off while it does.
   *
   * **The content region is a scroller, and a scroller's `touch-action` is its
   * own.** Left to the styled sheet's `pan-y`, a sheet's words handed every
   * downward drag to the browser, which canceled it: measured in Chromium on
   * November 19, 2026, a touch drag on the text of a bottom sheet ended in
   * `pointercancel` after two moves. Marked, a drag on words that do not
   * scroll moves the panel, and content that scrolls along the drag keeps its
   * scroll, as `startsSwipe` reads it.
   */
  private markContent(): void {
    const content = this.partNamed('content')
    if (!content) {
      return
    }
    const axis = this.open && this.swipe ? swipeAxis(this.edge) : undefined
    const scrolls =
      axis === 'x'
        ? content.scrollWidth > content.clientWidth
        : content.scrollHeight > content.clientHeight
    if (axis !== undefined && !scrolls) {
      content.setAttribute('data-drags', axis)
    } else {
      content.removeAttribute('data-drags')
    }
  }

  /** Watches the content region, and each element slotted into it, for a change of size. */
  private watchContent(): void {
    if (typeof ResizeObserver === 'undefined') {
      this.markContent()
      return
    }
    this.contentSizes ??= new ResizeObserver(() => this.markContent())
    this.contentSizes.disconnect()
    const content = this.partNamed('content')
    if (content) {
      this.contentSizes.observe(content)
    }
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot:not([name])')
    for (const one of slot?.assignedElements({ flatten: true }) ?? []) {
      this.contentSizes.observe(one)
    }
    this.markContent()
  }

  /** The body's slot changed: its description, and whether it scrolls. */
  private readonly handleBodyChange = (): void => {
    this.describeByBody()
    this.watchContent()
  }

  /** A `<form method="dialog">` slotted into the drawer closes it, as in `Dialog`. */
  private readonly handleSubmit = (event: SubmitEvent): void => {
    closeOnDialogSubmit(event, (value) => this.close(value))
  }

  /* On the host, which hears focus moving to slotted content and to the
     panel's own controls alike, and a submit from any slot. */
  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('focusin', this.handleFocusIn)
    this.addEventListener('submit', this.handleSubmit)
    /* Moved on the page, the body's slot does not change again, so the
       content is watched anew here. */
    if (this.hasUpdated) {
      this.watchContent()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('focusin', this.handleFocusIn)
    this.removeEventListener('submit', this.handleSubmit)
    this.contentSizes?.disconnect()
    this.contentSizes = undefined
    unlockScroll(this)
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.nameByHeader()
    this.describeByBody()
    /* Closed by a drag, the panel stays in the top layer, and at its snap
       point, until its glide off the edge lands: see `finishClose`. */
    if (changed.has('open') && !this.open && !this.drags.dragging) {
      this.finishClose()
    }
    if (this.open && this.modal) {
      lockScroll(this)
    } else {
      unlockScroll(this)
    }
    if (changed.has('open') || changed.has('swipe') || changed.has('placement')) {
      this.watchContent()
    }
    /* After render, and only on a difference: `showModal()` on an open dialog
       throws and `close()` on a shut one fires a second `close` event.
     *
     * `showModal` when modal and `show` when not, which is the whole of what
     * `modal` means: both put the panel in the top layer, and only the first
     * brings a backdrop, a focus trap and `inert` behind it. */
    const panel = this.panel
    if (!panel) {
      return
    }
    if (this.open && !panel.open) {
      /* Asked once the drawer first opens, as `Dialog` asks: a panel named by
         `fallback-label` alone is announced as "Drawer". */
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
      /* Before anything moves it, while the opener still holds focus. */
      const focusing = openingFocus()
      if (this.modal) {
        panel.showModal()
        /* A toast showing before it stays on top. See `keepAbove`. */
        raiseAbove()
      } else {
        panel.show()
      }
      /* `autofocus` on a slotted component, where the browser's own focusing
         steps skip it (see `autofocusTarget`), and else the control that closes
         the drawer, by the owner's decision of November 3, 2026: each engine
         chose its own first control, Chromium a slotted Close and WebKit the
         drawn one, and a drawer is a place a reader looks into and leaves. */
      void autofocusTarget(this).then((marked) => {
        if (!this.open) {
          return
        }
        const first = marked ?? (this.modal ? this.closer : null)
        if (first) {
          focusAs(first, focusing)
          return
        }
        /* **WebKit leaves focus on the `<dialog>`** where the first control is
           inside a component's shadow root, as Dialog says: its focusing steps
           do not count a host that delegates focus, where Chromium's do.
           Measured on a modal drawer with no `dismissible` and nothing marked,
           Chromium focused the first control and WebKit the panel, so the
           first control is focused here when the browser chose none. **A
           drawer that is not modal too**: `show()` runs the same focusing
           steps, and the conformance record had Chromium on the drawer's
           action and WebKit on its host. */
        const chose =
          this.matches(':focus-within') &&
          !(this.renderRoot instanceof ShadowRoot && this.renderRoot.activeElement === panel)
        const fallback = chose ? undefined : focusableElements(this)[0]
        if (fallback) {
          focusAs(fallback, focusing)
        } else {
          refocusWithin(this, focusing)
        }
      })
      /* At the smallest snap point, once the panel has a size to measure. */
      this.restAt(parseSnapPoints(this.snapPoints)[0] ?? 1)
    } else if (!this.open && panel.open && !this.drags.dragging) {
      panel.close()
    }
  }

  /**
   * The control that closes this drawer: a slotted one whose `command` closes
   * it, such as Close or Cancel, and else the close control `dismissible` draws.
   */
  private get closer(): HTMLElement | null {
    const closes = [
      ...this.querySelectorAll<HTMLElement>(
        '[command="--close"], [command="close"], [command="request-close"]',
      ),
    ].find((one) => {
      const target = one.getAttribute('commandfor')
      return target === null || target === this.id
    })
    /* The close control `drawDismiss` draws, the panel's one button of its own. */
    return closes ?? this.renderRoot.querySelector<HTMLElement>('dialog > button')
  }

  protected override render(): TemplateResult {
    /* No `role`, no `aria-modal`, no `inert`, no `tabindex`: a `<dialog>` opened
       with `showModal()` carries all four, and each hand-written version was a
       thing that could drift from what the element actually did. */
    /* **A non-modal panel asks for Escape.** `show()` gives a `<dialog>` no
       close watcher unless `closedby` says so, and a drawer that ignores Escape
       has no keyboard way out. `closerequest` is what `showModal()` gets by
       default, and its `cancel` comes back through `handleCancel` like the
       modal one's. */
    const closedBy = this.closedBy ?? (this.modal ? undefined : 'closerequest')
    return html`<dialog
      part="panel"
      closedby=${closedBy ?? nothing}
      aria-label=${this.label || this.fallbackLabel}
      @cancel=${this.handleCancel}
      @click=${this.handleBackdrop}
      @close=${this.handleClose}
      @keydown=${this.handleKeydown}
    >
      <div part="header"><slot name="header" @slotchange=${this.nameByHeader}></slot></div>
      <div part="content"><slot @slotchange=${this.handleBodyChange}></slot></div>
      <div part="footer"><slot name="footer"></slot></div>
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

  /**
   * The glyph on the close control, behind a seam: slot fallback, so a
   * consumer replaces it by slotting, and a method, so a tier above replaces it
   * by overriding. As `Dialog` draws it.
   */
  protected renderDismissIcon(): TemplateResult {
    return html`<slot name="dismiss-icon">
      ${drawDismissGlyph()}
    </slot>`
  }
}

/** Whether the browser knows `<dialog closedby>`, which a non-modal drawer's Escape rests on. */
const closedByKnown = (): boolean =>
  typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-drawer': HelixHeadlessDrawer
  }
}
