import {
  auditChildren,
  composing,
  customElement,
  DelayController,
  drawStatus,
  elementById,
  formatWords,
  type HelixBeforeChangeEvent,
  HelixBeforeFilterEvent,
  HelixBeforeSelectEvent,
  HelixElement,
  HelixFilterEvent,
  HelixSelectEvent,
  handedLocale,
  MixinControllerOpen,
  markRegion,
  onApple,
  PopoverController,
  reflectElements,
  StatusController,
  timeConverter,
  UpgradeController,
  words,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import type { HelixHeadlessListbox, OptionMatch } from '../../listbox/root/listbox-root.js'
import type { HelixHeadlessOption } from '../../option/root/option-root.js'
import { type TypedWord, typedWord, wordEdit } from '../typed-word.js'
/* Relative, so this registers the base element and the styled file's identical
   import registers the styled one. `tier` picks which the template asks for. */
import '../../listbox/index.js'

/** A field with text and a caret in it. */
type TextControl = HTMLInputElement | HTMLTextAreaElement

/** The keys that move the highlight while the reader types. */
const MOVES = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'])

/** Text that arrived whole, which opens no list: a paste, a drop, and undo. */
const ARRIVED = /^(?:history|insertFrom|insertReplacementText)/

/** The text control of the element `for` names: itself, or the one a Helix field draws. */
const controlOf = (element: HTMLElement | null): TextControl | null =>
  element?.matches('input, textarea')
    ? (element as TextControl)
    : (element?.shadowRoot?.querySelector<TextControl>('input:not([type="hidden"]), textarea') ??
      null)

/**
 * @summary A list of suggestions for the word being typed in a text field, such as people after `@` or commands after `/`.
 *
 * @description
 * `for` names the field by id: a Chat Composer, a Textarea, an Input, or a
 * native `<textarea>` or `<input>`. When the reader types a word that starts
 * with `trigger`, the list opens over the field with the options that match
 * the rest of the word. Choosing one writes the option's `value` in place of
 * the word, followed by a space, and undo brings back what was typed.
 *
 * The `value` is written whole, so it holds the trigger where the text should:
 * `value="@DanaReyes"`. An emoji list with `trigger=":"` gives each option the
 * emoji alone.
 *
 * To run an action in place of writing, cancel `helix-before-select` and act
 * on its `value`. The list closes and the text stays as it was typed.
 *
 * A field can have several lists, one for each trigger. A trigger inside a
 * word, as in an email address or a web address, opens nothing, and neither
 * does pasted or dictated text. The list closes when no option matches.
 *
 * For options from a server, cancel `helix-before-filter`, set `loading`, and
 * replace the options when the answer arrives.
 *
 * Suggestions takes its options from the Option family, which you import
 * beside it:
 *
 * ```js
 * import '@fusion.dev/helix/suggestions'
 * import '@fusion.dev/helix/option'
 * ```
 *
 * **Keyboard.** Focus stays in the field. These keys act on the list while it
 * is open and has an option to choose. Every other key goes to the field.
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Up | Moves the highlight to the next or the previous option, round from the last to the first. |
 * | Page Down, Page Up | Moves by as many options as the list shows at once. |
 * | Enter | Writes the highlighted option. Where the word already is its `value`, the list closes and Enter goes to the field, so a message is sent. |
 * | Tab | Writes the highlighted option. |
 * | Escape | Closes the list, which stays closed for that word. |
 *
 * **ARIA.** The field has `aria-autocomplete="list"` and
 * `aria-haspopup="listbox"`. While the list is open it controls the list and
 * points `aria-activedescendant` at the highlighted option. A screen reader
 * hears how many options there are as the list opens.
 *
 * @since 0.320.0
 * @status experimental
 * @category forms
 * @aliases Mentions, Slash commands
 * @use People, commands, or emoji to offer while someone writes.
 * @instead combobox - A field whose whole answer is one option.
 * @instead command - Commands you find by typing, from anywhere on the page.
 * @anatomy listbox
 * @anatomy footer?
 * @practice Import Option beside Suggestions. - An option belongs to the Option family, which Suggestions does not register.
 * @practice Set `trigger-at` for commands, so they count only at the start of the text. - A command begins the message, so a slash later in the text is only a slash.
 * @documentation https://fusion.dev/design/components/suggestions
 *
 * @slot - The options, and any groups of them.
 * @slot error - Content shown after `error-text` while it is set, such as a button that tries again.
 * @slot footer - Content under the list, such as the key that writes the highlighted option.
 * @slot loading - What the list shows while its options load, for content richer than `loading-text`.
 *
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before the list closes, and cancelable.
 * @event {HelixBeforeFilterEvent} helix-before-filter - Fired before the list is filtered by the word typed so far, without its trigger, and cancelable. Cancel it to filter the options yourself.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before the list opens, and cancelable. Canceling it keeps the list closed for that word.
 * @event {HelixBeforeSelectEvent} helix-before-select - An option was chosen and its `value` is about to be written. Cancelable: canceling it leaves the text as it was typed.
 * @event {HelixFilterEvent} helix-filter - Fired after the list is filtered, with the word it is filtered by.
 * @event {HelixSelectEvent} helix-select - Fired after an option's `value` is written in the field.
 * @event {ToggleEvent} toggle - Sent when the list opens or closes, with `newState` and `oldState`.
 *
 * @csspart footer - The row under the list. It is hidden while the `footer` slot is empty.
 * @csspart listbox - The list, a Listbox.
 * @csspart listbox-empty - Shown when the list has no options, or typing has hidden every one.
 * @csspart listbox-error - The text shown while `error-text` is set, followed by the `error` slot.
 * @csspart listbox-feedback - The inner list's error message.
 * @csspart listbox-filter-icon - The icon beside the list's filter field.
 * @csspart listbox-filter-mark - The glyph beside the filter field, where none is slotted.
 * @csspart listbox-hint - Help under the list.
 * @csspart listbox-items - The list of options.
 * @csspart listbox-label - The label above the list.
 * @csspart listbox-live - The list's live region, which says how many options a longer word leaves.
 * @csspart listbox-loading - The text shown while the options load.
 * @csspart listbox-search - The region holding the field that narrows the list.
 * @csspart listbox-search-field - The filter field inside that region.
 * @csspart listbox-voice - The dictation button in the filter field.
 * @csspart listbox-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart listbox-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart listbox-voice-listening - The dictation button while it listens.
 * @csspart listbox-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart listbox-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart live - The live region that says how many options there are as the list opens.
 * @csspart surface - The box over the field that holds the list. `--floating-anchor-inline-size` on it is the field's width.
 *
 * @cssstate loading - While `loading` is set.
 * @cssstate open - While the list is open.
 */
@customElement('helix-headless-suggestions')
export class HelixHeadlessSuggestions extends MixinControllerOpen(HelixElement) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-suggestions': { fallbackLabel: 'Vorschläge' } })`.
   */
  static words = 'helix-suggestions'

  /**
   * What the list says when its options could not be loaded. Empty, null or no
   * attribute is no error.
   */
  @property({ attribute: 'error-text' })
  errorText: string | null = ''

  /** The name the list gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Suggestions'

  /**
   * How long typing rests before the list is filtered, in milliseconds, for
   * options from a server. The attribute also takes a CSS time, such as
   * `300ms`.
   */
  @property({ attribute: 'filter-delay', converter: timeConverter('filter-delay', 0) })
  filterDelay = 0

  /**
   * Whether an option matches: a function given the option's words and the
   * word typed so far, without its trigger, and then the option. Absent, an option matches where
   * its words or its `value` hold what was typed, in any case.
   */
  @property({ attribute: false })
  filterMatch?: OptionMatch | undefined

  /** The id of the text field, in the same tree as this element. */
  @property()
  for = ''

  /**
   * The list's name, read by screen readers, such as "People".
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /** Whether the options are being loaded. The list opens to say so. */
  @property({ type: Boolean })
  loading = false

  /** The text shown while the options load. */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading'

  /**
   * What a screen reader hears as the list opens and as a longer word leaves
   * fewer options. `{count}` is how many there are.
   */
  @words
  @property({ attribute: 'results-label' })
  resultsLabel = '{count, plural, one {# result} other {# results}}'

  /** What a word starts with to open the list, such as `@` or `/`. */
  @property()
  trigger = '@'

  /**
   * Where the trigger counts: at the start of any `word`, or only at the
   * `start` of the field's text.
   */
  @property({ attribute: 'trigger-at' })
  triggerAt: 'start' | 'word' = 'word'

  /** The field's text control, from the time the reader is in it. */
  private control: TextControl | null = null

  /** The word being typed, while the list follows one. */
  private word: TypedWord | undefined

  /** Where the word starts whose list was closed, which typing more of it does not open. */
  private dismissed: number | undefined

  /** How much text the field held when it was last read. */
  private length = 0

  /** The attributes this element wrote on the control, which are its own to take off. */
  private marks: string[] = []

  /** Whether the field points at this list, so the reference is this element's to take back. */
  private linked = false

  /** The tree the field is in, which this listens on. */
  private tree: Node | undefined

  private watcher: MutationObserver | undefined

  /** The option a screen reader last heard on an Apple device. */
  private told: Element | undefined

  /** Whether the count was said since the list opened. */
  private counted = false

  private readonly status = new StatusController(this)

  /** The filtering waiting out `filterDelay`, if any. */
  private readonly narrowing = new DelayController(this, { renders: false })

  protected readonly upgradeWatch = new UpgradeController(
    this,
    () => {
      this.listbox?.requestUpdate()
      this.requestUpdate()
    },
    { subtree: true },
  )

  protected readonly panel = new PopoverController(this, {
    anchor: () => this.field,
    boundary: () => [this.partNamed('surface'), this.field],
    offset: () => 4,
    onDismiss: () => this.dismiss(),
    open: () => this.open,
    placement: 'top-start',
    surface: () => this.partNamed('surface'),
  })

  /** The element `for` names. */
  private get field(): HTMLElement | null {
    return this.for === '' ? null : elementById(this, this.for)
  }

  /** The list, once it has upgraded. */
  private get listbox(): HelixHeadlessListbox | null {
    const list = this.partNamed<HelixHeadlessListbox>('listbox')
    return list && 'requestFilter' in list ? list : null
  }

  /**
   * Matches an option by its words, and by its `value`, so the whole of
   * `@DanaReyes` typed by hand still finds "Dana Reyes".
   */
  private readonly keeps = (text: string, filter: string, option?: { value: string }): boolean => {
    const needle = filter.toLowerCase()
    return (
      text.toLowerCase().includes(needle) || (option?.value.toLowerCase().includes(needle) ?? false)
    )
  }

  /** The options the highlight can reach. */
  private get reachable(): HelixHeadlessOption[] {
    return (this.listbox?.options ?? []).filter((option) => !option.hidden && !option.disabled)
  }

  private get active(): HelixHeadlessOption | undefined {
    return this.reachable.find((option) => option.active)
  }

  /**
   * The field's text control, where an event came from it, and nothing for an
   * event from anywhere else, such as a control slotted into a Chat Composer.
   */
  private from(event: Event): TextControl | null {
    const field = this.field
    const control = field && event.composedPath().includes(field) ? controlOf(field) : null
    return control !== null && event.composedPath()[0] === control ? control : null
  }

  /*
   * **Heard on the tree and on the way down.** On the way down, so Enter
   * chooses before the field's own handler sends the message. On the tree
   * rather than on the field, so a field that is drawn later or replaced is
   * found when the reader reaches it.
   */
  private readonly handleKeydown = (event: Event): void => {
    const press = event as KeyboardEvent
    if (this.open && press.key === 'Escape' && this.holds(press.target)) {
      press.preventDefault()
      press.stopPropagation()
      this.dismiss()
      this.control?.focus()
      return
    }
    /* A key that belongs to an input method ends or moves through its own
       candidates, so the Enter that ends a Japanese word chooses nothing. */
    if (!this.open || composing(press) || !this.from(press)) {
      return
    }
    if (press.shiftKey || press.altKey || press.ctrlKey || press.metaKey) {
      return
    }
    const take = (): void => {
      press.preventDefault()
      press.stopPropagation()
    }
    if (press.key === 'Escape') {
      take()
      this.dismiss()
      return
    }
    if (!MOVES.has(press.key) && press.key !== 'Enter' && press.key !== 'Tab') {
      return
    }
    const active = this.active
    if (!active) {
      return
    }
    /* The options shown are for an earlier word, so none is written: the word
       is filtered now, and the option it leaves is written once it is known. */
    if (this.narrowing.pending || (this.loading && !MOVES.has(press.key))) {
      take()
      this.narrowing.flush()
      void this.listbox?.updateComplete.then(() => {
        this.light()
        const first = this.loading || MOVES.has(press.key) ? undefined : this.active
        if (first && this.open) {
          this.choose(first.value)
        }
      })
      return
    }
    if (MOVES.has(press.key)) {
      take()
      this.listbox?.navigate(press)
      void this.listbox?.updateComplete.then(() => this.linkActive())
      return
    }
    if (press.key === 'Enter' && this.finished(active.value)) {
      this.dismiss()
      return
    }
    take()
    if (!press.repeat) {
      this.choose(active.value)
    }
  }

  /** Whether the word typed already is `value`, so choosing it would write nothing. */
  private finished(value: string): boolean {
    const { control, word } = this
    return (
      control !== null &&
      word !== undefined &&
      control.value.slice(word.start, control.selectionStart ?? 0) === value
    )
  }

  private readonly handleInput = (event: Event): void => {
    const control = this.from(event)
    if (!control) {
      return
    }
    this.take(control)
    const listening = (this.field as { listening?: boolean } | null)?.listening === true
    const how = (event as InputEvent).inputType ?? ''
    /* Typing that leaves no more text than there was means the page emptied
       the field in between, as after a send, so this is another word. */
    if (how.startsWith('insert') && control.value.length <= this.length) {
      this.dismissed = undefined
    }
    this.follow(!listening && !ARRIVED.test(how))
  }

  /**
   * The caret moved, or the field was emptied by its own Send button, which
   * runs after this listener. Moving the caret never opens the list.
   */
  private readonly handleCaret = (event: Event): void => {
    const field = this.field
    const follows = this.open || this.word !== undefined || this.dismissed !== undefined
    if (field && follows && event.composedPath().includes(field)) {
      setTimeout(() => this.follow(false))
    }
  }

  private readonly handleFocusIn = (event: Event): void => {
    const control = this.from(event)
    if (control) {
      this.take(control)
    }
  }

  /** Whether `target` is in this element's own content, such as a button in the `error` slot. */
  private holds(target: EventTarget | null): boolean {
    return target instanceof Node && this.contains(target)
  }

  /** Focus that moves between the field and the list's own content leaves neither. */
  private readonly handleFocusOut = (event: Event): void => {
    const to = (event as FocusEvent).relatedTarget
    const inside = this.holds(to) || (to instanceof Node && this.field?.contains(to) === true)
    if (!inside && (this.from(event) || this.holds(event.target))) {
      this.leave()
    }
  }

  /** Holds the field's control and tells a screen reader that it offers a list. */
  private take(control: TextControl): void {
    if (this.control !== control) {
      this.release()
      this.control = control
    }
    if (!control.hasAttribute('aria-autocomplete')) {
      for (const [name, value] of [
        ['aria-autocomplete', 'list'],
        ['aria-haspopup', 'listbox'],
      ] as const) {
        if (!control.hasAttribute(name)) {
          control.setAttribute(name, value)
          this.marks.push(name)
        }
      }
    }
  }

  /** Lets go of the field's control, with nothing of this list left on it. */
  private release(): void {
    this.point(undefined)
    for (const name of this.marks) {
      this.control?.removeAttribute(name)
    }
    this.marks = []
    this.control = null
  }

  /** Reads the word at the caret, and narrows or closes the list by it. */
  private follow(opens: boolean): void {
    const { control } = this
    this.length = control?.value.length ?? 0
    const caret = control?.selectionStart ?? null
    const word =
      control !== null && caret !== null && caret === control.selectionEnd
        ? typedWord(control.value, caret, this.trigger, this.triggerAt)
        : undefined
    if (!word) {
      this.dismissed = undefined
      this.leave()
      return
    }
    if (word.start === this.dismissed) {
      return
    }
    this.dismissed = undefined
    if (!opens && !this.open) {
      return
    }
    const moved = word.query !== this.word?.query || word.start !== this.word.start
    this.word = word
    if (!moved) {
      return
    }
    this.narrowing.cancel()
    if (this.filterDelay > 0) {
      this.narrowing.start(this.filterDelay, () => this.narrow())
    } else {
      this.narrow()
    }
  }

  /** Filters the list by the word, and opens it where something is left. */
  private narrow(): void {
    const { word } = this
    if (!word) {
      return
    }
    /* Each word starts on the first option, which `light` finds once the list
       holds the options for it. The list keeps its highlight while its filter is
       empty, so `/` typed again opened on the command the last word was for. */
    this.listbox?.highlight('none')
    const value = word.query
    if (this.dispatchEvent(new HelixBeforeFilterEvent({ value }))) {
      if (this.listbox?.requestFilter(value)) {
        this.dispatchEvent(new HelixFilterEvent({ value }))
      }
    } else {
      this.listbox?.requestFilter('')
    }
    this.requestUpdate()
  }

  /**
   * Opens the list where it has something to show for the word, and closes it
   * where it has nothing, so a word nobody meant as a mention shows no box.
   */
  private settle(): void {
    if (this.control && controlOf(this.field) !== this.control) {
      this.leave()
      this.release()
    }
    if (!this.word) {
      this.light()
      return
    }
    const shows =
      this.loading ||
      Boolean(this.errorText) ||
      (this.listbox?.options ?? []).some((option) => !option.hidden)
    if (shows && !this.requestOpen(true)) {
      this.dismissed = this.word.start
      this.word = undefined
      return
    }
    if (!shows) {
      this.requestOpen(false)
    }
    this.light()
  }

  /** The option `light` highlighted, by its value. */
  private placed?: string

  /**
   * Highlights the first option where nothing is, so Enter has one to write.
   * It stays on the first as a server's answer comes in above it, until the
   * reader moves it.
   */
  private light(): void {
    const { active } = this
    const [first] = this.reachable
    if (
      this.open &&
      first &&
      (!active || (active.value === this.placed && active.value !== first.value))
    ) {
      this.placed = first.value
      this.listbox?.highlight('first')
      void this.listbox?.updateComplete.then(() => this.linkActive())
      return
    }
    this.linkActive()
  }

  /** Closes the list and forgets the word. */
  private leave(): void {
    this.narrowing.cancel()
    this.word = undefined
    this.requestOpen(false)
  }

  /** Closes the list and keeps it closed for this word. */
  private dismiss(): void {
    const start = this.word?.start
    this.leave()
    this.dismissed = start
  }

  /** Writes `value` in place of the word, once nobody refuses it. */
  private choose(value: string): void {
    const start = this.word?.start
    if (!this.dispatchEvent(new HelixBeforeSelectEvent({ value }))) {
      this.dismiss()
      return
    }
    const control = this.control ?? controlOf(this.field)
    this.dismiss()
    if (!control) {
      return
    }
    const caret = control.selectionStart ?? control.value.length
    const from = start ?? caret
    const { end, past, written } = wordEdit(control.value, from, caret, value)
    control.focus()
    control.setSelectionRange(from, end)
    /* What this writes is no new word, however short it is. */
    this.length = 0
    /* Through the browser's own editing, so its undo brings the word back.
       `setRangeText`, for an engine that refuses it, empties the undo stack. */
    if (!document.execCommand?.('insertText', false, written)) {
      control.setRangeText(written, from, end, 'end')
      /* What the browser would have sent, from the field, as dictation does. */
      control.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          data: written,
          inputType: 'insertText',
        }),
      )
    }
    if (past > 0) {
      const after = from + written.length + past
      control.setSelectionRange(after, after)
    }
    this.dispatchEvent(new HelixSelectEvent({ value }))
  }

  /**
   * The list chose an option. The list holds no value here, so its own change
   * is refused and the option is written instead.
   */
  private readonly handleChange = (event: Event): void => {
    event.stopPropagation()
    event.preventDefault()
    this.choose((event as HelixBeforeChangeEvent).detail.value)
  }

  /** Hides the row under the list while nothing is in it. */
  private readonly markFooter = (): void => {
    markRegion(this.renderRoot, 'footer', ['footer'])
  }

  /** A press on the list leaves focus, and a phone's keyboard, in the field. */
  private readonly handleMouseDown = (event: Event): void => {
    event.preventDefault()
  }

  /**
   * Points the field at the list and at the highlighted option.
   *
   * **Through element reflection**, because a Helix field's control is in a
   * shadow root and the options are in the page, which an id cannot name from
   * there. A shadow root may point out at the tree its host is in.
   */
  private linkActive(): void {
    const active = this.open ? this.active : undefined
    this.point(active)
    this.tell(active)
  }

  private point(active: Element | undefined): void {
    const control = this.control as
      | (TextControl & { ariaActiveDescendantElement?: Element | null })
      | null
    const owned = this.linked
    this.linked = reflectElements(
      control,
      'ariaControlsElements',
      this.open && control ? [this] : [],
      owned,
    )
    if (control && 'ariaActiveDescendantElement' in control && (this.linked || owned)) {
      control.ariaActiveDescendantElement = active ?? null
    }
  }

  /**
   * Says how many options there are as the list opens, which a field of
   * several lines has no ARIA state for, and on Apple devices the highlighted
   * option, which VoiceOver does not read from a text field.
   */
  private tell(active: HelixHeadlessOption | undefined): void {
    if (!this.open) {
      this.counted = false
      this.told = undefined
      return
    }
    if (!active || this.listbox?.isUpdatePending) {
      return
    }
    const said: string[] = []
    if (!this.counted) {
      this.counted = true
      said.push(formatWords(this, 'resultsLabel', { count: this.reachable.length }))
    }
    if (active !== this.told && onApple()) {
      said.push(active.text)
    }
    this.told = active
    if (said.length > 0) {
      this.status.say(said.join('. '))
    }
  }

  /** The events of the tree the field is in, and what hears each. */
  private get heard(): [string, (event: Event) => void][] {
    return [
      ['click', this.handleCaret],
      ['focusin', this.handleFocusIn],
      ['focusout', this.handleFocusOut],
      ['input', this.handleInput],
      ['keydown', this.handleKeydown],
      ['keyup', this.handleCaret],
    ]
  }

  override connectedCallback(): void {
    super.connectedCallback()
    auditChildren(this, 'option', 'option', 'it suggests nothing')
    this.tree = this.getRootNode()
    for (const [name, hear] of this.heard) {
      this.tree.addEventListener(name, hear, true)
    }
    this.watcher = new MutationObserver(() => this.requestUpdate())
    this.watcher.observe(this, {
      attributeFilter: ['disabled', 'label', 'value'],
      characterData: true,
      childList: true,
      subtree: true,
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    for (const [name, hear] of this.heard) {
      this.tree?.removeEventListener(name, hear, true)
    }
    this.tree = undefined
    this.watcher?.disconnect()
    this.watcher = undefined
    this.word = undefined
    this.dismissed = undefined
    this.release()
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('loading', this.loading)
    if (!this.open && !this.word) {
      this.listbox?.requestFilter('')
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.markFooter()
    /* Once the list has drawn the filter, which hides the options it leaves out. */
    void (this.listbox?.updateComplete ?? Promise.resolve()).then(() => this.settle())
  }

  /**
   * The list, behind a seam the styled tier can move. The tag is interpolated,
   * so a styled subclass that sets `tier` renders the styled list.
   */
  protected renderListbox(): TemplateResult {
    return html`<${this.tag('listbox')}
      part="listbox"
      exportparts="empty: listbox-empty, error: listbox-error, feedback: listbox-feedback,
        filter-icon: listbox-filter-icon, filter-mark: listbox-filter-mark, hint: listbox-hint,
        items: listbox-items, label: listbox-label, live: listbox-live, loading: listbox-loading,
        search: listbox-search, search-field: listbox-search-field,
        voice: listbox-voice, voice-level: listbox-voice-level, voice-level-canvas: listbox-voice-level-canvas, voice-listening: listbox-voice-listening, voice-status: listbox-voice-status, voice-where: listbox-voice-where"
      aria-label=${this.label || this.fallbackLabel}
      error-text=${this.errorText ?? ''}
      loading-text=${this.loadingText}
      lang=${handedLocale(this) || nothing}
      results-label=${this.resultsLabel}
      ?loading=${this.loading}
      .filterMatch=${this.filterMatch ?? this.keeps}
      .value=${''}
      @helix-before-change=${this.handleChange}
      @change=${this.stopInner}
      @helix-before-filter=${this.stopInner}
      @helix-filter=${this.stopInner}
      @input=${this.stopInner}
    >
      <slot @slotchange=${() => this.requestUpdate()}></slot>
      <slot name="loading" slot="loading">${this.loadingText}</slot>
      <slot name="error" slot="error"></slot>
    </${this.tag('listbox')}>`
  }

  protected override render(): TemplateResult {
    return html`<div part="surface" popover="manual" ?hidden=${!this.open} @mousedown=${this.handleMouseDown}>
        ${this.renderListbox()}
        <div part="footer" hidden><slot name="footer" @slotchange=${this.markFooter}></slot></div>
      </div>
      ${drawStatus(this.status)}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-suggestions': HelixHeadlessSuggestions
  }
}
