import { type CSSResultOrNative, LitElement, type PropertyValues, unsafeCSS } from 'lit'
import type { StaticValue } from 'lit/static-html.js'
import { auditClear, auditGlass } from '#audit-glass'
import { auditSeed } from '#audit-seed'
import { dropHeldPress } from '../utils/held-press/held-press.js'
import { measuring, reportRender } from '../utils/report-render/report-render.js'
import { noteVersion, reportUsage } from '../utils/report-usage/report-usage.js'
import { exposeStateIfAsked } from '../utils/state/state.js'
import { applyReactProperties, bindReactHandler, lookForReact } from './react-bridge.js'

/** The surfaces that hold text, which draw `material="clear"` as glass. */
const TEXT_SURFACES = new Set([
  'helix-canvas-node',
  'helix-card',
  'helix-command',
  'helix-dialog',
  'helix-drawer',
  'helix-menu',
  'helix-popover',
  'helix-tooltip',
])

/**
 * Applied to every Helix component's shadow root so component CSS can rely on
 * border-box on both sides of the shadow boundary. The light DOM gets the same
 * rule from `@fusion.dev/helix-styles/base.css`.
 */
const BOX_SIZING = '*,::before,::after{box-sizing:border-box}'

/**
 * Makes `hidden` work, which it does not otherwise.
 *
 * The UA stylesheet's `[hidden] { display: none }` is user-agent origin, so any
 * author declaration beats it, and a component whose `:host` sets a `display`
 * is doing exactly that. Fifty-seven components stayed visible while hidden,
 * `<helix-grid>`, `<helix-empty>` and `<helix-flex>` among them, because every
 * component that lays itself out has the same fault and nothing connects them.
 *
 * Here rather than in each sheet, for the reason `box-sizing` is here: it is a
 * fact about every component, and fifty-seven copies is fifty-seven chances to
 * forget the fifty-eighth.
 *
 * **The selector is (0,3,0) on purpose, and the obvious (0,2,0) is not enough.**
 * A bare `:host([hidden])` beats a bare `:host`, but it only ties with the
 * `:host([attr])` rules a component uses to set its own `display`, and those win
 * on source order because they are injected after this. Measured, elements
 * styled that way still rendered while hidden: `flex[inline]` at `inline-flex`,
 * `divider[orientation="vertical"]` at `inline-block`, `text[as]` at `block`.
 * The `:not()` lifts it a step and it wins from first position, so the rule can
 * stay prepended.
 *
 * **And the `:not()` is load-bearing beyond specificity.** `hidden="until-found"`
 * is how the platform lets find-in-page reveal collapsed content: the browser
 * removes the attribute when a match is inside. Hiding it with `display: none`
 * makes it unfindable, so the one form of `hidden` that is *meant* to be
 * searchable is the one form this must not touch.
 *
 * `!important` is deliberately not used. A component with a real reason to stay
 * laid out while hidden should be able to say so, and none of them can if this
 * is unanswerable.
 */
const HIDDEN = ":host([hidden]:not([hidden='until-found'])){display:none}"

/**
 * Stops a component animating its own arrival.
 *
 * A shadow root's stylesheets are adopted when the element upgrades, which is
 * after the element has already had a computed style. So the first resolution
 * that sees a component's own sheet is a *change*, from whatever the property's
 * initial value is to whatever the sheet says, and any `transition` the sheet
 * declares on that property runs against it. Nothing was interacted with and
 * nothing changed state: the component is animating the fact that its CSS
 * arrived.
 *
 * It shows wherever the initial value and the resting value differ visibly, and
 * `border-color` is the worst case, because its initial value is `currentColor`.
 * App Header reserves its border box and paints it `transparent` by default, so
 * on every load and every cross-document navigation it faded a one pixel
 * `currentColor` hairline out over `--helix-duration-normal`: near-black in
 * light mode, which reads as an intentional rule under the bar, and near-white
 * in dark mode, which reads as a bright sliver under the masthead. Measured on
 * the landing page with nothing touched and no pointer in the window, two
 * families ran five such transitions: App Header's bottom border and all four
 * of Card's.
 *
 * Here rather than in those two sheets, for the reason `box-sizing` and
 * `hidden` are here. It is a fact about every component that declares a
 * transition, the count of those grows, and a sheet cannot see the problem: the
 * rule that is wrong is the one that looks most ordinary.
 *
 * **`!important`, because specificity cannot be relied on.** A component's own
 * transition can be declared on `:host` (0,1,0) or on a part under a host
 * condition (0,3,0), and this rule has to beat both without knowing which. From
 * inside the shadow tree it is also the only weight that outranks a consumer's
 * document rule, which would otherwise re-introduce the flash from outside.
 *
 * The state is set a frame after the first update rather than in
 * `firstUpdated`, and that is the whole mechanism rather than a detail. Lit's
 * upgrade, render and `firstUpdated` all run in one microtask checkpoint, so a
 * flag set there lands in the same style resolution as the adopted sheets and
 * the transition runs anyway. A frame later, the resting value has already been
 * resolved with transitions off, so enabling them changes nothing and there is
 * nothing left to animate.
 *
 * **`:state()` and never an attribute.** The host is the element React owns, and
 * a definition that lands during module evaluation has a frame to spend before
 * React arrives, so an element writing `[data-settled]` onto its own host leaves
 * React hydrating a DOM that gained an attribute since the server wrote it.
 * Deferring a registration so the frame falls the other side of hydration is a
 * fix for the timing rather than for the cause, which is that a component's
 * private bookkeeping was being kept somewhere React reconciles.
 *
 * A custom state is not in the DOM. It carries the fact to this stylesheet and
 * nothing to the markup, so a server's output and a hydrated client's agree by
 * construction. Pagination reached the same conclusion for `:state(empty)` and
 * says so in its own sheet.
 */
const SETTLED =
  ':host(:not(:state(settled))),:host(:not(:state(settled))) *{transition:none!important}'

/**
 * The rules above as one sheet, prepended to the styles of every component
 * that names no mark rules.
 *
 * **Plain strings joined into one sheet.** Written as six `css` blocks, each
 * shipped its indentation and became a constructed sheet of its own: six
 * adopted sheets in every shadow root for six declarations, and 181 bytes
 * gzip more in Format Date under Rollup. A component with `markRules` gets
 * the same sheet with its rules between `HIDDEN` and `SETTLED`, which is
 * where all four sat when every component carried them, so the cascade is the
 * same.
 */
const BASE = unsafeCSS(BOX_SIZING + HIDDEN + SETTLED)

/* Held here rather than on the element, so a script holding the element
   cannot reach them. */
const attached = new WeakMap<HelixElement, ElementInternals>()

/**
 * @internal The `ElementInternals` an element attached: the role, the name,
 * the states and the form value it sets without touching the DOM.
 *
 * **Off the element, as the platform means them to be.** `attachInternals`
 * throws on a second call so that only the element holds its internals. Kept
 * on the element as a property, `protected` in the types and a plain field at
 * run time, any script could call `element.internals.setFormValue()` or set
 * its role. The headless and styled tiers subclass this class from other
 * packages, so no member is private to every class that needs them; a
 * module-scoped map takes them off the element's surface, and this is how a
 * subclass reaches its own.
 *
 * Available during server rendering. Lit's shim implements `attachInternals`,
 * so nothing here needs a guard.
 */
export const internalsOf = (element: HelixElement): ElementInternals =>
  attached.get(element) as ElementInternals

/** Each class's lower-case spellings, and the attribute each one stands for. */
const LOWERED = new WeakMap<object, Map<string, string>>()

/**
 * @summary Base class every Helix element extends.
 *
 * @description
 * Handles only what every component needs: it sets `box-sizing` inside the
 * shadow root, so component CSS can rely on border-box on both sides of the
 * boundary.
 *
 * There is no `emit(name, detail)` helper. The manifest analyzer cannot name an
 * event dispatched through a generic helper, so components dispatch the
 * concrete event classes from `events.ts`, which the analyzer and TypeScript
 * can both read.
 *
 * @since 0.1.0
 * @status experimental
 * @documentation https://fusion.dev/design/docs/tiers
 *
 * @cssstate settled - Set one frame after the first render. Transitions wait for it, so an element does not animate its own arrival.
 */
export class HelixElement extends LitElement {
  /**
   * The prefix this tier registers its elements under.
   *
   * **A component that renders another renders its own tier's version of it**,
   * so `helix-headless-pagination-size` composes `helix-headless-select` and
   * `helix-pagination-size` composes `helix-select`. One template says
   * `${this.tag('select')}` and each tier answers with its own name.
   *
   * **The public tag may not be the composed one, in either tier.** Using it
   * costs three things: the name means two different things depending on what a
   * consumer imported, the headless tier composes an element it does not ship,
   * and the composition cannot be tested there at all, because there is no
   * `helix-select` on that tier to test it against.
   *
   * **A prefix rather than an override per composition**, which was the first
   * plan and does not compile. An override re-renders the fragment from the
   * subclass, and the fragment reads members the base keeps private:
   * `PaginationSize` alone would have had to widen `options`, `current` and
   * `handleChange` to `protected` so a subclass could say the same thing again.
   * Sixteen families of that is a lot of encapsulation spent on saying one
   * word differently.
   */
  static tier = 'helix-headless-'

  /**
   * One composed tag, as a static value a template can interpolate.
   *
   * What `unsafeStatic` returns, safe by construction: the name is a literal in
   * our own source and the prefix is one of two strings this class defines.
   * Called per render and not cached, which costs nothing, because
   * `static-html` keys its template cache on the joined string rather than on
   * the object.
   *
   * **Written out rather than imported, for every element that never renders
   * one.** `lit/static-html.js` declares no side effects, so importing
   * `unsafeStatic` alone kept the module's three `withStatic` calls in every
   * bundle: about 210 bytes gzipped on each of the families that compose no
   * tag, Divider and Badge among them. The value is lit's cross-copy protocol,
   * keyed by `Symbol.for('')` so that two copies of lit on a page read each
   * other's, and a spec holds it equal to `unsafeStatic`'s.
   */
  protected tag(name: string): StaticValue {
    return {
      _$litStatic$: `${(this.constructor as typeof HelixElement).tier}${name}`,
      r: Symbol.for(''),
    } as unknown as StaticValue
  }

  /**
   * One of this element's own parts, by name, or null where it is not rendered.
   *
   * Not `part`, which every element already has: `Element.part` is the
   * `DOMTokenList` of the names the element itself carries, and a method under
   * that name is a type error on every subclass.
   *
   * **One guard for every lookup.** Lit's server shim has no `querySelector`
   * on the render root, so a lookup reached during a server render, from a
   * getter a template reads or from `willUpdate`, throws there and nowhere
   * else. Four spellings of the same guard had grown across the library, and
   * a fifth site with none. Null on the server, which is what the rest of the
   * code already treats a part that has not rendered as.
   *
   * **`~=` and not `=`.** A part drawn in a state carries a second name while
   * the state holds, `part="page page-current"`, and an exact match stops
   * finding it for exactly as long as it is the one that matters.
   *
   * `helix component`'s `selectors` reads these calls the way it reads a
   * `querySelector('[part="x"]')`, so a name nothing renders is a finding
   * rather than a null an optional chain swallows.
   */
  protected partNamed<T extends Element = HTMLElement>(name: string): T | null {
    const root = this.renderRoot as { querySelector?: (selectors: string) => T | null } | undefined
    return typeof root?.querySelector === 'function'
      ? root.querySelector(`[part~="${name}"]`)
      : null
  }

  /**
   * Records a boolean fact about this element as a custom state.
   *
   * **The host belongs to whoever rendered it, and a component's own
   * bookkeeping may not be kept there.** An attribute written on the first
   * update is markup a consumer's server never sent, so a React consumer
   * hydrates a DOM that has gained attributes since and reports a mismatch it
   * will not patch up. A custom state is not in the DOM at all: it carries the
   * fact to a stylesheet through `:state()` and leaves the markup alone, so the
   * server's output and the client's agree by construction.
   *
   * `SETTLED` carries the long version of that argument; `checked`, `open`,
   * `invalid` and `has-label` are recorded the same way, each of them a state a
   * `default-*` attribute resolves before React reaches the node.
   *
   * **Deferring the definitions is not a fix and could not be.** Importing them
   * from an effect so the upgrades fall the other side of hydration works only
   * while hydration is one pass: anything that splits it, a streamed segment or
   * a suspended boundary, puts an upgrade back inside the window. Timing cannot
   * be the guarantee when the fact is kept somewhere React reconciles.
   *
   * Feature-tested rather than assumed, the way `hostAria` tests element
   * references. An engine without `CustomStateSet` records nothing and keeps
   * whatever the resting rule draws, which is the safe direction to fail.
   *
   * **The engines the test is for are browsers**: Safari below 17.4 and Firefox
   * below 126, where the write is a `TypeError`, so a component bypassing this
   * fails to render rather than rendering without whatever the state draws.
   * Lit's server shim sets `states`, so the guard passes there and records a
   * state nothing reads, which is harmless.
   */
  protected toggleState(name: string, on: boolean): void {
    const internals = internalsOf(this)
    /* Chromium styles the whole shadow tree again for an `add`, a state the
       element already has included: 67 milliseconds on each update of a Code
       Block with 10,000 lines.

       **Only an `add` is skipped.** WebKit's `has` answers false for a state
       the element holds once memory has been collected, so a removal that
       asked first would leave the state on. */
    if ('states' in internals && !(on && internals.states.has(name))) {
      internals.states[on ? 'add' : 'delete'](name)
    }
  }

  /**
   * Resolves a frame after the first update, when transitions are switched on.
   *
   * **Named `whenSettled` because `settled` is taken four times over**, by
   * Image, Splitter and both color controls, none of them about transitions. A
   * base class takes the name every subclass then cannot use.
   *
   * **The state it reports cannot be watched, which is why this exists.** A
   * custom state is deliberately not in the DOM, so there is no
   * `MutationObserver` equivalent for `ElementInternals.states`. Await this
   * instead.
   *
   * Separate from `updateComplete`, which resolves in the microtask checkpoint
   * the suppression is still active in.
   *
   * It never resolves where `requestAnimationFrame` never fires, which is a
   * server, a hidden tab, and happy-dom. Callers that must not hang there race
   * it against a timeout, as the happy-dom harness's `readyToMove` does. The
   * browser harness's awaits it alone: a browser always runs the frame, and a
   * timer beside it was a bet on how long one takes, which a busy run lost.
   */
  readonly whenSettled: Promise<void>

  /** Resolves `whenSettled`, once, from the frame that records the state. */
  private resolveSettled: () => void = () => {}

  constructor() {
    super()
    attached.set(this, this.attachInternals())
    this.whenSettled = new Promise<void>((resolve) => {
      this.resolveSettled = resolve
    })
  }

  /** Whether the shadow root was a server's, parsed from declarative shadow DOM. */
  private fromServer = false

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    this.fromServer = this.shadowRoot !== null
    const root = super.createRenderRoot()
    this.shadowRoot?.addEventListener('keydown', dropHeldPress, true)
    return root
  }

  /**
   * Whether this update is hydrating a server's markup, and so has to render
   * exactly what the server rendered.
   *
   * **Lit hydrates by assuming the markup already shows the first render.** A
   * value that differs is recorded and never written, so the page keeps the
   * server's, and a template that differs throws. The server has no children,
   * so anything a component reads from its children waits for the update after
   * hydration, which `finishHydration` asks for. Without a server's markup the
   * first render reads them and there is one render.
   */
  protected get hydrating(): boolean {
    return this.fromServer && !this.hasUpdated
  }

  /**
   * Whether this element hydrated a server's markup rather than rendering its own.
   *
   * For what happened before hydration and cannot be heard after it: an image
   * the parser fetched fires `load` or `error` before any listener exists, so a
   * component asks the image instead, once, when this is true.
   */
  protected get serverRendered(): boolean {
    return this.fromServer
  }

  /**
   * Asks for the update a hydration put off, so the reads it skipped happen.
   *
   * Called from `firstUpdated`, the end of the hydrating update. The render it
   * schedules can only follow that one, which is the exception Lit's
   * change-in-update warning names, and it happens only on a page a server
   * rendered.
   */
  protected finishHydration(): void {
    if (this.fromServer) {
      this.requestUpdate()
    }
  }

  /**
   * Whether this render can know the children.
   *
   * A server cannot: its element shim carries attributes and no tree, so
   * `children` is undefined there. A render hydrating what a server sent must
   * not, because it has to be the server's render. Anywhere else it can. A
   * component whose render depends on its children reads them through
   * `knownChildren`, and treats "not known" as its own answer rather than as
   * "none": a list that renders its empty state because nobody has looked yet is
   * the one thing an empty state must never do.
   */
  protected get childrenKnown(): boolean {
    return this.children !== undefined && !this.hydrating
  }

  /** The children a render may read: all of them where they are known, and none otherwise. */
  protected get knownChildren(): Element[] {
    return this.childrenKnown ? [...this.children] : []
  }

  /**
   * Whether this element's slots route by name although it asked to assign them
   * by hand.
   *
   * **A declarative shadow root is always the by-name kind.** HTML has no way to
   * ask for manual assignment, so a component that assigns by hand and hydrates
   * a server's root gets one where `slot.assign()` does nothing, and its
   * children land wherever their `slot` attribute sends them. The way through is
   * to write that attribute, which is what `route` does. Only there: on a root
   * this element made, assignment stays manual and the consumer's markup is
   * never touched, which is what a React consumer's hydration requires.
   */
  protected get assignsByName(): boolean {
    const asked = (this.constructor as typeof HelixElement).shadowRootOptions.slotAssignment
    return (
      asked === 'manual' &&
      typeof ShadowRoot !== 'undefined' &&
      this.renderRoot instanceof ShadowRoot &&
      this.renderRoot.slotAssignment !== 'manual'
    )
  }

  /**
   * Sends a child to a slot by name, on a root that routes by name.
   *
   * `undefined` is the default slot. Written only when it differs, so routing
   * the same child again on every update writes nothing.
   */
  protected route(child: Element, name: string | undefined): void {
    if (name === undefined) {
      child.removeAttribute('slot')
    } else if (child.getAttribute('slot') !== name) {
      child.setAttribute('slot', name)
    }
  }

  /**
   * Dispatches an event, after binding the React handler for it, if there is
   * one.
   *
   * Every event this library sends passes through here, the concrete classes in
   * `events.ts` and the relayed native ones alike, and `requestChange`
   * dispatches through the host as well. One override therefore covers all
   * ninety-seven of them, which is the reason it is here rather than at each
   * dispatch. See `bindReactHandler`.
   *
   * @internal
   */
  override dispatchEvent(event: Event): boolean {
    bindReactHandler(this, event)
    return super.dispatchEvent(event)
  }

  /**
   * Stops an inner control's own announcement at this element's boundary.
   *
   * **A composed control is one control to a consumer, and the natives had no
   * equivalent of the stop the prefixed events already get.** `<helix-select>`
   * renders a `<helix-listbox>`, and both announce: the listbox dispatches
   * `input` and `change` from its own host, `input` is composed by
   * specification, and a consumer listening on the select therefore heard one
   * choice twice. Measured before this existed, on the styled tier, one choice
   * on the inner listbox: select `input` twice and `change` three times,
   * combobox, date input, time input and color input twice each. `Command` was
   * the only one that was right, because it happened to reach for
   * `stopImmediatePropagation` for a different reason.
   *
   * Bound on the child in the parent's template, so it runs while the event is
   * still at the child and before it can cross. The guard is for the case where
   * a component binds this on itself: an element must never stop its own
   * announcement, which is the one it exists to make.
   *
   * This is the same job the `helix-before-*` handlers do with their own
   * `stopPropagation`, and it is separate rather than folded into them because
   * a consumer may legitimately refuse a request without the notification ever
   * happening: the two travel at different times and one can be absent.
   */
  protected readonly stopInner = (event: Event): void => {
    if (event.target !== this) {
      event.stopPropagation()
    }
  }

  /**
   * Re-emits a native event from the host, under its own name.
   *
   * A native event fired by an inner `<input>` or `<textarea>` is not composed,
   * so it stops at the shadow boundary and a consumer listening on
   * `<helix-input>` hears nothing. Re-dispatching it from the host is what
   * makes the component behave like the control it wraps.
   *
   * The relayed event keeps the native name deliberately. `change` is `change`,
   * which is what a consumer already knows to listen for, and it is what
   * reaches React: its synthetic system claims `onChange` and wires it to that
   * name, so a prefixed one would never arrive.
   *
   * `composed` is not forced. It defaults to the original event's own value, so
   * a relayed `change` stops at the next shadow boundary exactly as a native
   * one would. Pass it explicitly only where escaping is the intent, and say so
   * where you do.
   */
  protected relayNativeEvent(event: Event, init?: EventInit): void {
    this.dispatchEvent(
      new Event(event.type, {
        bubbles: event.bubbles,
        cancelable: event.cancelable,
        composed: event.composed,
        ...init,
      }),
    )
  }

  /**
   * The rules from `mark-rules.ts` for the marks this element writes in its
   * own shadow root: `data-scroller`, `data-virtual`, `data-spoken`,
   * `data-mirror` and `data-touches`.
   *
   * A component that writes a mark names its rule here, and a subclass
   * inherits the list. One that writes none takes only the three rules every
   * shadow root gets, which is what keeps the other four out of a Button.
   */
  protected static markRules: readonly string[] = []

  /**
   * Each attribute Lit observes, and each camelCase property's name in lower
   * case.
   *
   * React writes an attribute for a prop on an element that is not defined yet,
   * and on a server, and HTML lowers its name. So `defaultPosition={16}` arrives
   * as `defaultposition`, which names no property Lit knows, and the value was
   * dropped with no error. `attributeChangedCallback` reads the lowered name as
   * the property's own attribute, so either spelling works in either order.
   */
  static override get observedAttributes(): string[] {
    // biome-ignore lint/complexity/noThisInStatic: Lit finalizes the class it is asked on, so this has to be the class being defined, where the class name would read the base's
    const attributes = super.observedAttributes
    const lowered = new Map<string, string>()
    // biome-ignore lint/complexity/noThisInStatic: Lit finalizes the class it is asked on, so this has to be the class being defined, where the class name would read the base's
    for (const [name, options] of this.elementProperties) {
      const attribute = options.attribute
      if (typeof name === 'string' && typeof attribute === 'string') {
        const spelled = name.toLowerCase()
        if (spelled !== attribute && !attributes.includes(spelled)) {
          lowered.set(spelled, attribute)
        }
      }
    }
    // biome-ignore lint/complexity/noThisInStatic: Lit finalizes the class it is asked on, so this has to be the class being defined, where the class name would read the base's
    LOWERED.set(this, lowered)
    return [...attributes, ...lowered.keys()]
  }

  /** @internal Called by the browser when an observed attribute changes. */
  override attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    super.attributeChangedCallback(LOWERED.get(this.constructor)?.get(name) ?? name, old, value)
  }

  /**
   * Prepends the shadow-root reset to every subclass's styles, so no component
   * has to remember to include it, with the rules for the marks it writes.
   */
  protected static override finalizeStyles(
    styles?: CSSResultOrNative | CSSResultOrNative[],
  ): CSSResultOrNative[] {
    // biome-ignore lint/complexity/noThisInStatic: Lit finalizes each class with that class as this, so a subclass's own list is read, where the class name would read the base's empty one
    const marks = this.markRules
    return [
      marks.length === 0 ? BASE : unsafeCSS(BOX_SIZING + HIDDEN + marks.join('') + SETTLED),
      ...LitElement.finalizeStyles(styles),
    ]
  }

  /**
   * The first update, timed where a page asked to measure what the components
   * cost, and a property read where it did not: see `reportRender`.
   */
  protected override performUpdate(): void {
    if (this.hasUpdated || !measuring()) {
      super.performUpdate()
      return
    }
    const start = performance.now()
    super.performUpdate()
    if (this.hasUpdated) {
      reportRender(this, start, performance.now() - start)
    }
  }

  /**
   * Whether the first update found React's props, where it looked before the
   * render. See `willUpdate`.
   */
  private reactApplied: boolean | undefined

  /**
   * **The first look for React's props, and the one that costs nothing.** It
   * succeeds whenever the definition landed after React hydrated, which is the
   * ordering a deferred or lazily imported element has: the bag is already on
   * the node, so the value is in the first render.
   *
   * **Before the render, because `firstUpdated` is too late.** A value
   * assigned there schedules a second update as the first one finishes, which
   * Lit's development build reports as `change-in-update`: Command's
   * `filterMatch` did in a desktop app until October 14, 2026. A hydrating
   * render has to be the server's, so that element looks in `firstUpdated`,
   * where `finishHydration` asks for the update after it anyway.
   */
  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* **Clear is for controls; a text surface draws glass.** Clear's ground
       is the thinnest there is, and words on it over a bright picture lost
       their contrast, so a surface that holds text takes glass in its place
       and a development build says so (the owner, December 9, 2026). */
    const surface = this as HelixElement & { material?: string }
    if (surface.material === 'clear' && TEXT_SURFACES.has(this.localName)) {
      surface.material = 'glass'
      auditClear(this.localName)
    }
    if (!this.hasUpdated && !this.hydrating) {
      this.reactApplied = applyReactProperties(this)
    }
  }

  /**
   * Marks the component's first style resolution as done, so `SETTLED` stops
   * suppressing transitions.
   *
   * A frame later, not now: see `SETTLED` for why `firstUpdated` itself is too
   * early. SSR never calls this, which is correct, because the state describes
   * something that happened in a browser and the server has no frame to wait
   * for.
   */
  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    /* Counted where a page asked to count, and a null check where it did not:
       see `reportUsage`. */
    reportUsage(this)
    auditGlass()
    auditSeed()
    /* Made in `willUpdate`, unless the render was hydrating a server's or a
       subclass skipped `super.willUpdate`. See `applyReactProperties`. */
    const applied = this.reactApplied ?? applyReactProperties(this)
    requestAnimationFrame(() => {
      /* Through `toggleState`, which carries the feature test. A component that
         cannot record the state keeps its transitions suppressed, which is the
         safe direction to fail: nothing animates that should not. */
      this.toggleState('settled', true)
      this.resolveSettled()
      /* **The other ordering, and the one this keeps looking for.** See
         `lookForReact`. */
      lookForReact(this, applied)
    })
  }
}

/**
 * Writes to a child element once it has hydrated, or now where it is not
 * hydrating.
 *
 * **For a parent that sets state on the elements it holds.** On a page a server
 * rendered, the parent's `updated` can run before a child's own first update,
 * and a property written then is in the child's hydrating render, which has to
 * be the server's: a mark the markup never showed, and Lit throws. Waiting for
 * that render lets it match and the write land in the one after. Anywhere else
 * the write is immediate, so a client's first render already has it.
 */
export const whenHydrated = (element: Element, write: () => void): void => {
  const child = element as unknown as { hydrating?: boolean; updateComplete?: Promise<unknown> }
  if (child.hydrating === true && child.updateComplete) {
    void child.updateComplete.then(write)
  } else {
    write()
  }
}

/* This copy of Helix says which release it is, once, as it loads: see
   `noteVersion`. And where a tool asked before the page loaded, it puts its
   state capture where that tool finds it: see `STATE_SLOT`. */
noteVersion()
exposeStateIfAsked()
