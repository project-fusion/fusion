import {
  AriaForwardController,
  afterLinkFollowed,
  auditChildren,
  auditEntry,
  chosenValues,
  customElement,
  type DataOption,
  type DataOptionItem,
  dataOptions,
  drawAutofill,
  drawStatus,
  HelixFormElement,
  hostAria,
  hostWords,
  inlineStep,
  internalsOf,
  isHeldPress,
  isRtl,
  ListedController,
  labelsOf,
  MixinControllerOpen,
  MixinControllerValue,
  MixinField,
  onApple,
  over,
  PopoverController,
  reportValues,
  type SheetController,
  StatusController,
  sideOf,
  typesCharacter,
  UpgradeController,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { caretDown } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { html } from 'lit/static-html.js'
import type { HelixHeadlessListbox } from '../../listbox/root/listbox-root.js'
import { optionsAmong } from '../../option/among.js'
import type { HelixHeadlessOption } from '../../option/root/option-root.js'
/* The list the panel draws. The options are the page's to import, from
   `@fusion.dev/helix-headless/option`: see `auditChildren`. */
import '../../listbox/index.js'

/**
 * @summary A control that opens a list of options to choose from.
 *
 * @description
 * A trigger that opens a `Listbox`. The list is the same element you can use on
 * its own, with the same keyboard behavior, filtering, and multi-select rules.
 * Select adds a trigger that shows what is chosen, a floating surface, and a
 * place for focus to return to when the list closes.
 *
 * Your options stay in your light DOM and are slotted through into the listbox,
 * so the listbox looks through slots to find them.
 *
 * `Select` owns the value, passes it down to the listbox, and takes changes
 * back, so the value lives in one place. With `multiple`, the value is the
 * chosen values joined with commas, and the form receives one entry for each.
 * An option's value may hold a comma, and it is read as one value.
 *
 * Set `valueContent` to draw the trigger's content from the chosen options,
 * and several chosen options are written as a list in the reader's language.
 *
 * **Keyboard.** On the closed trigger:
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Enter, Space | Opens the list on the chosen option, or the first. |
 * | Up | Opens the list on the chosen option, or the last. |
 * | Home, End | Opens the list on the first or the last option. |
 * | Left, Right | Chooses the option before or after the chosen one without opening, as React Aria's Select does. On a right-to-left page Left chooses the one after. |
 * | A letter or a word | Chooses the option whose words start with what you typed, as a native `<select>` does. With `multiple`, opens the list on it. |
 *
 * In the open list, which is a `Listbox`:
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Up, Home, End, Page Down, Page Up | Moves the highlight. |
 * | A letter or a word | Moves the highlight to the next option whose words start with what you typed. |
 * | Enter, Space | Chooses the highlighted option and closes the list. With `multiple`, toggles it and leaves the list open. |
 * | Escape | Closes the list and puts focus back on the trigger. |
 * | Tab | Closes the list and moves on. |
 *
 * A choice made on the closed trigger is said aloud on Apple devices, where
 * VoiceOver does not read the trigger's new name.
 *
 * **ARIA.** The trigger is a `button` with `aria-haspopup="listbox"` and
 * `aria-expanded`, named by the label and then the chosen words, as a native
 * `<select>` is. The list is the listbox `Listbox` describes, named by the
 * label, or by `list-label` where there is none.
 *
 * Set `autocomplete` to let a browser's autofill choose, as a native `<select>`
 * with the same attribute would.
 *
 * In development, a select holding an option nobody registered says so once the
 * page has loaded, with the line to add.
 *
 * **A sheet on a phone.** With the sheet imported and `presentation` set to
 * `sheet`, the list opens from the bottom of the window over a backdrop, with
 * a grip at its top. `auto` opens it so where the window is narrower than 640
 * pixels and the pointer is coarse, and as a popover elsewhere, decided each
 * time the list opens.
 *
 * ```js
 * import '@fusion.dev/helix/select'
 * import '@fusion.dev/helix/select/sheet'
 * ```
 *
 * The sheet holds the same list, with the same keys and the same choosing.
 * Choosing an option, Escape, a press on the backdrop, and a touch or a pen
 * dragging the grip down each close it, and focus returns to the trigger.
 * While it is open the page behind it does not scroll, and `position` does
 * not apply to it.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Dropdown, Picker
 * @use One value from a short list.
 * @instead combobox - A list long enough that you type to find the value.
 * @instead radio - Up to five options you should see without opening anything.
 * @instead menu - An action that runs when you choose it.
 * @anatomy label
 * @anatomy trigger
 * @anatomy indicator
 * @anatomy surface
 * @practice Import Option beside Select. - An option belongs to the Option family, which Select does not register.
 * @practice Group options with `Option.Group`, and divide them with `Option.Separator`. - The Option import registers all three.
 * @practice Set `items` for a list too long to draw whole. - The list draws only the options in sight, and the trigger, its keys, and the form still read the whole set.
 * @documentation https://fusion.dev/design/components/select
 *
 * @slot - The options, and any groups of them.
 * @slot end - Content after the chosen value, such as a count, a unit, or a clear button.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - The hint, for content richer than plain text.
 * @slot indicator - The icon on the trigger that shows it opens, usually a caret.
 * @slot label - The label, for content richer than plain text.
 * @slot start - Content before the chosen value, such as an icon or a prefix.
 *
 * @event {Event} change - Fired after the value changes.
 * @event {HelixBeforeChangeEvent} helix-before-change - Relayed from the listbox when the value is about to change. Cancelable: canceling it stops the change and leaves the decision to you.
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before the list closes. Cancelable: canceling it keeps the list open and leaves the decision to you.
 * @event {HelixBeforeFilterEvent} helix-before-filter - Fired as the user types in the filter field of a `filterable` select, with the text the list is filtered by. Cancelable: cancel it to leave the list unfiltered and filter the options yourself.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before the list opens. Cancelable: canceling it keeps the list closed and leaves the decision to you.
 * @event {HelixFilterEvent} helix-filter - Fired after the list of a `filterable` select is filtered, with the text it is filtered by.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired once the list is scrolled within a screen of its end, once for each number of options, and not while `loading` is set. Add the next page and set `loading` while you fetch it.
 * @event {Event} input - Fired after the value changes.
 * @event {ToggleEvent} toggle - Fired after the list opens or closes, with `newState` and `oldState`.
 *
 * @csspart backdrop - With the sheet imported and `presentation` set, the box that covers the page behind an open sheet. A press on it closes the list.
 * @csspart feedback - The message that says what is wrong with the value.
 * @csspart grip - With the sheet imported, the bar at the top of an open sheet that a finger drags down. Hidden from screen readers, and hidden while the list opens as a popover.
 * @csspart hint - Help under the trigger.
 * @csspart indicator - The caret that shows the control opens. Replaced by content in the `indicator` slot.
 * @csspart label - The label above the trigger.
 * @csspart listbox - The list inside the panel.
 * @csspart listbox-empty - The text shown when the filter hides every option.
 * @csspart listbox-error - The inner list's `error` part, shown while its `error-text` is set.
 * @csspart listbox-feedback - The inner list's message that says what is wrong with the value.
 * @csspart listbox-filter-icon - The icon beside the filter field.
 * @csspart listbox-filter-mark - The default icon beside the filter field, shown when none is slotted.
 * @csspart listbox-hint - Help under the list.
 * @csspart listbox-items - The list of options.
 * @csspart listbox-label - The label above the list.
 * @csspart listbox-live - The inner list's `live` part, the region screen readers announce its empty and loading text from.
 * @csspart listbox-loading - The text shown while the options load.
 * @csspart listbox-search - The region that holds the filter field.
 * @csspart listbox-search-field - The filter field.
 * @csspart listbox-voice - The dictation button in the filter field.
 * @csspart listbox-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart listbox-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart listbox-voice-listening - The dictation button while it listens.
 * @csspart listbox-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart listbox-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart live - The region a screen reader announces a choice made on the closed trigger from, drawn once there is one to say. Visually hidden in the styled tier.
 * @csspart surface - The floating panel.
 * @csspart trigger - The closed control, which shows the chosen value.
 * @csspart value - The chosen option's text inside the trigger.
 *
 * @cssproperty --floating-anchor-inline-size - The trigger's width, written on the panel while it is open, as in `min-inline-size: var(--floating-anchor-inline-size)`. Read it; a value set here is written over.
 * @cssproperty --floating-available-block-size - The room between the panel and the edge of the screen it opens toward, written on the panel while it is open. Read it; a value set here is written over.
 * @cssproperty --select-drag-progress - How far a drag, and the glide after it, has taken a sheet toward the bottom edge, from `0` to `1` at its own height. Written on the backdrop only while the host has `:state(dragging)`.
 * @cssproperty --select-release-duration - The longest a released sheet takes to go, or to go back to rest. Unset, it lands at once.
 * @cssproperty --select-release-easing - The curve a released sheet goes back to rest along, with the speed it was let go carried in.
 *
 * @cssstate aligned-end - While the open list lines up with the trigger's end edge.
 * @cssstate aligned-start - While the open list lines up with the trigger's start edge.
 * @cssstate dragging - From the moment a finger starts dragging a sheet until its release has come to rest.
 * @cssstate error - While `error-text` is set.
 * @cssstate invalid - The control has an error to show, from the browser's validation or from your `feedback`.
 * @cssstate open - While the list is open.
 * @cssstate placed-bottom - While the open list sits below the trigger.
 * @cssstate placed-top - While the open list sits above the trigger, where there was no room below.
 * @cssstate sheet - The list opened as a sheet, from the moment it opens until it next opens, so a closing sheet leaves as one.
 */
@customElement('helix-headless-select')
export class HelixHeadlessSelect extends MixinControllerOpen(
  MixinControllerValue(MixinField(HelixFormElement)),
) {
  /** On the page's list of controls, where a command palette and a shortcut overlay find it. */
  protected readonly listed = new ListedController(
    this,
    'focus',
    () => internalsOf(this)?.ariaKeyShortcuts,
  )

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-select': { placeholder: 'Auswählen' } })`.
   */
  static words = 'helix-select'

  /* A consumer's `aria-describedby` names ids in their own tree and the control
     is in this shadow root, so the reference has to be carried down as an
     element rather than copied as an id. See `AriaForwardController`: measured
     in Chrome's own tree, the host held the description and the control the
     reader is actually on was exposed without it. */
  protected readonly aria = new AriaForwardController(this, {
    labelledByAfter: () => {
      const value = this.partNamed('value')
      return value ? [value] : []
    },
    target: () => this.partNamed('trigger'),
  })

  /** The region a choice made on the closed trigger is said from. */
  private readonly status = new StatusController(this)

  /**
   * What a browser's autofill may fill in, as a platform token such as
   * `country` or `cc-exp-month`, as on a native `<select>`.
   *
   * Set, the select keeps a hidden native `<select>` with the same options for
   * the browser to fill, as React Aria's `HiddenSelect` does, and takes the
   * option the browser picks, by its value or its words, as the value. Empty
   * draws no hidden select, and a browser fills nothing.
   */
  @property()
  autocomplete = ''

  /* "No matches" was the default, a filter's message, so a select with
     nothing to choose said it had found nothing. */
  /**
   * The text shown when the list has no options. A filter that hides every
   * option shows `no-results-text`.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'No options'

  /**
   * What the list says when its options could not be loaded, such as after a
   * request to a server fails. Empty, null or no attribute is no error, so
   * removing the attribute clears it. Passed to the list, which shows it in
   * the danger color under any options there are and tells screen readers, as
   * Combobox's does.
   */
  @property({ attribute: 'error-text' })
  errorText: string | null = ''

  /**
   * Whether the list can be narrowed by typing.
   *
   * Passed to the listbox rather than acted on here, because the listbox owns
   * the filtering, the empty state and the keyboard.
   */
  @property({ reflect: true, type: Boolean })
  filterable = false

  /**
   * @internal Whether the trigger holds its group's tab stop.
   *
   * A toolbar keeps one tab stop across its controls, and writing `tabindex`
   * onto this element would change markup the consumer rendered, which a React
   * consumer's hydration reports. A toolbar sets this property instead, and
   * the stop moves on the trigger inside the shadow root, as Button's does.
   *
   * No attribute, because it is coordination between elements rather than
   * anything a consumer sets.
   */
  @property({ attribute: false })
  focusable = true

  /**
   * The options as data, for a list too long to draw whole: each a value,
   * which is also its words, or a record with a `value`, a `label` and
   * `disabled`. Passed to the list, which draws only the options in sight,
   * as Listbox's `items` does. Set, the options you write as children are
   * not read.
   *
   * The trigger shows the chosen options' labels, the letters and the Left
   * and Right keys on the closed trigger choose over the whole set, and a
   * chosen value whose option leaves `items` drops out of `value`.
   * `value-content` is not called for `items`. Import the Option family as
   * well, whose elements are drawn.
   */
  @property({ attribute: false })
  items: readonly DataOptionItem[] | undefined = undefined

  /**
   * The open list's name where nothing names the Select, read by screen
   * readers. The list has no visible name.
   *
   * A Select named by `label`, `aria-label`, `aria-labelledby` or a `<label>`
   * gives its list that name, and this is not used. Unnamed, the Select is
   * reported once by the missing-name warning, and its list is not reported a
   * second time for a name the page never wrote: the list is this element's,
   * and so is the fallback. Combobox calls its list the same.
   */
  @words
  @property({ attribute: 'list-label' })
  listLabel = 'Options'

  /**
   * Whether the options are still loading.
   *
   * Passed straight to the list, which is where the rows are and so where the
   * message belongs. Two components saying "Loading" about one request is a
   * consumer wiring the same flag twice.
   */
  @property({ reflect: true, type: Boolean })
  loading = false

  /**
   * The text shown while the options load.
   */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading'

  /**
   * Whether more than one option can be chosen.
   */
  @property({ reflect: true, type: Boolean })
  multiple = false

  /**
   * The text shown when typing hides every option, under `filterable`.
   */
  @words
  @property({ attribute: 'no-results-text' })
  noResultsText = 'No matches'

  /**
   * Shown on the trigger while nothing is chosen.
   */
  @words
  @property()
  placeholder = 'Choose'

  /**
   * Where the list opens: `floating`, under the trigger and above it where
   * there is no room, or `item-aligned`, over the trigger with the chosen
   * option where the trigger is, as a native select does on macOS and Radix
   * Select does by default.
   *
   * Over the trigger, a reader's eye stays on the answer as the list opens
   * round it, and a short move reaches the options either side. Near an edge
   * of the screen the list moves to stay on it, so the option may sit beside
   * the trigger rather than on it. It follows the page as it scrolls.
   */
  @property()
  position: 'floating' | 'item-aligned' = 'floating'

  /**
   * How the list opens: `popover`, from the trigger, or `sheet`, from the
   * bottom of the window over a backdrop. `auto` opens a sheet where the
   * window is narrower than 640 pixels and the pointer is coarse, such as on a
   * phone, and a popover elsewhere, decided each time the list opens.
   *
   * `sheet` and `auto` need `@fusion.dev/helix/select/sheet` (or
   * `@fusion.dev/helix-headless/select/sheet`) imported. Without that import
   * the list opens as a popover, and a development build says which import is
   * missing.
   */
  @property()
  presentation: 'auto' | 'popover' | 'sheet' = 'popover'

  /**
   * The sheet `select/sheet` gives this select, which `presentation` turns
   * on. Declared and never initialized, because the entry sets it from the
   * constructor Lit runs initializers in, which is before this class's own
   * fields: an initializer here would set it back to `undefined`.
   */
  declare private sheeter: SheetController | undefined

  /** Whether the list opened as a sheet, which holds until it next opens. */
  private get sheeted(): boolean {
    return this.sheeter?.active ?? false
  }

  /**
   * Whether the choice is locked. A read-only select still submits its value.
   *
   * The trigger can be read and focused, the list does not open, and the
   * letters and the Left and Right keys on the closed trigger change nothing,
   * as Combobox's `readonly` does.
   */
  @property({ attribute: 'readonly', reflect: true, type: Boolean })
  readOnly = false

  /** Requests a new value. While `readOnly` is set, nothing changes. */
  override requestValue(next: string): boolean {
    if (this.readOnly) {
      return false
    }
    return super.requestValue(next)
  }

  /** Requests the list open or closed. While `readOnly` is set, it does not open. */
  override requestOpen(next: boolean): boolean {
    if (next && this.readOnly) {
      return false
    }
    return super.requestOpen(next)
  }

  /**
   * What the trigger shows for the chosen options: a function given them, in
   * the order they appear, that returns text, an element or a Lit template.
   *
   * For a trigger that shows more than the words, an avatar beside a name or a
   * count of a long set, as React Aria's `SelectValue` takes children. The
   * trigger is named by what this draws, so keep the words in it. Nothing
   * chosen still shows `placeholder`. A property only, there being no way to
   * write a function in markup.
   */
  @property({ attribute: false })
  valueContent?: ((chosen: readonly HelixHeadlessOption[]) => unknown) | undefined

  /**
   * The message reported when the field is required and nothing is chosen.
   * Absent, or empty, is this sentence, or the words registered for the page's
   * locale.
   */
  @words
  @property({ attribute: 'value-missing-message' })
  override valueMissingMessage = 'Choose one to continue.'

  /**
   * Which option is chosen, as an index, or `-1` where none is.
   *
   * Read off the listbox this renders, which owns the options and is where the
   * same two properties are implemented. Delegating rather than recomputing is
   * what keeps a composed control and the control inside it from answering
   * differently: they are one chooser to a consumer.
   */
  get selectedIndex(): number {
    return this.listbox?.selectedIndex ?? -1
  }

  /* Through this element's own value, which is the one the trigger shows and
     the form receives. Written to the listbox instead, the index changed and
     nothing else did, because the listbox tells nobody about a value it was
     given. */
  set selectedIndex(at: number) {
    this.value = this.listbox?.options[at]?.value ?? ''
  }

  /** The kind of select, as the platform names it: `select-one` or `select-multiple`. */
  get type(): string {
    return this.multiple ? 'select-multiple' : 'select-one'
  }

  /**
   * The list inside the surface, or nothing where there is no DOM to hold one.
   *
   * The optional chain is the server. `renderRoot` is a property Lit's element
   * shim does not carry, and this getter is reached from `display`, which is
   * read during `render`: without it the select throws on every server render
   * and cannot be served at all.
   *
   * The other reads of `renderRoot` here are inside callbacks the controllers
   * invoke, and a controller only runs on a connected element, so they cannot
   * be reached from the server and are left plain.
   *
   * Only once the list has upgraded. A tier of your own that never registered
   * its listbox renders an unknown element here, with none of the list's
   * methods, and calling one threw on each key. Asked of a method, which
   * happy-dom answers as a browser does, where it matches no element to
   * `:defined`.
   */
  private get listbox(): HelixHeadlessListbox | null {
    const list = this.partNamed<HelixHeadlessListbox>('listbox')
    return list && 'requestFilter' in list ? list : null
  }

  /**
   * Hears an option upgrade after it arrived. The options are this element's
   * children, which the listbox reaches through a slot and does not watch, so
   * both read them again: the listbox to select the one `value` names, and this
   * element for the words on its trigger.
   */
  protected readonly upgradeWatch = new UpgradeController(
    this,
    () => {
      this.listbox?.requestUpdate()
      this.requestUpdate()
    },
    { subtree: true },
  )

  /* The surface floats *and is in the top layer*.
   *
   * Without `showPopover` the panel is an ordinary positioned element and the
   * first ancestor with `overflow: hidden` clips it, so a select inside a
   * scrolling card is cut off where a menu in the same place is not. The two
   * are the same shape (floating panel, trigger, dismissal), which is what
   * `PopoverController` is, and having one of them is what stops the third copy
   * being subtly different.
   *
   * Held off the trigger by the controller rather than by a margin on the
   * panel. A margin is inside the box the controller measures, so it would be
   * counted once in the placement and again in the layout, and the gap would
   * change as the panel flipped above the trigger for want of room.
   *
   * Not `MixinPickerField`, which floats a picker off a text field and hands
   * the caret back to it: there is no text here, the panel hangs off the
   * trigger, and dismissal puts focus back on that. */
  protected readonly panel = new PopoverController(this, {
    anchor: () => this.partNamed('trigger'),
    /* The surface *and* the trigger.
     *
     * A control is not always one element: the button that opens this panel is
     * part of it, and a press on it is not a press outside. Scoped to the
     * surface alone, `pointerdown` on the trigger closes the panel and the
     * trigger's own `toggleOpen` reopens it on the `click` that follows, so
     * the panel can never be closed by the button that opened it.
     *
     * `DismissController` documents this exact failure and takes a list for
     * it.
     *
     * **And a sheet's backdrop**, whose own press closes the list. Counted as
     * outside, a press on it closed the list as it went down, the backdrop
     * went with it, and the press landed on the page under it: measured in
     * Chromium, a tap on the backdrop over the select's label opened the list
     * again. */
    boundary: (): readonly (Element | null | undefined)[] => [
      this.partNamed('surface'),
      this.partNamed('trigger'),
      this.sheeter?.backdrop,
    ],
    offset: () => 4,
    onDismiss: () => this.close(),
    /* The side the list landed on, for a sheet outside that draws by side,
       as Popover says it. */
    onPlace: (placement) => {
      const side = sideOf(placement)
      this.toggleState('aligned-end', placement.endsWith('-end'))
      this.toggleState('aligned-start', placement.endsWith('-start'))
      this.toggleState('placed-bottom', side === 'bottom')
      this.toggleState('placed-top', side === 'top')
    },
    open: () => this.open,
    /* Placed here instead where the list opens over the trigger, which is
       no side of it, and not at all as a sheet, which its stylesheet pins to
       the bottom edge. */
    place: () => this.position !== 'item-aligned' && !this.sheeted,
    placement: 'bottom-start',
    surface: () => this.partNamed('surface'),
  })

  /**
   * What the trigger says: the chosen options' words, or the placeholder.
   *
   * Read off the options rather than stored, because the words are the
   * consumer's content and storing a copy is storing something that goes stale
   * the moment they change it.
   *
   * **Off this element's own children, not the listbox's**, which reach the
   * listbox through a slot and so only after a render has made it: read there,
   * the first render showed the placeholder over a chosen value and waited on a
   * `slotchange`, which a declarative shadow root fires before anything listens,
   * so a hydrated select kept "Choose" for good. Nothing on a server or while
   * hydrating what one sent, which drew the placeholder too.
   *
   * **And the placeholder is a statement, so a render that cannot read the
   * words does not make it.** "Choose" means nothing is chosen. `value` is an
   * attribute and a server has it, the words are the children's and a server
   * has none, so a `<helix-select default-value="two">` served "Choose" over an
   * answer the consumer had already given: false to a reader, and false to a
   * crawler, on every select in the library's own examples. Where a value is
   * declared and the word for it cannot be read, the trigger says nothing and
   * keeps its box, which is the answer this library reaches for everywhere it
   * cannot tell empty from unknown. `firstUpdated` asks for the render that
   * fills it in.
   *
   * The placeholder still stands where there is genuinely no value, which is
   * what it is for and the one case a server can be sure of.
   *
   * **`nothing` and never `''`, which is the difference between a word that
   * arrives and one that never does.** Lit's hydration primes a child part with
   * whatever the render computed, and `''` is a primitive, so `_commitText`
   * takes the branch that assumes the server left a text node to overwrite.
   * There is none, the write lands on the closing part marker's comment data,
   * and the trigger stays empty for the life of the page: measured by
   * `check:spec:dsd`, which caught all nine of these and showed a blank select
   * beside a client's "Option Two". `nothing` primes the sentinel instead, so
   * the commit creates the text node it needs.
   */
  private get display(): string | typeof nothing {
    const chosen = new Set(this.chosen)
    const words = this.entries.filter((option) => chosen.has(option.value)).map((one) => one.text)
    if (words.length > 0) {
      /* A list in the reader's language, as React Aria writes one: `unit` and
         `short` is "A, B, C" in English and each language's own separators in
         the rest. */
      return new Intl.ListFormat(wordsLocale(this), { style: 'short', type: 'unit' }).format(words)
    }
    return this.value !== '' && !this.childrenKnown && !this.items ? nothing : this.placeholder
  }

  /** The chosen options, in the order they appear. None on a server or while hydrating, and none for `items`. */
  private get chosenOptions(): HelixHeadlessOption[] {
    if (this.items) {
      return []
    }
    const chosen = new Set(this.chosen)
    return optionsAmong(this.knownChildren).filter((option) => chosen.has(option.value))
  }

  /**
   * The chosen values, read against the options' values, so an option whose
   * value holds a comma is one value. See `chosenValues`.
   */
  private get chosen(): string[] {
    return chosenValues(
      this.value,
      new Set(this.entries.map((option) => option.value)),
      this.multiple,
    )
  }

  /** `items` as the list reads them, built once per array. */
  private data: { from: readonly DataOptionItem[]; options: DataOption[] } | undefined

  /**
   * Every option the select reads, in order: the records of `items`, or the
   * option elements among its children.
   */
  private get entries(): readonly { disabled: boolean; text: string; value: string }[] {
    if (!this.items) {
      return optionsAmong(this.knownChildren)
    }
    if (this.data?.from !== this.items) {
      this.data = { from: this.items, options: dataOptions(this.items) }
    }
    return this.data.options
  }

  /**
   * What the trigger shows, behind a seam: what `value-content` draws for the
   * chosen options, or their words, or the placeholder.
   */
  protected renderValue(): unknown {
    const chosen = this.chosenOptions
    return this.valueContent && chosen.length > 0 ? this.valueContent(chosen) : this.display
  }

  /** Where the highlight goes when the list opens, set by the key that opened it. */
  /* `none` where a pointer opened it: no option lights until one is pointed at, as Menu has it (December 14, 2026). */
  private opening: 'first' | 'last' | 'none' | 'selected' = 'selected'

  /**
   * The values of the options seen on the last update, so an option that
   * leaves can be told apart from one that has not arrived yet.
   */
  private seen = new Set<string>()

  /**
   * Hears an option's words change, which no slot reports, and the host's
   * `aria-labelledby` change, which `triggerNames` reads.
   *
   * The trigger shows the chosen option's words, read at render time. A slot
   * reports an option arriving or leaving and says nothing when the text of
   * one already there changes, so a relabeled option left the old words on the
   * trigger. `label` and `value` are attributes that change the words too.
   *
   * Made on connection, there being no `MutationObserver` on a server.
   */
  private watchers: MutationObserver[] = []

  /** A link option, once followed, closes the panel as a choice does. */
  private readonly handleLinkFollowed = (event: Event): void => {
    afterLinkFollowed(event, () => this.requestOpen(false))
  }

  override connectedCallback(): void {
    super.connectedCallback()
    auditChildren(this, 'option', 'option', 'it offers no choices')
    auditChildren(this, 'listbox', 'listbox', 'its panel has no working list', true)
    this.addEventListener('helix-before-select', this.handleLinkFollowed)
    const words = new MutationObserver(() => this.requestUpdate())
    words.observe(this, {
      attributeFilter: ['label', 'value'],
      characterData: true,
      childList: true,
      subtree: true,
    })
    const naming = new MutationObserver(() => this.requestUpdate())
    naming.observe(this, { attributeFilter: ['aria-labelledby'] })
    this.watchers = [words, naming]
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.stopAligning()
    this.removeEventListener('helix-before-select', this.handleLinkFollowed)
    for (const watcher of this.watchers) {
      watcher.disconnect()
    }
    this.watchers = []
  }

  /**
   * Puts the open list over the trigger, with the option it opened on where
   * the trigger is, for `position="item-aligned"`.
   *
   * Measured once the list has drawn and scrolled to that option, and again as
   * the page scrolls or the window changes size. The offset of the option in
   * the list is read from the boxes on screen and divided by the list's scale,
   * since a styled list opens from a little under full size. Written as the
   * floating controller writes a position, so the same entrance runs and the
   * controller takes it back on close.
   */
  private readonly alignOver = (): void => {
    const surface = this.partNamed('surface')
    const trigger = this.partNamed('trigger')
    if (!this.open || this.position !== 'item-aligned' || this.sheeted || !surface || !trigger) {
      return
    }
    const margin = 8
    const at = trigger.getBoundingClientRect()
    surface.style.setProperty('--floating-anchor-inline-size', `${Math.round(at.width)}px`)
    surface.style.setProperty(
      '--floating-available-block-size',
      `${Math.max(0, window.innerHeight - margin * 2)}px`,
    )
    /* The option the list opened on, kept, so a page scrolled while the
       reader arrows through the list does not move it under them. */
    const shown = optionsAmong(this.knownChildren).filter((option) => !option.hidden)
    this.alignedTo ??= shown.find((one) => one.active) ?? this.chosenOptions[0] ?? shown[0]
    const option = this.alignedTo
    const box = surface.getBoundingClientRect()
    const scale = surface.offsetHeight > 0 ? box.height / surface.offsetHeight : 1
    const row = option?.getBoundingClientRect()
    const { left, top } = over({
      margin,
      option: row
        ? { height: row.height / scale, top: (row.top - box.top) / scale }
        : { height: 0, top: 0 },
      panel: { height: surface.offsetHeight, width: surface.offsetWidth },
      rtl: isRtl(this),
      trigger: at,
      viewport: { height: window.innerHeight, width: window.innerWidth },
    })
    for (const [edge, value] of [
      ['bottom', 'auto'],
      ['left', '0'],
      ['right', 'auto'],
      ['top', '0'],
    ] as const) {
      surface.style.setProperty(edge, value, 'important')
    }
    surface.style.position = 'fixed'
    surface.style.translate = `${left}px ${top}px`
    surface.setAttribute('data-placed', '')
  }

  /** The option the open list was put over the trigger by. */
  private alignedTo: HelixHeadlessOption | undefined = undefined

  /** Stops following the page, once the list over the trigger closes. */
  private stopAligning(): void {
    window.removeEventListener('resize', this.alignOver)
    window.removeEventListener('scroll', this.alignOver, { capture: true })
  }

  /** Opens the list with the highlight where the opening key says. */
  private openAt(where: 'first' | 'last' | 'selected'): void {
    this.opening = where
    this.requestOpen(true)
  }

  /** Puts focus on the trigger, which is what a toolbar moving its stop here asks. */
  override focus(options?: FocusOptions): void {
    this.partNamed('trigger')?.focus(options)
  }

  /** Closes the list and puts focus back where it came from. */
  private close(): void {
    if (!this.open) {
      return
    }
    this.requestOpen(false)
    // Back to the trigger, because focus is inside a panel that is going away
    // and a reader who loses it lands at the top of the document.
    this.partNamed('trigger')?.focus()
  }

  private readonly handleChange = (event: Event): void => {
    /* From the event, not from the listbox.
     *
     * The event carries the value being *proposed*, and it is dispatched before
     * it is applied, which is what makes it refusable. Reading the listbox here
     * reads the value it still holds: one choice behind, and on the first
     * choice nothing at all.
     *
     * `.value` going down to the listbox does not change that. It is a seed and
     * a correction rather than a claim of ownership, and the listbox applies its
     * own changes unless somebody refuses them, so its value catches up after
     * this handler and never before it. */
    const next = (event as CustomEvent<{ value: string }>).detail.value
    /* Nothing happens on a refusal.
     *
     * Without this return the panel closes and a native `change` goes out
     * whether or not the change was taken, so a consumer calling
     * `preventDefault()` on `helix-change` keeps the old value, watches the
     * select shut as though it had been chosen, and tells the form it moved. */
    if (!this.requestValue(next)) {
      /* Refused in the list too, or it marks the option this does not hold. */
      event.preventDefault()
      event.stopPropagation()
      return
    }
    /* Closed on a choice, unless more than one can be made: a multi-select that
       shut after each pick would be a control the reader has to reopen to use
       again. */
    if (!this.multiple) {
      this.close()
    }
    /* The listbox's request is stopped and this element's own has already gone
       out, from `requestValue` above: two elements announcing one choice is
       what a consumer would have to deduplicate.

       And no `change` is dispatched here. `requestValue` announces `input` and
       `change` through the mixin, the way every other discrete control does, so
       a second one from this line is a second `change` per choice: measured on
       the styled tier at three, one from the mixin, one from here, and one from
       the listbox before it was stopped. */
    event.stopPropagation()
  }

  /**
   * The keys of the closed trigger.
   *
   * Letters choose without opening, the way a native `<select>` and React
   * Aria's Select do, so a reader who knows the answer types it. A Space in the
   * middle of those letters is one of them. With `multiple`, a letter opens the
   * list on the match instead, because adding to a set is a choice the reader
   * makes in the list. ArrowLeft and ArrowRight choose the option before and
   * after the chosen one, the other way round on a right-to-left page.
   */
  private readonly handleTriggerKeydown = (event: KeyboardEvent): void => {
    const listbox = this.listbox
    if (typesCharacter(event) && (event.key !== ' ' || listbox?.typing)) {
      event.preventDefault()
      const match = listbox?.typeaheadTo(event.key)
      if (match === undefined) {
        return
      }
      if (this.multiple) {
        this.opening = 'selected'
        this.requestOpen(true)
      } else {
        this.choose(match)
      }
      return
    }
    /* The option before or after the chosen one, as React Aria's Select and a
       native select on Windows step. **The key pointing where the line runs
       takes the next one**, which is `inlineStep`'s rule for every horizontal
       pair here: on a right-to-left page ArrowLeft goes on. Before this,
       ArrowRight went on in either direction, so a closed select on an Arabic
       page moved against every other control on the line. */
    const step = inlineStep(this, event.key)
    if (step !== 0 && !this.multiple && !(event.altKey || event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      const reachable = this.items
        ? this.entries.filter((option) => !option.disabled)
        : (listbox?.options.filter((option) => !option.hidden && !option.disabled) ?? [])
      const next =
        reachable[Math.max(0, reachable.findIndex((one) => one.value === this.value) + step)]
      if (next) {
        this.choose(next.value)
      }
      return
    }
    const opens: Record<string, 'first' | 'last' | 'selected'> = {
      ' ': 'selected',
      ArrowDown: 'selected',
      ArrowUp: 'last',
      End: 'last',
      Enter: 'selected',
      Home: 'first',
    }
    const where = opens[event.key]
    if (where !== undefined) {
      event.preventDefault()
      if (isHeldPress(event)) {
        return
      }
      /* ArrowUp opens on the chosen option where there is one, and on the
         last where there is none, which is where Up from nothing goes. */
      this.openAt(
        where === 'last' && event.key === 'ArrowUp' && this.value !== '' ? 'selected' : where,
      )
    }
  }

  /**
   * Chooses from the closed trigger, and says the choice on Apple devices.
   *
   * The trigger is named by the label and the chosen words, so a choice made
   * on it renames the control in focus. VoiceOver does not read a name that
   * changes under focus, so a reader there heard nothing as a letter or an
   * arrow changed the answer. The words are said in a live region, as React
   * Aria says a combobox's choice for VoiceOver alone, since other screen
   * readers read the new name.
   */
  private choose(value: string): void {
    if (this.requestValue(value) && onApple()) {
      this.status.say(String(this.display))
    }
  }

  /**
   * Tab closes the list and lets focus move on, as a native `<select>` does.
   *
   * Measured before this: Tab moved focus to the next control and left the
   * panel open over the page, because the panel closes on a press outside or
   * on Escape and nothing closed it when focus left.
   */
  private readonly handleListKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Tab' && this.open) {
      this.requestOpen(false)
    }
  }

  /**
   * Takes `<helix-option selected>` as the default value, and an option that
   * has left out of the value.
   *
   * The first is what a native `<select>` does with `<option selected>`, and
   * what `Option.defaultSelected` says: a form reset returns to it. A
   * `default-value` on the select wins.
   *
   * The second keeps the trigger and the form in agreement. Measured before
   * this: removing the chosen option made the trigger say "Choose" while the
   * form still submitted the removed value. Only an option seen before is
   * dropped, so a value set ahead of options that load later is kept.
   */
  private reconcileOptions(): void {
    /* Off this element's own children, as `display` reads its words, so the
       two cannot disagree about which options exist. */
    const options = this.entries
    if (!this.items && this.defaultValue === '' && !this.hasAttribute('default-value')) {
      const declared = optionsAmong(this.knownChildren)
        .filter((option) => option.defaultSelected)
        .map((option) => option.value)
      if (declared.length > 0) {
        this.defaultValue = this.multiple ? declared.join(',') : (declared.at(-1) ?? '')
      }
    }
    const present = new Set(options.map((option) => option.value))
    /* Read against the options that were there as well, so a removed option
       whose value holds a comma is still read as one value. */
    const held = chosenValues(this.value, new Set([...present, ...this.seen]), this.multiple)
    const gone = held.filter((value) => this.seen.has(value) && !present.has(value))
    this.seen = present
    if (gone.length > 0) {
      this.value = held.filter((value) => !gone.includes(value)).join(',')
    }
  }

  /** Reports the answer and the verdict on it. */
  private sync(): void {
    /* Several answers as several entries, the way a native `<select multiple>`
       sends them; see `reportValues`. One answer as the string it is, since
       a single option's value may hold a comma. */
    if (this.multiple) {
      reportValues(internalsOf(this), this.name, this.chosen)
    } else {
      internalsOf(this).setFormValue(this.value === '' ? null : this.value)
    }
    this.reportRequired(this.value === '', this.valueMissingMessage, 'trigger')
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    hostAria(internalsOf(this), { label: this.label })
    if (this.childrenKnown || this.items) {
      this.reconcileOptions()
    }
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    /* The attribute means nothing to a host that cannot take focus itself, so the
       trigger takes it, as `focus()` does. */
    if (this.hasAttribute('autofocus')) {
      this.focus()
    }
    this.finishHydration()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.sync()
    this.linkHost()
    /* The list's `error` on the host too, as Combobox says it, so a page
       styles the whole control from it. */
    this.toggleState('error', Boolean(this.errorText))
    /* Recorded here, from what `select/sheet` decided as the list opened, so
       the select that documents both states is the one that records them. */
    this.toggleState('sheet', this.sheeted)
    this.toggleState('dragging', this.sheeter?.dragging ?? false)
    if (this.presentation !== 'popover' && !this.sheeter) {
      auditEntry(
        this,
        'presentation',
        'select/sheet',
        'its list opens as a popover',
        () => this.presentation !== 'popover' && !this.sheeter,
      )
    }
    /* The panel follows `open` through the controller, which reads it after
       every update. What is left here is what only this element knows. */
    if (this.open) {
      /* Into the list, which is where the keyboard has to be for the arrows to
         mean anything. The listbox delegates focus, so this lands on the list
         inside it rather than stopping at the listbox element, which is not
         itself focusable.
       *
       * Only on the update that opened it. `updated` runs for any change while
       * the panel is up, a filter keystroke or a value arriving, and moving
       * focus on each of those is a focus thief. */
      if (changed.has('open')) {
        /* On the chosen option, or where the opening key says, and never on a
           highlight left over from the last time the list was open. */
        this.listbox?.highlight(this.opening)
        this.opening = 'selected'
        this.listbox?.focus()
        if (this.position === 'item-aligned' && !this.sheeted) {
          this.alignedTo = undefined
          void this.listbox?.updateComplete.then(() => this.alignOver())
          window.addEventListener('resize', this.alignOver)
          window.addEventListener('scroll', this.alignOver, { capture: true, passive: true })
        }
      }
    } else {
      this.stopAligning()
      /* The side is the open list's, so a closed one sits on neither. Measured
         before this: `:state(placed-bottom)` still matched after a press
         outside closed the list. */
      this.toggleState('aligned-end', false)
      this.toggleState('aligned-start', false)
      this.toggleState('placed-bottom', false)
      this.toggleState('placed-top', false)
      /* The filter goes with a close. Without this a filterable select reopens
         still narrowed by the old needle, with `hidden` still written on the
         options it ruled out, so the second use of the control starts from the
         first one's leftovers. Closing is where a search ends. */
      this.listbox?.requestFilter('')
    }
  }

  /**
   * The list the trigger opens, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can render its own
   * list, wrap this one, or pass it a property the base does not know about,
   * without reimplementing the whole template. The tag is interpolated rather
   * than written, so `tier` resolves it: this renders the base listbox, and a
   * styled subclass that sets `tier` renders the styled one from the same
   * template.
   */
  protected renderListbox(): TemplateResult {
    /* An option arriving or leaving changes no property, so the slot's
       `slotchange` is what schedules the update that rereads the trigger's
       words. A comment here and not in the template, which would ship it. */
    return html`<${this.tag('listbox')}
      empty-text=${this.emptyText}
      no-results-text=${this.noResultsText}
      loading-text=${this.loadingText}
      ?loading=${this.loading}
      error-text=${this.errorText || nothing}
      part="listbox"
      exportparts="empty: listbox-empty, error: listbox-error, feedback: listbox-feedback,
        filter-icon: listbox-filter-icon, filter-mark: listbox-filter-mark, hint: listbox-hint,
        items: listbox-items, label: listbox-label, live: listbox-live, loading: listbox-loading,
        search: listbox-search, search-field: listbox-search-field,
        voice: listbox-voice, voice-level: listbox-voice-level, voice-level-canvas: listbox-voice-level-canvas, voice-listening: listbox-voice-listening, voice-status: listbox-voice-status, voice-where: listbox-voice-where"
      .value=${this.value}
      ?multiple=${this.multiple}
      ?filterable=${this.filterable}
      .items=${this.items}
      manual
      aria-label=${this.listName || this.listLabel || nothing}
      @keydown=${this.handleListKeydown}
      .chosenAgain=${() => this.close()}
      @helix-before-change=${this.handleChange}
      @change=${this.stopInner}
      @input=${this.stopInner}
    >
      <slot @slotchange=${() => this.requestUpdate()}></slot>
    </${this.tag('listbox')}>`
  }

  /**
   * The caret saying the control opens, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting; and a method, so the
   * tier above replaces it by overriding. Those answer different people: the
   * slot is for the page and the method is for whoever is building the styled
   * layer, and a fallback with only the first is one a tier can restyle and
   * cannot change.
   */
  protected renderIndicator(): TemplateResult {
    return html`<slot name="indicator">
      <svg part="indicator" fill="currentColor" width="1em" height="1em" viewBox=${caretDown.viewBox} aria-hidden="true">
        ${unsafeSVG(caretDown.content)}
      </svg>
    </slot>`
  }

  /**
   * What names the list once it opens, read through core's `hostWords` in
   * the order a browser names the host: its `aria-labelledby`, its
   * `aria-label`, the `label`, then a `<label>` for it.
   *
   * **Words rather than a reference**, because the list is inside another
   * element's shadow root and neither an IDREF nor the host's labels reach it.
   * Read as the list renders, which opening it makes happen, so a label
   * changed while the list is closed is read when it next opens. Without the
   * last two routes a Select named by a `<label for>` opened onto a listbox
   * with no name, which the missing-name warning reported.
   */
  private get listName(): string {
    return hostWords(this, this.label)
  }

  /**
   * What names the trigger: the label, then the choice.
   *
   * **A button is named by its label alone**, and what it shows is not read:
   * the `<label for>` wins over the button's own text. Read from Chromium's
   * tree, a Select showing "Spanish" was a button named "Language", with the
   * choice in no name or value, so a reader never heard what was chosen. A
   * native `<select>` says both, and this names the trigger by both, the label
   * and then the value, in that order.
   *
   * A consumer's own `aria-labelledby` on the host wins, and so does a
   * `<label>` that names the host where there is no `label`. Both are carried
   * to the trigger by `AriaForwardController`, which reads the value after
   * them, so nothing is written here to fight it.
   */
  private get triggerNames(): string | typeof nothing {
    const outside = labelsOf(this).length > 0 && !this.labeled
    if (this.hasAttribute('aria-labelledby') || outside) {
      return nothing
    }
    return this.labeled ? `${this.labelId} value` : 'value'
  }

  protected override render(): TemplateResult {
    /* `end` before the indicator, not after it. The caret is the affordance
       saying the control opens, so it stays the last thing in the trigger
       whatever else is put in front of it.

       The indicator slot has a fallback: without one a select written without
       a hand-slotted icon draws no mark at all saying it opens. A caret is the
       mark, and slotting anything replaces it, which is this library's rule
       for a content property. */
    return html`${this.renderLabel()}
      <button
        part="trigger"
        id=${this.controlId}
        type="button"
        aria-labelledby=${this.triggerNames}
        aria-haspopup="listbox"
        aria-expanded=${this.open ? 'true' : 'false'}
        aria-describedby=${this.describedBy ?? nothing}
        aria-invalid=${this.invalidity ?? nothing}
        tabindex=${this.focusable ? nothing : '-1'}
        ?disabled=${this.isDisabled}
        @click=${(event: MouseEvent) => {
          /* A mouse, pen or touch click counts its presses; Enter and Space send one with none. */
          if (!this.open && event.detail > 0) {
            this.opening = 'none'
          }
          this.toggleOpen()
        }}
        @keydown=${this.handleTriggerKeydown}
      >
        <slot name="start"></slot>
        <span part="value" id="value" dir="auto" ?data-placeholder=${this.chosen.length === 0}>${this.renderValue()}</span>
        <slot name="end"></slot>
        ${this.renderIndicator()}
      </button>

      ${this.sheeter?.drawSheet('backdrop') ?? nothing}
      <div part="surface" popover="manual" ?hidden=${!this.open}>
        ${this.sheeter?.drawSheet('grip') ?? nothing}${this.renderListbox()}
      </div>
      ${this.renderHint()}${this.renderFeedback()}${drawStatus(this.status)}
      ${drawAutofill({
        autocomplete: this.autocomplete,
        disabled: this.isDisabled || this.readOnly,
        multiple: this.multiple,
        onFill: (value) => this.requestValue(value),
        options: this.entries,
        value: this.value,
      })}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-select': HelixHeadlessSelect
  }
}
