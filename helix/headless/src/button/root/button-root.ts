import {
  AriaForwardController,
  customElement,
  defaultButton,
  drawStatus,
  elementById,
  HelixFallbackCommandEvent,
  HelixFormElementBase,
  internalsOf,
  ListedController,
  pressType,
  type RecentPress,
  StatusController,
  submitsOnEnter,
  supportsInvokers,
  WordsDirectionController,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { HelixPressEvent } from '../events/index.js'
import { submitAs } from '../submitter.js'

/**
 * Calls `then` once `click` has finished dispatching, where a native button
 * acts: after the page's listeners, so a `preventDefault()` in one of them is
 * read.
 *
 * **From a listener at the far end of the click's path.** It runs after the
 * page's own listeners there, and inside the dispatch, so a script's `click()`
 * has acted by the time it returns, as a native button's has. A microtask is
 * too early: for a person's press, the browser runs microtasks between one
 * listener and the next. A click stopped on its way never reaches the end of
 * its path, and a native button still acts on it, so it is acted on a task
 * later.
 */
const afterDispatch = (click: Event, then: () => void): void => {
  const end = click.composedPath().at(-1)
  const reached = (event: Event): void => {
    if (event === click) {
      finish()
    }
  }
  const timer = setTimeout(() => finish())
  const finish = (): void => {
    clearTimeout(timer)
    end?.removeEventListener(click.type, reached)
    then()
  }
  end?.addEventListener(click.type, reached)
}

/**
 * @summary Triggers an action or submits a form.
 *
 * @description
 * Renders a real `<button>`, so activation, focus, and other browser behavior
 * come from the platform.
 *
 * `delegatesFocus` moves focus to the inner control. It is serialized into the
 * server markup, so the button is reachable by keyboard before any JavaScript
 * loads.
 *
 * The inner control is always `type="button"`, because a
 * `<button type="submit">` inside a shadow root cannot submit a form outside
 * it. To submit, the button puts a hidden native submit button carrying its
 * `name`, `value` and `form*` overrides into the form, calls
 * `requestSubmit()` with it, which runs validation, unlike `submit()`, and
 * takes it out again, as Shoelace and Web Awesome do. A `submit` listener
 * reads that button as `event.submitter`, so `event.submitter.value` and
 * `new FormData(form, event.submitter)` tell two submit buttons apart.
 *
 * As the first submit button in its form, it is the form's default button:
 * Enter in a text field of the form presses it, as it presses a native one.
 *
 * A press acts once its `click` has reached your listeners, as a native
 * button's does, so `preventDefault()` in a `click` listener cancels it: the
 * form is not submitted or reset, and no command is sent.
 *
 * Set `focusable-when-disabled` on a disabled button whose reason a Tooltip
 * gives. It stays in the tab order and takes hover, so the tooltip opens, and
 * it refuses every press.
 *
 * Every press that acts sends `helix-press` with what pressed it in
 * `detail.pointerType`: `mouse`, `pen`, `touch`, `keyboard`, or `virtual` for
 * a screen reader's press or a script's `click()`, as React Aria's `onPress`
 * does. It is sent once the press has done its own work, after `click` has
 * reached your listeners, and never for a disabled or pending button or a
 * canceled press.
 *
 * **Keyboard.** Enter and Space press the button, as on a native one. A key held
 * down presses once: the presses a browser sends while Enter is held are
 * ignored, and so is an Enter or Space already down when focus arrives.
 *
 * @since 0.1.0
 * @status stable
 * @category actions
 * @use An action on the page or a form's submit, such as Save, Delete, or Open settings.
 * @instead icon-button - An action shown as an icon alone, such as Settings in a toolbar.
 * @instead copy-button - A value you copy to the clipboard, such as an install command.
 * @anatomy button
 * @anatomy text
 * @practice {as-link} Draw a link that looks like a button on your own anchor, with the base layer's recipe. - Button never renders an anchor, because a router renders its own to intercept a click.
 * @practice {pending} Set `pending` while the action a press started is still running. - The button keeps focus and refuses presses, and a screen reader on it hears `pending-label`.
 * @practice Set `bleed` on an `emphasis="ghost"` button that starts a line on the content keyline. - Its words then sit on the keyline, and its hover fill hangs 12px before it as a selected row's fill does.
 * @documentation https://fusion.dev/design/components/button
 *
 * @slot - The button's label.
 * @slot end - Content after the label.
 * @slot start - Content before the label, usually an icon.
 *
 * @event {HelixPressEvent} helix-press - Fired when a press acts, with `detail.pointerType` saying what pressed the button.
 *
 * @csspart button - The inner control.
 * @csspart live - The live region that says `pending-label` when the button becomes pending under focus. It is rendered from the first time the button is pending, and the styled button clips it out of view.
 * @csspart spinner - The ring a pending button turns, an empty element the styled button draws over the words. It is rendered only while the button is pending.
 * @csspart text - The button's words, which the styled button trims to their capitals and baseline so the letters sit at the middle in any font.
 *
 * @cssstate pending - The button is pending: `pending` is set.
 * @cssstate pressed - A Button Group in a selection mode has this button pressed.
 *
 * @interactive button
 */
@customElement('helix-headless-button')
export class HelixHeadlessButton extends HelixFormElementBase {
  /** Keeps `dir="auto"` off a slot another slot is passed into, which crashes Chrome 160. */
  protected readonly wordsDirection = new WordsDirectionController(this)

  /** On the page's list of controls, where a command palette and a shortcut overlay find it. */
  protected readonly listed = new ListedController(
    this,
    'press',
    () => internalsOf(this)?.ariaKeyShortcuts,
  )

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-button': { pendingLabel: 'Wird geladen' } })`.
   */
  static words = 'helix-button'

  /* A consumer's `aria-describedby` names ids in their tree and this control is
     in a shadow root, so the reference has to be carried down as an element
     rather than copied as an id. See the controller: measured, the host held
     the description and the accessibility tree exposed the inner control
     without it. */
  protected readonly aria = new AriaForwardController(this, {
    label: () => this.forwardsLabel,
    target: () => this.partNamed('button'),
    unnamed: 'button',
  })

  /**
   * @internal Whether a host `aria-label` names the inner button. A subclass
   * that writes the name itself, as `CopyButton` does while it confirms a
   * copy, says no.
   */
  protected get forwardsLabel(): boolean {
    return true
  }

  /**
   * What to send when the button is activated, and what to send it to.
   *
   * The platform's invoker attributes, forwarded onto the inner `<button>`
   * rather than left on the host: only a real button is recognized as an
   * invoker, so `commandfor` written on a custom element resolves nothing and
   * the trigger silently does nothing at all. A wrapper has to hand them down,
   * the same way `label` becomes `aria-label` in there.
   *
   * ```html
   * <helix-headless-button commandfor="confirm" command="--show">Delete…</helix-headless-button>
   * ```
   *
   * `commandFor` spells its attribute out, because Lit lowercases a property
   * name to derive one rather than dash-casing it, and what a consumer writes
   * is the platform's `commandfor`.
   *
   * @reference https://html.spec.whatwg.org/multipage/form-elements.html#attr-button-command Invoker Commands
   */
  @property()
  command = ''

  /**
   * The id of the element the command is sent to.
   *
   * @reference https://html.spec.whatwg.org/multipage/form-elements.html#attr-button-commandfor Invoker Commands
   */
  @property({ attribute: 'commandfor' })
  commandFor = ''

  /**
   * Whether this button is a disclosure trigger, and whether its panel is open.
   *
   * **Set by whatever owns the panel, and a property rather than an attribute
   * for the reason `Menu` already states about its items**: an attribute
   * written onto a consumer's element after it upgrades is a hydration mismatch
   * waiting to happen. First measured on 28 Aug 2026, on 19.2.8, server markup
   * hydrated with the definitions loaded either side of `hydrateRoot`:
   * `Megamenu` and `SpeedDial` wrote `aria-expanded` onto the slotted trigger
   * and React reported "some attributes of the server rendered HTML didn't
   * match the client properties. This won't be patched up" in both orders;
   * `Popover` and `Menu`, which write nothing, were clean in both. Measured
   * again against React 19.3.1 on October 25, 2026: an element writing the
   * attribute before hydration still mismatches in both orders, and with a
   * Helix trigger all four families are clean in both.
   *
   * **A property crosses that gap because React never looks at one.** It diffs
   * the attributes it rendered, and this one is `attribute: false`, so the state
   * travels to the inner `<button>` and lands inside a shadow root React does
   * not own and cannot compare. The consumer's own element is left exactly as
   * they served it and the reader is still told what the control does.
   *
   * `undefined` renders nothing at all, so a button that is not a trigger
   * carries no `aria-expanded`: the resting state is the attribute's absence,
   * which is the rule every reflected property here follows.
   *
   * A consumer who wants to say this statically writes `aria-expanded` on the
   * host instead, which `AriaForwardController` carries to the same place.
   */
  @property({ attribute: false })
  expanded?: boolean

  /**
   * @internal Whether the button holds its group's tab stop.
   *
   * A toolbar keeps one tab stop across its children, and the obvious way to do
   * that is to write `tabindex` onto each of them. That is a change to markup
   * the consumer rendered, so a React consumer's hydration reports it and does
   * not patch it up. A parent sets this property instead, which writes nothing,
   * and the stop lands on the inner control inside the shadow root.
   *
   * No attribute, because it is coordination between elements rather than
   * anything a consumer sets.
   */
  @property({ attribute: false })
  focusable = true

  /**
   * Whether a disabled button stays in the tab order, so a tooltip around it
   * can say why it is disabled.
   *
   * Set it on a button whose reason a Tooltip gives, such as a Save with no
   * changes to save. While the button is disabled, it keeps focus and takes
   * hover, and it refuses every press: a click, Enter and Space, and Enter in
   * a field of its form. The click does not reach your listeners, and a submit
   * button submits nothing. The inner control carries `aria-disabled` in place
   * of the native `disabled`, so a screen reader still says it is unavailable.
   * The styled button keeps the disabled look. A button disabled while it has
   * focus keeps it.
   *
   * Leave it unset on a button with no reason to give. A plain disabled button
   * leaves the tab order, as a native one does, and a keyboard reader skips a
   * stop that does nothing. Set `pending` for the wait after a press.
   */
  @property({ attribute: 'focusable-when-disabled', type: Boolean })
  focusableWhenDisabled = false

  /**
   * @internal Whether the button is disabled and kept in the tab order by
   * `focusableWhenDisabled`, so the inner control takes `aria-disabled` and
   * refuses presses itself.
   */
  protected get heldDisabled(): boolean {
    return this.isDisabled && this.focusableWhenDisabled
  }

  /**
   * @internal Whether the inner control refuses a press it still receives:
   * the button is pending, or disabled and kept in the tab order. A subclass
   * that draws its own control, as `CopyButton` does, binds to it.
   */
  protected get refusesPress(): boolean {
    return this.pending || this.heldDisabled
  }

  /**
   * Where this button's submission goes, overriding the form's own.
   *
   * **The five `form*` overrides ride on a native submit button that stands in
   * for this one**, because `requestSubmit(submitter)` refuses the inner
   * `<button>` twice over: it is `type="button"`, and it sits in this shadow
   * root, so its form owner is not the consumer's form. The stand-in is a
   * hidden `<button type="submit">` in the form for the one synchronous call,
   * so the platform applies the overrides to that submission alone and leaves
   * the form as it was. See `submitAs`.
   */
  @property({ attribute: 'formaction' })
  formAction = ''

  /**
   * How the submission is encoded, overriding the form's own.
   */
  @property({ attribute: 'formenctype' })
  formEnctype = ''

  /**
   * Which HTTP method the submission uses, overriding the form's own.
   */
  @property({ attribute: 'formmethod' })
  formMethod = ''

  /**
   * Whether this submission skips the form's validation.
   */
  @property({ attribute: 'formnovalidate', type: Boolean })
  formNoValidate = false

  /**
   * Which browsing context the response lands in, overriding the form's own.
   */
  @property({ attribute: 'formtarget' })
  formTarget = ''

  /**
   * The button's name, read by screen readers, for a button whose content is
   * not text.
   *
   * Lives here rather than only on `IconButton` so the two share one render.
   * An icon-only button without it is a control a screen reader announces as
   * "button" and nothing else.
   *
   * Undefaulted, so a subclass's own default, such as Copy Button's `Copy`, is
   * the first value its element receives and so the English its words fall
   * back to.
   */
  @property()
  label?: string

  /**
   * Whether the action the button started is still running.
   *
   * A pending button keeps focus and stays in the tab order, and refuses every
   * press: a click, Enter and Space, and Enter in a field of its form. The
   * click does not reach your listeners. The inner control carries
   * `aria-busy` and `aria-disabled`, and when the button becomes pending while
   * it has focus, a reader hears `pending-label`. The styled button draws a
   * turning ring over its words.
   *
   * `disabled` takes the button out of reach. Use `pending` for the wait after
   * a press, so focus stays where the reader left it.
   */
  @property({ type: Boolean })
  pending = false

  /**
   * What a reader hears when the button becomes pending while it has focus.
   */
  @words
  @property({ attribute: 'pending-label' })
  pendingLabel = 'Loading'

  /**
   * @internal What kind of panel this button opens, where it opens one: `menu` for a
   * `Menu`.
   *
   * Set by the component that owns the panel, as a property for the reason
   * `expanded` gives above. It is what makes a reader say the button opens a
   * menu. Read from Chromium's tree, a Menu's trigger was a plain button that
   * reported collapsed and expanded and no popup.
   */
  @property({ attribute: false })
  popup?: 'dialog' | 'grid' | 'listbox' | 'menu' | 'tree'

  /**
   * @internal Set by a Button Group in a selection mode: whether the group has
   * this button pressed. Recorded as `:state(pressed)`, so a page can style a
   * pressed button from its own element. The group says it to screen readers
   * on the control.
   */
  @property({ attribute: false })
  pressed?: boolean | undefined

  /**
   * The status region, rendered from the first time the button is pending, so
   * a button that never waits carries no live region.
   */
  private readonly status = new StatusController(this)

  /**
   * Says `pendingLabel` when the button becomes pending under focus, and
   * clears it when the wait ends.
   *
   * **Only under focus**, as React Aria announces it: the reader who pressed
   * the button is the one waiting, and a button elsewhere on the page that
   * starts waiting is not news to them. The region arrives empty and takes its
   * words a frame later, since a region that arrives with its words is read
   * inconsistently.
   */
  private sayPending(): void {
    const focused = (this.renderRoot as ShadowRoot | undefined)?.activeElement != null
    if (!focused && this.status.said === '') {
      return
    }
    this.status.say(this.pending && focused ? this.pendingLabel : '', { clear: false })
  }

  /**
   * @internal Says `words` in the button's live region, for a subclass with
   * news of its own, as `CopyButton` says the result of a copy.
   */
  protected sayStatus(words: string): void {
    this.status.say(words)
  }

  /**
   * @internal The live region a pending button speaks in, for a subclass that
   * replaces the template, as `CopyButton` does.
   */
  protected renderLive(): TemplateResult | typeof nothing {
    return drawStatus(this.status)
  }

  /** Moves focus to the inner control, so the host is never the focus target. */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixFormElementBase.shadowRootOptions,
    delegatesFocus: true,
  }

  /** What the control saw before a click that the click may not carry. */
  private recent: RecentPress = {}

  /**
   * @internal Records what starts a press, a pointer's kind or Enter or Space,
   * for `helix-press`. Bound on the inner control by this render and by any
   * subclass that draws its own.
   */
  protected readonly notePress = (event: Event): void => {
    if (event.type === 'pointerdown') {
      this.recent = { pointer: (event as PointerEvent).pointerType }
      return
    }
    const { key, repeat } = event as KeyboardEvent
    if (!repeat && (key === 'Enter' || key === ' ')) {
      this.recent = { key: true }
    }
  }

  /**
   * @internal Sends `helix-press` for a click that acted, with what pressed it,
   * and forgets what started it.
   */
  protected announcePress(click: Event): void {
    const pointerType = pressType(click as MouseEvent, this.recent)
    this.recent = {}
    this.dispatchEvent(new HelixPressEvent({ pointerType }))
  }

  private readonly handleClick = (event: Event): void => {
    /* **Refused before anything else, and kept from the page.** A native
       disabled button sends no click at all. A pending one, and a disabled one
       kept in the tab order, has to stay focusable, so the click is stopped
       here, at the control, before it reaches a listener on the host, and its
       default is prevented so an invoker command does not run either. */
    if (this.refusesPress) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    /* **Re-linked here, and this is the line that makes a trigger reliable.**
     *
     * From `updated` alone the target resolves once, whenever the button last
     * rendered, and never again. A button whose properties do not change does
     * not update again, so one whose target had not been inserted yet stays
     * wired to nothing for good. Measured: `commandForElement` read null with
     * the target absent, null again after the target was inserted, and resolved
     * the instant an unrelated property forced an update. Whether a trigger
     * works then comes down to insertion order, which is why it survives a full
     * reload and not a client navigation, where the same markup arrives in
     * pieces.
     *
     * `sendCommand` resolves through `commandTarget` at activation, so a browser
     * *without* invokers was never affected and one with them was.
     *
     * A click listener is early enough, and that is measured rather than read
     * off the specification: activation behavior runs after the click has
     * finished dispatching, so a handler that assigns `commandForElement` sets
     * it before the browser looks. Probed on a bare `<button command>` whose
     * target was assigned from its own click listener, the dialog opened, and
     * the control that assigned nothing did not.
     *
     * `updated` keeps its call, because the common case is a target that was
     * there all along and `commandForElement` should be readable before anybody
     * clicks anything. This is the guarantee, not the mechanism. */
    this.linkCommand()
    /* **The rest waits for the click to reach the page, and a refusal there
       stops it.** Acting here, at the control, submitted the form before a
       listener on the host or the page heard the click, so `preventDefault()`
       could not cancel a submit or a reset. A native button's command was
       already canceled that way, since the browser sends it after the
       dispatch. */
    afterDispatch(event, () => {
      if (!event.defaultPrevented) {
        this.act()
        this.announcePress(event)
      }
    })
  }

  /**
   * Presses the button, as `click()` presses a native one: the command is sent,
   * the form submits or resets, and `helix-press` says `virtual`.
   *
   * **Passed to the inner control, because a click on the host reaches nothing
   * that acts.** The control in the shadow root is what answers a click, so
   * `click()` from a script, an automation or a test, dispatched on the host,
   * submitted nothing and sent no `helix-press`. The control's own click reaches
   * the host's listeners once, retargeted, as one from a native button does. A
   * disabled button does nothing, and a pending one refuses the press.
   */
  override click(): void {
    const control = this.partNamed('button')
    if (control) {
      control.click()
    } else {
      super.click()
    }
  }

  /** What a press does: sends the command, and submits or resets the form. */
  private act(): void {
    // Before the type check, which returns for `button`, the default and the
    // type every invoker in this library uses.
    this.sendCommand()

    if (this.type === 'button') {
      return
    }

    const { form } = this
    if (!form) {
      return
    }

    if (this.type === 'submit') {
      this.submit(form)
    } else {
      form.reset()
    }
  }

  /**
   * What activating the button does to its form.
   */
  @property()
  type: 'button' | 'submit' | 'reset' = 'button'

  /**
   * The value this button submits under its own `name`, as a native submit
   * button does.
   *
   * **Sent with exactly the submission this button starts and not otherwise.**
   * A native submit button contributes `name=value` only when it is the one
   * that submitted, and every other button on the form contributes nothing,
   * which is what the native button standing in for this one at submit does.
   *
   * `CopyButton` has a `value` of its own meaning the text to put on the
   * clipboard, which is not this and is why it is declared there rather than
   * inherited.
   */
  @property()
  value = ''

  /**
   * Submits the form as this button, through a native submit button carrying
   * its name, value and overrides. See `formAction`.
   */
  private submit(form: HTMLFormElement): void {
    submitAs(form, this)
  }

  /**
   * The element this button's command is sent to, resolved.
   *
   * The platform's own accessor, because the resolution is otherwise kept
   * inside: `linkCommand` writes the target onto the inner `<button>`, where a
   * consumer cannot reach it, and `commandFor` answers with an id rather than
   * an element. Writing assigns the inner control directly, which is what an
   * invoker without an id in the same tree needs.
   */
  get commandForElement(): Element | null {
    const button = this.renderRoot?.querySelector('button') as
      | (HTMLButtonElement & { commandForElement?: Element | null })
      | null
    return button?.commandForElement ?? this.commandTarget()
  }

  set commandForElement(target: Element | null) {
    const button = this.renderRoot?.querySelector('button') as
      | (HTMLButtonElement & { commandForElement?: Element | null })
      | null
    if (button) {
      button.commandForElement = target
    }
  }

  /**
   * Points the inner button at the command's target, by reference.
   *
   * **The attribute cannot do this and it fails silently.** `commandfor` is an
   * IDREF, and an IDREF resolves inside the tree it is written in: forwarded
   * onto a button in this shadow root it looks for the id *here*, finds
   * nothing, and the trigger does nothing at all. Measured before this existed:
   * the button clicked, no `command` event was dispatched, and there was
   * nothing anywhere to say why.
   *
   * `commandForElement` takes an element instead, and an element reference
   * resolves outward: a node in a shadow root may point at one in the document.
   * The same asymmetry the listbox relies on for `aria-activedescendant`.
   */
  private linkCommand(): void {
    const button = this.renderRoot?.querySelector('button')
    if (!button || !supportsInvokers()) {
      return
    }
    ;(button as HTMLButtonElement & { commandForElement: Element | null }).commandForElement =
      this.commandTarget()
  }

  /** The element this button commands, or nothing. */
  private commandTarget(): HTMLElement | null {
    return this.commandFor ? elementById(this, this.commandFor) : null
  }

  /**
   * Sends the `command` event where the browser will not.
   *
   * Invoker commands are recent, and where they are missing `linkCommand` sets a
   * property that does not exist and returns, so the button does nothing at all
   * when clicked. Silently: the markup is right, the component is right, and
   * every `command` in the library is inert at once with no error to find.
   *
   * Only where the platform is absent, so a browser that has invokers sends
   * exactly one event and this sends none. Doing both would open a dialog and
   * immediately toggle it shut again, which is a worse bug than the one this
   * fixes and would only appear on the browsers that work.
   */
  private sendCommand(): void {
    if (!this.command || supportsInvokers()) {
      return
    }
    this.commandTarget()?.dispatchEvent(new HelixFallbackCommandEvent(this.command, this))
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('pending', this.pending)
    this.toggleState('pressed', this.pressed === true)
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.linkCommand()
    if (changed.has('pending') && changed.get('pending') !== undefined) {
      this.sayPending()
    }
  }

  /** @internal A submit button is what its form's implicit submission presses. */
  protected override get submitsForm(): boolean {
    return this.type === 'submit'
  }

  /**
   * @internal Pressed as the form's default button, through the inner control.
   *
   * Only Enter in a field of the form presses it this way, so `helix-press`
   * says `keyboard`, where the script click it makes read as `virtual`.
   */
  protected override activate(): void {
    this.recent = { key: true }
    this.partNamed('button')?.click()
  }

  /** The form whose Enter key this button listens to, as its default button. */
  private watched: HTMLFormElement | null = null

  /**
   * Presses this button for Enter in a native text field of its form, when it
   * is the form's default button.
   *
   * The platform cannot find a default button in a shadow root, so a form whose
   * only submit button is this one found none: with two fields Enter did
   * nothing, and with one it submitted without this button's name, value or
   * overrides. The event's default is prevented so a later native submit button
   * is not pressed instead.
   */
  private readonly pressOnEnter = (event: KeyboardEvent): void => {
    const form = this.watched
    if (
      event.key !== 'Enter' ||
      event.defaultPrevented ||
      !form ||
      !submitsOnEnter(event.composedPath()[0], form) ||
      defaultButton(form) !== this
    ) {
      return
    }
    event.preventDefault()
    if (!event.repeat && !this.isDisabled && !this.pending) {
      this.activate()
    }
  }

  /** Listens to the form this button now belongs to, and to no other. */
  private watchForm(form: HTMLFormElement | null): void {
    if (form === this.watched) {
      return
    }
    this.watched?.removeEventListener('keypress', this.pressOnEnter)
    form?.addEventListener('keypress', this.pressOnEnter)
    this.watched = form
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('focusin', this.noteFocus)
    this.addEventListener('focusout', this.noteUnseated)
    this.watchForm(this.form)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('focusin', this.noteFocus)
    this.removeEventListener('focusout', this.noteUnseated)
    this.watchForm(null)
  }

  /**
   * Called by the browser when the button's form changes. Its own rather than
   * an override: the base a button extends watches no form's checks, because
   * a button reports no verdict of its own.
   */
  formAssociatedCallback(form: HTMLFormElement | null): void {
    this.watchForm(form)
  }

  /** The control that lost focus because the button was disabled, until the button is told. */
  private unseated: { control: HTMLElement; ring: boolean } | undefined

  /**
   * Notes focus the browser took away as the button became disabled.
   *
   * Chromium blurs a disabled form element's host, and the control in it that
   * stays enabled loses focus too. The blur comes before
   * `formDisabledCallback`, in the same step, so an element that matches
   * `:disabled` and has not been told is losing focus for that reason and no
   * other. WebKit leaves focus where it is.
   */
  private readonly noteUnseated = (event: FocusEvent): void => {
    const control = event.composedPath()[0]
    this.unseated =
      !this.toldDisabled && this.matches(':disabled') && control instanceof HTMLElement
        ? { control, ring: this.ringed }
        : undefined
  }

  /** Whether the browser has said the button is disabled, by its own attribute or a fieldset. */
  private toldDisabled = false

  /** Whether the control's focus was drawn, read as it arrived. */
  private ringed = false

  private readonly noteFocus = (event: FocusEvent): void => {
    this.ringed = (event.composedPath()[0] as Element).matches(':focus-visible')
  }

  /**
   * Gives focus back to a button that `focusableWhenDisabled` keeps in reach,
   * unless the page moved focus as it was lost.
   */
  override formDisabledCallback(disabled: boolean): void {
    super.formDisabledCallback(disabled)
    this.toldDisabled = disabled
    const { unseated } = this
    this.unseated = undefined
    const { activeElement, body } = this.ownerDocument
    if (unseated && this.heldDisabled && (!activeElement || activeElement === body)) {
      unseated.control.focus({ focusVisible: unseated.ring, preventScroll: true } as FocusOptions)
    }
  }

  protected override render(): TemplateResult {
    const stop = this.focusable ? nothing : '-1'

    /* The slots are written into the template, so each button clones one
       template and holds no second one for its words. */
    return html`<button
      part="button"
      type="button"
      aria-expanded=${this.expanded === undefined ? nothing : String(this.expanded)}
      aria-haspopup=${this.popup ?? nothing}
      aria-busy=${this.pending ? 'true' : nothing}
      aria-disabled=${this.refusesPress ? 'true' : nothing}
      aria-label=${this.label || nothing}
      command=${this.command || nothing}
      tabindex=${stop}
      ?disabled=${this.isDisabled && !this.heldDisabled}
      @click=${this.handleClick}
      @keydown=${this.notePress}
      @pointerdown=${this.notePress}
    >
      <slot name="start"></slot><slot part="text" dir="auto"></slot><slot name="end"></slot>${this.renderSpinner()}
    </button>${this.renderLive()}`
  }

  /**
   * The ring a pending button turns, behind a seam a tier can move: an empty
   * element, hidden from a screen reader, which hears `pending-label` instead.
   */
  protected renderSpinner(): TemplateResult | typeof nothing {
    return this.pending ? html`<span part="spinner" aria-hidden="true"></span>` : nothing
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-button': HelixHeadlessButton
  }
}
