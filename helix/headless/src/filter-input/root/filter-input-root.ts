import {
  AriaForwardController,
  auditChildren,
  composing,
  countLabel,
  customElement,
  DelayController,
  drawIcon,
  drawStatus,
  formatWords,
  HelixFormElement,
  holdCaret,
  howToRegister,
  internalsOf,
  LayoutMotionController,
  MixinControllerOpen,
  MixinControllerValue,
  MixinField,
  MixinTokens,
  MixinVoice,
  PopoverController,
  placedStates,
  reportRuntime,
  restoreValue,
  SPOKEN_RULE,
  StatusController,
  scrollItemIntoView,
  timeConverter,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import {
  completeTerm,
  currentField,
  currentTerm,
  type FilterSource,
  type FilterSuggestion,
  suggests,
  tokenEntry,
} from '@fusion.dev/helix-core/filter-text'
import { x } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { HelixHeadlessFilterChip } from '../chip/filter-chip.js'
import { type FacetDetail, HelixBeforeFacetEvent, HelixFacetEvent } from '../events/index.js'
import { HelixHeadlessFilterField } from '../field/filter-field.js'
import { type FilterGrammarField, readFilterText } from '../grammar.js'
import {
  type BoundTable,
  facetOf,
  filterableColumns,
  filtersAfter,
  isBoundTable,
  tableFields,
  tableSource,
} from '../table.js'

/**
 * A picker that holds what is ticked for its fields, which is what `FilterMenu`
 * is.
 *
 * **By shape rather than by class**, because the picker has an entry of its
 * own, `filter-input/menu`, so a field that never shows one does not carry
 * `Menu` with it. Importing the class here to test it would put it back into
 * every field.
 */
interface FieldPicker extends Element {
  apply(field: string, values: readonly string[], operator?: string): boolean
  readonly fields: readonly HelixHeadlessFilterField[]
}

/** Whether an element is a picker of fields. */
const picks = (element: Element): element is FieldPicker =>
  typeof (element as Partial<FieldPicker>).apply === 'function' &&
  Array.isArray((element as Partial<FieldPicker>).fields)

/** A token that answers a request to go, which is what `Tag` is. */
type DismissibleToken = Element & { dismiss(): boolean }

/** Whether a slotted token can be asked to remove itself. */
const asksToGo = (node: Element | undefined): node is DismissibleToken =>
  typeof (node as Partial<DismissibleToken> | undefined)?.dismiss === 'function'

/** A suggestion the panel can highlight and press, which is what `Option` is. */
type SuggestionOption = HTMLElement & {
  active: boolean
  disabled: boolean
  select(): void
  selectionFollowsActive?: boolean
  value: string
}

/**
 * Whether a slotted node is an option.
 *
 * **By shape rather than by tag name, and that is not laziness.** Each tier
 * registers its own option under its own name, and a consumer is free to
 * subclass either; a name test would answer no to two of the three. What the
 * panel needs of a suggestion is exactly what is checked here.
 */
const isOption = (node: Element): node is SuggestionOption => 'active' in node && 'value' in node

/**
 * @summary A text field for filters, with the active filters shown in it as tokens.
 *
 * @description
 * Tokens are your own elements, slotted in. A filter can be a facet with a
 * prefix, a saved query, or a range, and these belong to your model, so the
 * element does not render tokens from a list of strings. Combobox works the
 * other way: its tokens show a selection it owns, drawn from the options it was
 * given.
 *
 * `value` is the typed text. Every keystroke fires `input` with the text on the
 * element, so a table can narrow as the user types. Backspace in an empty field
 * fires `helix-dismiss` on the last token, the same event its remove control
 * fires, so one handler covers the pointer and the keyboard.
 *
 * **What a form receives.** The text under `name`, and then one more entry
 * under `name` for each token, in the order the tokens stand:
 *
 * | Token | Entry |
 * |---|---|
 * | Any element with a `value` attribute | The value as written: `saved:mine` |
 * | `FilterChip` with `name` and values | `status:open,pending` |
 * | The same, with `operator="none"` (what a typed `-status:` makes) | `-status:open,pending` |
 * | The same, with any other `operator` except `any` | `created[after]:2024` |
 * | A token with neither | Nothing |
 *
 * The values are the chip's text outside its `field` and `operator` slots,
 * with the spaces around each comma removed. A server splits an entry at its
 * first colon, reads a leading `-` as the negation, and reads a word in
 * brackets before the colon as the comparison.
 *
 * **Keyboard.** Focus stays in the text, which is the field's one tab stop. The
 * text names the highlighted suggestion as its `aria-activedescendant`, and the
 * arrow keys reach the tokens.
 *
 * | Key | What it does |
 * |---|---|
 * | Enter | Presses the highlighted suggestion. With none highlighted, reads the typed filters into chips, or submits the form when there are none. |
 * | Down, Up | Moves the highlight through the suggestions, wrapping, and opens the panel. |
 * | Home, End | Highlights the first or the last suggestion while the panel is open. |
 * | Escape | Closes the panel and stops there, so a dialog around the field stays open. With the panel closed, empties the text. In an empty field, does nothing, so the page hears it. |
 * | Backspace | In an empty field, asks the last token to go. |
 * | Left | With the caret at the start of the text, moves to the last token's remove button. Right on a right-to-left page. |
 * | Left, Right on a token | Move between the tokens, and past the last back to the text. |
 * | Delete, Backspace on a token | Asks the token to go. |
 *
 * **Typed filters.** The field parses only the fields you declare. Write
 * `FilterField` elements, usually inside the `FilterMenu` slotted into `start`,
 * so the picker and the text share one set. On Enter, the field reads the text
 * against them, and a paste is read the same way as soon as it lands.
 * `disposition:refunded,settled` and `-disposition:refunded` fire
 * `helix-before-facet` and `helix-facet` exactly as ticking those values in the
 * picker would, and the parsed text is removed. Everything else stays, so `refund tuesday
 * disposition:settled` is a filter and a search at once. Helix defines the
 * punctuation and you define every word. `grammar.ts` has the full rule, so
 * read it before you rely on it. A field with no `FilterField` in it parses
 * nothing.
 *
 * A field whose values cannot be listed, such as `assignee:ada`, goes directly
 * inside this element, outside the menu. It is not assigned to a slot, so
 * nothing draws it and the menu has no page for it, and the grammar still reads
 * it.
 *
 * **The picker has an entry of its own.** A picker written without it is
 * reported once the page has loaded, with the entry to add.
 *
 * **Suggestions.** Slot options into `suggestions` and the field shows them,
 * moves through them with the arrow keys, and presses one on Enter. The option
 * fires its own `helix-before-select`, and you decide what choosing it means. Keys
 * before a colon and values after it use the same panel with different
 * contents. `filter-suggestions` narrows the panel to the options whose words
 * hold the term at the caret, after its colon, ignoring case and accents, and
 * hides the rest. `readFilterText` is exported so you can narrow it yourself
 * against partly typed text. While the panel is open, a reader hears how many
 * suggestions it offers. The panel opens when it has options and closes when it has
 * none, and a choice does not close it, so after picking a key you see its
 * values next. Use `selectionStart` and `setSelectionRange` to write a
 * completion back and put the caret after it, or the next parse reads the wrong
 * term.
 *
 * **Suggestions from a source.** Set `source` to a function, and the field asks
 * it for suggestions as the text changes and draws them as options in the
 * panel. It is given the term at the caret, the field the term is a value of,
 * the whole text, and an `AbortSignal`, and returns the suggestions or a
 * promise of them. `filter-delay` waits for typing to rest before asking, and
 * a later keystroke aborts a request still out. While a promise is pending, the
 * panel shows `loading-text` and a screen reader hears it, then the count.
 * Choosing a suggestion writes its value over the term at the caret, and a
 * finished `field:value` is read into a chip as Enter would. Cancel its
 * `helix-before-select` to write it yourself.
 *
 * ```js
 * filter.source = async ({ field, term, signal }) => {
 *   const response = await fetch(`/values?field=${field}&q=${term}`, { signal })
 *   return response.json()
 * }
 * ```
 *
 * **State.** Three things have three different owners:
 *
 * - `value` is the text. The user types, the element applies it, and `input`
 *   reports it. Setting `value` seeds or corrects the text, and the next
 *   keystroke overwrites it, even in React. To control the value, cancel
 *   `helix-before-change` and write the value you want, as with every field in
 *   this library. `default-value` seeds the field.
 * - `open` is the suggestions panel. Cancel `helix-before-open` or
 *   `helix-before-close` to control it, and use `default-open` to seed it.
 * - Tokens are your elements in a slot and hold no state. A `FilterChip` naming a
 *   declared field works differently, because the picker holds what is ticked
 *   and removing the chip alone would leave its value ticked in the hidden
 *   menu. Its dismissal is treated as the field being filtered by nothing, so
 *   it fires `helix-before-facet` like every other change, and the chip goes
 *   when the filter goes. Set `chips` and the field adds, updates, and removes
 *   those chips itself, from every `helix-facet`.
 *
 * **The suggestions you write are an import of their own.** In development, a
 * field holding an option nobody registered says so once the page has loaded,
 * with the line to add. The options `source` gives are drawn as Option too, and
 * need the Option import as well.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases SearchField, FacetInput, TokenInput
 * @use Several filters that narrow a list or a table, each shown in the field as a token.
 * @instead combobox - One value from a long list, found by typing.
 * @instead input - A single line of text, such as a search term.
 * @instead find - Words you find in content, moving among the matches.
 * @anatomy label
 * @anatomy chip
 * @anatomy control
 * @practice {suggesting} Import Option beside Filter Input for anything in `suggestions`. - A suggestion is an option, the Option family's, which the field does not register.
 * @practice {picking} Import the Filter Input `menu` entry to write a `FilterMenu`. - `FilterMenu` draws its pages with Menu, which the family's own entry leaves out.
 * @practice {dismissing} Remove a token in `tags` from your markup when it asks to go. - The field only sends the request, from the remove button or from Backspace.
 * @documentation https://fusion.dev/design/components/filter-input
 *
 * @slot clear-icon - Replaces the cross on the clear button, under `clearable`.
 * @slot end - Content after the text, such as a count or a control.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - Help under the control, for content richer than the `hint` text.
 * @slot label - The label, for content richer than the `label` text.
 * @slot loading - What the panel shows while `loading` is set, for content richer than `loading-text`.
 * @slot no-results - What the panel shows when `filter-suggestions` hides every suggestion, for content richer than `no-results-text`.
 * @slot start - Content before the text, such as a search icon.
 * @slot suggestions - Suggestions for what to type next, as `Option`s and `Option.Group`s.
 * @slot tags - The active filters, as `FilterChip`s or `Tag`s.
 *
 * @event {Event} change - Fired from the input when the user finishes editing the text.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired as the text changes. Cancelable: call `preventDefault()` to keep the current text.
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before the suggestions close. Cancelable: call `preventDefault()` to keep them open.
 * @event {HelixBeforeFacetEvent} helix-before-facet - Fired when a filter is about to change, whether it was typed, picked, or removed. Cancelable: call `preventDefault()` to leave the text and the chip as they were.
 * @event {HelixBeforeListenEvent} helix-before-listen - The dictation button was pressed. Cancelable: cancel it to keep the field from listening.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before the suggestions open. Cancelable: call `preventDefault()` to keep them closed.
 * @event {HelixBeforeSelectEvent} helix-before-select - Fired by an option in `suggestions` when it is chosen, and bubbles out of the field. Cancelable: call `preventDefault()` to stop other listeners acting on it. The field takes no action on an option you slotted, and you decide what it does. A suggestion from `source` is written over the term at the caret unless you cancel it.
 * @event {HelixDismissEvent} helix-dismiss - Fired when the user removes a token with its remove button or with Backspace in an empty field. A `FilterChip` that names a declared field sends `helix-before-facet` instead. Cancelable: call `preventDefault()` to keep the token.
 * @event {HelixFacetEvent} helix-facet - Fired after a filter changes, with the field's values now in force. Draw the chip from it, or set `chips`.
 * @event {HelixListenEvent} helix-listen - Dictation settled on a phrase and put it in the field, after the field's own `input`.
 * @event {Event} input - Fired when the text changes.
 * @event {ToggleEvent} toggle - Fired when the suggestions panel opens or closes, with `newState` and `oldState`.
 *
 * @csspart clear - The button that empties the field.
 * @csspart control - The input itself.
 * @csspart empty - Shown in the panel when `filter-suggestions` hides every suggestion.
 * @csspart feedback - The error message under the field.
 * @csspart field - The box that holds everything.
 * @csspart hint - The help text under the field, shown while there is no error.
 * @csspart label - The label above the field.
 * @csspart lead - The box before the text that holds the `start` slot.
 * @csspart live - The live region that says how many suggestions the open panel offers. It is rendered from the first time the panel opens with suggestions. Visually hidden in the styled tier.
 * @csspart loading - Shown in the panel while the suggestions load: while `loading` is set, or a request to `source` is out.
 * @csspart rest - The count of tokens that did not fit. It is a `<button>` with `expandable` and a `<span>` without it.
 * @csspart surface - The floating panel the suggestions sit in.
 * @csspart tags - The row the tokens sit in.
 * @csspart voice - The dictation button, under `voice`.
 * @csspart voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart voice-listening - The dictation button while it listens. Set alongside `voice`.
 * @csspart voice-status - What a screen reader hears as dictation starts and stops, drawn for no one else.
 * @csspart voice-where - Where the voice is sent while the engine sends it off the device: a cloud and "Your voice is sent to {company} while you speak." Set alongside `voice`.
 *
 * @cssstate aligned-start - While the suggestions line up with the start of the field.
 * @cssstate invalid - The field has an error to show, from the browser's validation or from your `feedback`.
 * @cssstate listening - While the field listens for dictation. The element sets `--dictation-level` on itself meanwhile, from 0 to 1, for a meter.
 * @cssstate loading - While `loading` is set, or a request to `source` is out.
 * @cssstate no-results - `filter-suggestions` hid every suggestion, and `no-results-text` or the `no-results` slot says so.
 * @cssstate open - The suggestions are open.
 * @cssstate placed-bottom - While the suggestions sit below the field.
 * @cssstate placed-top - While the suggestions sit above the field, where there was no room below.
 * @cssstate voice-sent - While the field listens through an engine that sends the voice off the device, when `voice-where` shows.
 */
@customElement('helix-headless-filter-input')
export class HelixHeadlessFilterInput extends MixinVoice(
  MixinControllerOpen(MixinTokens(MixinControllerValue(MixinField(HelixFormElement)))),
) {
  protected static override markRules = [SPOKEN_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-filter-input': { clearLabel: 'Leeren' } })`.
   */
  static words = 'helix-filter-input'

  /**
   * Sliding the filters to their new places as they come and go: one arriving
   * fades in, one leaving fades where it was, and the rest close up. Timed by
   * `--filter-input-move-duration` and `--filter-input-move-easing`, which this tier never
   * sets, so it moves nothing until a stylesheet does.
   */
  protected readonly motion = new LayoutMotionController(this, {
    arriveIntoEmpty: true,
    items: () =>
      (this.tokens?.assignedElements() ?? []).filter(
        (one): one is HTMLElement => one instanceof HTMLElement,
      ),
    leaving: () => this.partNamed('field'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--filter-input-move-duration'),
        easing: style.getPropertyValue('--filter-input-move-easing'),
      }
    },
  })

  /* The description names ids in the consumer's tree and the control is in this
     shadow root, so it is carried down as an element. See `Input`. */
  protected readonly aria = new AriaForwardController(this, {
    target: () => this.partNamed('control'),
  })

  /** Typed, so every keystroke is announced. See `announcesInput`. */
  protected override readonly announcesInput = true

  /**
   * What the browser may autofill in the field, as an HTML `autocomplete`
   * token. `off` by default, since a filter offers its own suggestions and the
   * browser's form history would open a second list over them.
   */
  @property()
  autocomplete = 'off'

  /**
   * Whether the field keeps a `FilterChip` for each filter in its `tags` slot,
   * from the `helix-facet` events it hears.
   *
   * Off, you build the chips, which is what you do when your own model holds
   * the filters. On, a filter typed, picked, or changed adds or updates the
   * chip for its field, one with no values takes it away (unless its
   * comparison takes none, such as "is empty"), and removing the chip clears
   * the filter. A `helix-before-facet` you cancel changes no chip.
   *
   * The chips are elements the field adds to its own children, so leave this
   * off where a framework renders those children and would remove them.
   */
  @property({ type: Boolean })
  chips = false

  /**
   * Shows a button that empties the field.
   *
   * The text only. The tokens are the consumer's markup and this element is not
   * entitled to take them out of the document, which is the same reason
   * `hideOverflow` marks the ones over the cap `hidden` rather than removing
   * them.
   */
  @property({ type: Boolean })
  clearable = false

  /**
   * The name of the clear button, read by screen readers. The button shows only
   * an icon.
   */
  @words
  @property({ attribute: 'clear-label' })
  clearLabel = 'Clear'

  /**
   * How long typing rests before `source` is asked, in milliseconds. A delay
   * sends one request for a word in place of one for each letter. The arrow
   * keys and Enter ask at once. `0` asks on every keystroke. The attribute also
   * takes a CSS time, such as `300ms`.
   */
  @property({ attribute: 'filter-delay', converter: timeConverter('filter-delay', 0) })
  filterDelay = 0

  /**
   * Whether the panel narrows itself to the suggestions that hold the term
   * being typed, as React Aria's Autocomplete filters. Off, the panel shows
   * what you slot and you narrow it.
   */
  @property({ attribute: 'filter-suggestions', type: Boolean })
  filterSuggestions = false

  /**
   * The id of a `DataTable` the field filters, in the same document or
   * shadow root.
   *
   * Bound, the field searches the table as you type and offers each
   * `filterable` column as a filter. Typing `status:open` makes a chip, and
   * the suggestions list the columns and then a column's values, each with how
   * many rows hold it. Every chip is a filter in the table's `view`, and a
   * change to the view from anywhere else redraws the chips. Filters on
   * different columns all have to match, and the values in one chip are any
   * of. A `source` you set wins over the table's suggestions.
   */
  @property()
  for = ''

  /**
   * Whether the suggestions are still loading, such as while a request for the
   * values of a typed key is out.
   *
   * The panel opens on `loading-text`, or the `loading` slot, while the field
   * has focus, and a screen reader hears it. Slot the options and clear this
   * when they arrive.
   */
  @property({ reflect: true, type: Boolean })
  loading = false

  /**
   * Text the panel shows while the suggestions load.
   */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading'

  /**
   * Text the panel shows when `filter-suggestions` hides every suggestion, such
   * as "No matching filters".
   *
   * Empty, or no `no-results` slot, and the panel closes instead, as it does
   * when it has nothing to offer.
   */
  @property({ attribute: 'no-results-text' })
  noResultsText = ''

  /**
   * The text shown while the field is empty.
   *
   * Not a label: it goes when typing starts.
   */
  @property()
  placeholder = ''

  /**
   * Where the suggestions come from: a function given the term at the caret,
   * the field it is a value of, the whole text, and an `AbortSignal`, which
   * returns the suggestions or a promise of them. Each is a string, or a
   * `value` with a `label` and `disabled`. The field draws them as options in
   * the panel, beside any you slot. A property only, there being no way to
   * write a function in markup. See the class description.
   */
  @property({ attribute: false })
  source?: FilterSource | undefined

  /**
   * What a reader hears for one suggestion, where `suggestions-label` should
   * not say it. `{count}` is the count.
   *
   * @deprecated Write every form in `suggestions-label`, as `{count, plural,
   * one {# suggestion} other {# suggestions}}`. Removed in the next major
   * version.
   */
  @property({ attribute: 'suggestion-label' })
  suggestionLabel?: string

  /**
   * What a reader hears as the panel opens on its suggestions. `{count}` is
   * how many, written in the locale, and each language writes the forms it
   * has: `{count, plural, one {# sugestia} few {# sugestie} many {# sugestii}
   * other {# sugestii}}`.
   */
  @words
  @property({ attribute: 'suggestions-label' })
  suggestionsLabel = '{count, plural, one {# suggestion} other {# suggestions}}'

  /** The live region, rendered from the first count said. */
  private readonly status = new StatusController(this)

  /** The count last said, so the same panel is said once. */
  private saidCount = -1

  /** The options this element hid while narrowing, so only those are shown again. */
  private readonly narrowed = new Set<Element>()

  /**
   * Hides the slotted options whose words do not hold the term at the caret,
   * under `filter-suggestions`, and shows again the ones it hid before.
   */
  private narrow(): void {
    const term = this.filterSuggestions
      ? currentTerm(this.value, this.control?.selectionStart ?? this.value.length)
      : ''
    for (const option of this.options) {
      const hide = !suggests(option.textContent ?? '', term)
      if (hide && !option.hidden) {
        option.hidden = true
        this.narrowed.add(option)
      } else if (!hide && this.narrowed.has(option)) {
        option.hidden = false
        this.narrowed.delete(option)
      }
    }
  }

  /** Says how many suggestions the open panel offers, when that changes. */
  private sayCount(): void {
    /* `-2` for loading, so the count is said again once the suggestions come. */
    const count = this.open && this.suggesting ? (this.busy ? -2 : this.suggestions.length) : -1
    if (count === this.saidCount) {
      return
    }
    this.saidCount = count
    if (count === -2) {
      this.status.sayNow(this.loadingText)
      return
    }
    if (count < 0) {
      return
    }
    if (count === 0 && this.noResultsText !== '') {
      this.status.sayNow(this.noResultsText)
      return
    }
    this.status.sayNow(
      this.suggestionLabel
        ? countLabel(count, this.suggestionLabel, this.suggestionsLabel, wordsLocale(this))
        : formatWords(this, 'suggestionsLabel', { count }),
    )
  }

  /**
   * What the form receives: the text, then one entry for each token that
   * says what it filters. See the class description.
   */
  private formValue(): FormData | string {
    const entries = (this.tokens?.assignedElements({ flatten: true }) ?? [])
      .map(tokenEntry)
      .filter((entry): entry is string => entry !== null)
    if (this.name === '' || entries.length === 0) {
      return this.value
    }
    const data = new FormData()
    data.append(this.name, this.value)
    for (const entry of entries) {
      data.append(this.name, entry)
    }
    return data
  }

  /** How many tokens did not fit, which is what the row's count renders. */
  @state()
  private over = 0

  /**
   * Which suggestion the keyboard is on, or `-1` for none.
   *
   * An index rather than a value, unlike Listbox's: these are the consumer's
   * own list and two of them may legitimately carry the same value, a `label`
   * and an `assignee` both called `ada`. Position is what a reader is moving
   * through and it is what stays right when they do.
   */
  @state()
  private activeAt = -1

  /**
   * Whether anything is offering itself to be suggested.
   *
   * **The ARIA follows this rather than being declared once.** A text field
   * carrying `role="combobox"` promises a popup; a filter field that no consumer
   * ever gives options to has none, and saying otherwise sends a screen reader
   * looking for a list that does not exist. So the role, `aria-expanded` and
   * `aria-controls` all arrive with the first option and leave with the last.
   */
  @state()
  private suggesting = false

  /**
   * Whether anything is slotted before the text.
   *
   * The leading box is drawn only where there is something to put in it, and it
   * is a box rather than a bare slot because it carries the seam between what a
   * consumer put at the head of the field and the field itself. `Menu.Item`
   * reads its own leading slot the same way and for the same reason: the light
   * DOM answer is not reactive, so a control added after the first render would
   * never get the box.
   *
   * **Empty, the box is `hidden`, not flagged**, for `Checkbox`'s reason: this
   * tier has no sheet, and `::part(lead)` cannot be qualified by an attribute,
   * so a `data-` flag left a headless field an empty flex item it had no way to
   * remove, and the first chip sat one gap further in than the rest.
   */
  @state()
  private leading = false

  /** Whether `leading` has had its first answer from the children. */
  private leadRead = false

  /**
   * Whether Escape has closed the panel over text that still has suggestions.
   *
   * Without it the panel is open whenever there is something to show, so Escape
   * would close it and the next render would put it straight back. Cleared by
   * the next keystroke, because that is the reader saying something new.
   */
  private dismissed = false

  /* The same arrangement Combobox uses, and the boundary is both boxes for the
     reason its own note gives: scoped to the surface alone, a press on the field
     counts as outside, so `pointerdown` closes the panel and the field reopens
     it on the `click` that follows. */
  protected readonly panel = new PopoverController(this, {
    anchor: () => this.partNamed('field'),
    boundary: (): readonly (Element | null | undefined)[] => [
      this.partNamed('surface'),
      this.partNamed('field'),
    ],
    offset: () => 4,
    onDismiss: () => this.requestOpen(false),
    /* The side the list landed on and the end it lines up on, which the
       shared entrance grows it out of, as Popover records them. */
    onPlace: (placement) => {
      /* A panel that asks for `bottom-start` lands below or above, at the
         start, so these three are the states it can be in. */
      const placed = placedStates(placement)
      this.toggleState('aligned-start', placed['aligned-start'] === true)
      this.toggleState('placed-bottom', placed['placed-bottom'] === true)
      this.toggleState('placed-top', placed['placed-top'] === true)
    },
    open: () => this.open,
    placement: 'bottom-start',
    surface: () => this.partNamed('surface'),
  })

  /**
   * The caret, held across a value the consumer wrote rather than the reader.
   *
   * Set in `willUpdate` and spent in `updated`, because Lit's `.value` binding
   * lands between the two and takes the selection with it. See `holdCaret`.
   */
  private releaseCaret: (() => void) | undefined

  /** Focus is delegated to the input, so the host is never the focus target. */
  static override shadowRootOptions: ShadowRootInit = {
    ...HelixFormElement.shadowRootOptions,
    delegatesFocus: true,
  }

  private get control(): HTMLInputElement | null {
    return this.partNamed<HTMLInputElement>('control')
  }

  private get tokens(): HTMLSlotElement | null {
    return this.renderRoot?.querySelector<HTMLSlotElement>('slot[name="tags"]') ?? null
  }

  /** Whether there is a clear button on screen right now. */
  private get showsClear(): boolean {
    return this.clearable && this.value !== '' && !this.isDisabled
  }

  /**
   * The suggestions, in the order a reader moves through them.
   *
   * **Groups are opened out rather than walked into.** A slot assigns the group
   * element, not the options inside it, so a panel that read only what was
   * assigned would offer nothing at all the moment a consumer reached for
   * `option-group` to say what a run of values belongs to.
   *
   * A disabled option keeps its place on screen and is skipped here, which is
   * the difference between a list that explains why something cannot be chosen
   * and one that pretends it was never there.
   */
  private get suggestions(): SuggestionOption[] {
    return this.options.filter((option) => !option.disabled && !option.hidden)
  }

  /**
   * Every option slotted into `suggestions`, and every option one level inside
   * a group slotted there, hidden or not.
   */
  private get options(): SuggestionOption[] {
    const slot = this.renderRoot?.querySelector<HTMLSlotElement>('slot[name="suggestions"]')
    return (slot?.assignedElements({ flatten: true }) ?? []).flatMap((node) =>
      isOption(node) ? [node] : [...node.children].filter(isOption),
    )
  }

  /**
   * The direction of the selection, named as on `<input>`.
   *
   * **Published for the reason `Input` publishes them, and this element needs
   * them more.** The `<input>` is inside this shadow root, so a consumer has no
   * way to ask where the caret is: `querySelector` does not cross the boundary.
   * A grammar that completes what is being typed cannot work without it, because
   * "what is being typed" is the term the caret is in, and after writing a
   * completion back the caret has to be put after it or the next parse reads the
   * wrong term.
   *
   * Zero before there is a control, which is where an empty field's caret would
   * be anyway.
   */
  get selectionDirection(): 'backward' | 'forward' | 'none' {
    return this.control?.selectionDirection ?? 'none'
  }

  /** Where the selection ends. With nothing selected, it is the caret position. */
  get selectionEnd(): number {
    return this.control?.selectionEnd ?? 0
  }

  /** Where the selection starts. With nothing selected, it is the caret position. */
  get selectionStart(): number {
    return this.control?.selectionStart ?? 0
  }

  /** Moves the caret, or selects a run of the text. */
  setSelectionRange(start: number, end: number, direction?: 'backward' | 'forward' | 'none'): void {
    this.control?.setSelectionRange(start, end, direction)
  }

  /**
   * Every keystroke, cancelable, and put back where it is refused.
   *
   * Stopped for the reason `Input` gives: `input` is composed, so the inner
   * control's own would arrive beside the one the mixin announces and a consumer
   * would hear one keystroke twice, once carrying the value from before it.
   */
  private readonly handleInput = (event: Event): void => {
    event.stopPropagation()
    const control = event.target as HTMLInputElement
    this.requestValue(control.value)
    restoreValue(control, this.value)
    this.searchTable()
    /* Typing is the reader saying something new, so an Escape they pressed over
       the old text no longer stands. The panel comes back on the next render, by
       which time the consumer has answered with suggestions for what is there
       now. */
    this.dismissed = false
    this.settleOpen()
    this.askSoon()
    /* **A paste is read at once**, as Enter reads what was typed: a pasted
       `status:open` is a finished filter, and leaving it as text until the
       reader thought to press Enter showed a query the results did not
       follow. */
    if ((event as InputEvent).inputType === 'insertFromPaste') {
      this.readFilters()
    }
  }

  /** Relayed, because `change` does not cross a shadow boundary on its own. */
  private readonly handleChange = (event: Event): void => {
    event.stopPropagation()
    this.announceChange()
  }

  /**
   * The fields the input can filter by, declared anywhere inside it.
   *
   * Descendants rather than children, because the usual place to write them is
   * inside the `FilterMenu` slotted into `start`: the picker and the text are
   * two ways at one set of declarations, and asking a consumer to write them
   * twice would be asking which of the two surfaces is the real one.
   */
  get fields(): HelixHeadlessFilterField[] {
    /* By class, as `FilterMenu` finds them, so a field registered under a tag
       of a consumer's own is found too. Two tag names written here found the
       stock ones and nothing a subclass registered. */
    return [...this.querySelectorAll('*')].filter(
      (element): element is HelixHeadlessFilterField => element instanceof HelixHeadlessFilterField,
    )
  }

  /**
   * The picker holding a field, where the consumer wrote one.
   *
   * The picker keeps what is ticked, so anything that changes a filter has to
   * go through it or the two surfaces start disagreeing: a filter typed here
   * that the menu never heard about leaves the value unticked in a list the
   * reader is about to open.
   */
  private menuFor(field: string): FieldPicker | null {
    for (const menu of this.querySelectorAll('*')) {
      if (!picks(menu)) {
        continue
      }
      if (menu.fields.some((declared) => (declared.name ?? '') === field)) {
        return menu
      }
    }
    return null
  }

  /**
   * Says a field is now filtered by these values, through the picker where
   * there is one, and reports whether it stood.
   *
   * Announced by the menu rather than relayed by this element, so the ticks and
   * the event never come from two places. A consumer who wrote `FilterField`s
   * without a picker gets it from here, which is the only case where nothing
   * else could have said it.
   */
  private announceFacet(facet: FacetDetail): boolean {
    const menu = this.menuFor(facet.field)
    if (menu) {
      return menu.apply(facet.field, facet.values, facet.operator)
    }
    if (!this.dispatchEvent(new HelixBeforeFacetEvent(facet))) {
      return false
    }
    this.dispatchEvent(new HelixFacetEvent(facet))
    return true
  }

  /**
   * Keeps the chip for a filter in step with it, under `chips`, from the
   * notification, which is sent only for a filter that stood.
   */
  private readonly handleFacet = (event: Event): void => {
    const facet = (event as CustomEvent<FacetDetail>).detail
    const table = this.boundTable
    if (table && filterableColumns(table).some((column) => column.field === facet.field)) {
      /* The table's view holds the filter, and the chips follow the view. */
      table.requestView({ filters: filtersAfter(table.view.filters, facet) })
      this.drawTableChips()
      return
    }
    if (this.chips) {
      this.drawChip(facet)
    }
  }

  /** The fields the grammar reads: the ones declared, then a bound table's. */
  private get vocabularies(): FilterGrammarField[] {
    const declared = this.fields.map((field) => field.vocabulary)
    const table = this.boundTable
    if (!table) {
      return declared
    }
    const names = new Set(declared.map((field) => field.name))
    return [...declared, ...tableFields(table).filter((field) => !names.has(field.name))]
  }

  /** The table named by `for`, once it is defined. */
  private get boundTable(): BoundTable | null {
    if (this.for === '' || typeof document === 'undefined') {
      return null
    }
    const scope = this.getRootNode() as Document | ShadowRoot
    const found = scope.getElementById?.(this.for) ?? null
    return isBoundTable(found) ? found : null
  }

  /** The table this field listens to, so it can stop. */
  private listened: BoundTable | null = null

  /** Listens to the table named by `for`, and to no other. */
  private bindTable(): void {
    const table = this.boundTable
    if (table === this.listened) {
      return
    }
    this.listened?.removeEventListener('helix-view-change', this.handleTableView)
    this.listened = table
    table?.addEventListener('helix-view-change', this.handleTableView)
    if (table) {
      this.drawTableChips()
    }
  }

  /** The table's view changed, from this field or from anywhere else. */
  private readonly handleTableView = (): void => {
    this.drawTableChips()
  }

  /** Draws a chip for each filter in the bound table's view, and takes away the rest. */
  private drawTableChips(): void {
    const table = this.boundTable
    if (!table) {
      return
    }
    const fields = new Set(filterableColumns(table).map((column) => column.field))
    const facets = table.view.filters
      .map((filter) => facetOf(table, filter))
      .filter((facet): facet is FacetDetail => facet !== undefined)
    for (const field of fields) {
      const facet = facets.find((one) => one.field === field)
      this.drawChip(
        facet ?? { arity: 'many', field, label: '', operator: '', operatorLabel: '', values: [] },
      )
    }
  }

  /** Searches a bound table by the text left once the filters are read out. */
  private searchTable(): void {
    const table = this.boundTable
    if (table && table.view.query !== this.value) {
      table.requestView({ query: this.value })
    }
  }

  /** The suggestions: yours where you set `source`, and a bound table's otherwise. */
  private get suggestionSource(): FilterSource | undefined {
    if (this.source) {
      return this.source
    }
    if (this.for === '') {
      return undefined
    }
    this.tableSuggestions ??= tableSource(() => this.boundTable, suggests)
    return this.tableSuggestions
  }

  /** The table's suggestions, made once so the field does not ask again for a new function. */
  private tableSuggestions: FilterSource | undefined = undefined

  /** Adds, updates or removes the chip for one filter. See `chips`. */
  private drawChip(facet: FacetDetail): void {
    const tag = `${(this.constructor as typeof HelixFormElement).tier}filter-chip`
    const held = [...this.children].find(
      (child) => child.localName === tag && child.getAttribute('name') === facet.field,
    ) as HelixHeadlessFilterChip | undefined
    if (facet.values.length === 0 && facet.arity !== 'none') {
      held?.remove()
      return
    }
    const chip = held ?? (document.createElement(tag) as HelixHeadlessFilterChip)
    chip.slot = 'tags'
    chip.dismissible = true
    chip.label = facet.label
    chip.setAttribute('name', facet.field)
    chip.operator = facet.operator
    chip.operatorLabel = facet.operatorLabel
    chip.textContent = facet.values.join(', ')
    if (!held) {
      this.append(chip)
    }
  }

  /**
   * A chip asking to go, answered as the filter going.
   *
   * **Taken rather than passed on, and only for a chip naming a declared
   * field.** Left alone, a dismissed chip removed itself and told the picker
   * nothing, so the menu went on showing the value ticked and the reader's next
   * press on it read as *unticking*: they pressed `Refunded` and nothing came
   * back. Turning the request into `apply(field, [])` puts it down the one road
   * every other filter takes, so the chip goes because the filter went. A
   * consumer refusing that `helix-before-facet` keeps both, which is the answer
   * a refusal should give.
   *
   * Everything else in the row is untouched: a plain `Tag`, or a chip for
   * something no `FilterField` declares, is the consumer's to answer.
   *
   * **Heard on the way down, in the capture phase**, because the chip is a
   * child of this element and its request passes here before it reaches the
   * chip's listeners or comes back up. Stopped there, no listener on the chip,
   * on this element or above it hears it. Heard on the way up, `stopPropagation`
   * kept it from the ancestors and not from this element's other listeners, so a
   * consumer listening on the field heard `helix-dismiss` as well as the
   * `helix-before-facet` that answered it.
   */
  private readonly handleDismiss = (event: Event): void => {
    const chip = event.composedPath()[0]
    if (!(chip instanceof HTMLElement) || chip.slot !== 'tags') {
      return
    }
    const field = chip.getAttribute('name') ?? ''
    /* **Any declared field, in the menu or outside it.** Only a field in a
       picker was taken, so a chip for `assignee`, declared outside the menu
       because its values cannot be listed, sent `helix-dismiss` where every
       other declared chip sent `helix-before-facet`. */
    const declared = field === '' ? undefined : this.vocabularies.find((one) => one.name === field)
    if (!declared) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const menu = this.menuFor(field)
    if (menu) {
      menu.apply(field, [])
      return
    }
    const { label, operators } = declared
    const usual = operators.find((operator) => operator.default) ?? operators[0]
    this.announceFacet({
      arity: usual?.arity ?? 'many',
      field,
      label,
      operator: usual?.name ?? '',
      operatorLabel: '',
      values: [],
    })
  }

  /**
   * Reads what has been typed, announces whatever of it was a filter, and takes
   * that much of the text away.
   *
   * **Nothing at all without declarations**, which is what keeps this from
   * changing under a consumer who never asked for it: a field with no
   * `FilterField` in it has no vocabulary to read against, so Enter stays the
   * form's and every keystroke is still just text.
   *
   * Refusing a `helix-before-facet` leaves that term's text where the reader
   * wrote it, so a consumer who declines one is not left with a box that has
   * silently emptied itself of a filter they did not take.
   */
  private readFilters(): number {
    const fields = this.vocabularies
    if (fields.length === 0) {
      return 0
    }
    const reading = readFilterText(this.value, fields)
    if (reading.terms.length === 0) {
      return 0
    }

    let taken = 0
    const refused: string[] = []
    for (const term of reading.terms) {
      if (this.announceFacet(term.facet)) {
        taken += 1
      } else {
        refused.push(...term.written)
      }
    }
    if (taken === 0) {
      return 0
    }

    this.requestValue([...refused, reading.text].filter(Boolean).join(' '))
    this.searchTable()
    const control = this.control
    if (control) {
      restoreValue(control, this.value)
    }
    this.dismissed = false
    this.settleOpen()
    return taken
  }

  /**
   * Empties the text and gives the caret back.
   *
   * Focus returns to the input rather than staying on a button that is about to
   * disappear, which would otherwise land on the body.
   */
  private readonly handleClear = (): void => {
    // `change` as well, for `Input`'s reason: the native field saw no edit.
    if (this.value !== '' && this.requestValue('')) {
      this.announceChange()
    }
    const control = this.control
    if (control) {
      restoreValue(control, this.value)
      control.focus()
    }
  }

  /**
   * Opens the panel when there is something in it, and closes it when there is
   * not.
   *
   * **Derived rather than commanded, which is the whole of how two levels
   * work.** A reader who picks `disposition` wants its values next, and the
   * consumer answers by rendering those values; if picking closed the panel it
   * would shut and reopen between two renders, which a reader sees as a flicker
   * and a screen reader hears as a list going away. Nothing here closes on a
   * choice: the panel goes when the consumer stops offering, which is exactly
   * when a value has been completed and there is nothing left to say.
   *
   * Through `requestOpen` for both directions, so `helix-before-open` and
   * `helix-before-close` still gate it and a consumer who refuses is obeyed.
   * **No guard of its own**, because that method already returns early when the
   * answer has not moved: this runs after every render, and a second guard here
   * would only be a copy of that one going stale.
   */
  private settleOpen(): void {
    /* **`:focus-within` and not `document.activeElement`.** That property is
       retargeted to the outermost host, so it names this element only while this
       element is in the document tree: put the field inside anybody else's
       shadow root (a sandbox, a preview frame, a consumer's own component) and
       it names *their* host instead, `contains` answers false, and the panel
       never opens anywhere it is nested. The selector is evaluated on this
       element, so it is true whenever focus is inside it and stays true however
       deeply the element itself is buried.

       Both, because neither is available everywhere: the selector is what a
       browser answers and happy-dom does not implement it, `activeElement` is
       what the harness answers and is wrong under nesting. Either being true
       means the same thing, and a light-DOM child holding focus (a token's own
       remove control) is inside this element on both readings. */
    const focused = this.matches(':focus-within') || this.contains(document.activeElement)
    this.requestOpen(this.suggesting && !this.dismissed && !this.isDisabled && focused)
  }

  /** Whether a request to `source` is out, which the panel shows as loading. */
  @state()
  private fetching = false

  /** Whether the suggestions are loading: `loading`, or a request to `source` out. */
  private get busy(): boolean {
    return this.loading || this.fetching
  }

  /** The request to `source` still out, which a later one aborts. */
  private request: AbortController | undefined

  /** The text `source` was last asked about, so focus alone does not ask again. */
  private asked: string | undefined

  /** The source the suggestions drawn now came from. */
  private used: FilterSource | undefined

  /** The options this element drew from what `source` gave, which the next answer replaces. */
  private sourced: SuggestionOption[] = []

  /** The request waiting out `filterDelay`, if any. */
  private readonly asking = new DelayController(this, { renders: false })

  /**
   * A new source, or none: what the old one gave goes, and the new one is
   * asked where the reader is in the field.
   */
  private resetSource(): void {
    /* Asked already, as focus arriving with the new source in place does. */
    if (this.suggestionSource === this.used) {
      return
    }
    this.used = this.suggestionSource
    this.request?.abort()
    this.request = undefined
    this.fetching = false
    this.asked = undefined
    if (this.sourced.length > 0) {
      this.drawSourced([])
    }
    if (
      this.suggestionSource &&
      (this.matches(':focus-within') || this.contains(document.activeElement))
    ) {
      this.ask()
    }
  }

  /** Asks `source` once typing rests for `filterDelay`, or at once without one. */
  private askSoon(): void {
    if (!this.suggestionSource) {
      return
    }
    this.asking.cancel()
    if (this.filterDelay > 0) {
      this.asking.start(this.filterDelay, () => this.ask())
    } else {
      this.ask()
    }
  }

  /**
   * Asks `source` for suggestions for the term at the caret, and draws what
   * it gives.
   *
   * **A later request aborts this one, and an answer that arrives late is
   * dropped**, whether or not the source heeds the signal: the panel shows
   * what the text says now.
   */
  private ask(): void {
    this.asking.cancel()
    const source = this.suggestionSource
    if (!source) {
      return
    }
    this.used = source
    this.request?.abort()
    const request = new AbortController()
    this.request = request
    const text = this.value
    const caret = this.control?.selectionStart ?? text.length
    this.asked = text
    const take = (suggestions: readonly FilterSuggestion[] | undefined): void => {
      if (this.request !== request) {
        return
      }
      this.request = undefined
      this.fetching = false
      this.drawSourced(Array.isArray(suggestions) ? suggestions : [])
    }
    let answer: ReturnType<FilterSource>
    try {
      answer = source({
        field: currentField(text, caret),
        signal: request.signal,
        term: currentTerm(text, caret),
        text,
      })
    } catch {
      take([])
      return
    }
    if (typeof (answer as PromiseLike<unknown>)?.then !== 'function') {
      take(answer as readonly FilterSuggestion[])
      return
    }
    this.fetching = true
    ;(answer as PromiseLike<readonly FilterSuggestion[]>).then(take, () => take([]))
  }

  /**
   * Draws what `source` gave as options in the `suggestions` slot, in place of
   * the ones it gave before, and leaves the ones you slotted alone. The
   * options are this tier's `Option`, which a page on the headless tier
   * imports; one not registered is reported.
   */
  private drawSourced(suggestions: readonly FilterSuggestion[]): void {
    for (const option of this.sourced) {
      option.remove()
    }
    const { tier } = this.constructor as typeof HelixFormElement
    const tag = `${tier}option`
    if (suggestions.length > 0 && !customElements.get(tag)) {
      reportRuntime({
        kind: 'unregistered-part',
        message: `<${tag}> is not registered, so the suggestions \`source\` gave cannot be chosen. ${howToRegister({ entry: 'option', host: this.localName, tag, tier })}`,
        tag: this.localName,
      })
    }
    this.sourced = suggestions.map((suggestion) => {
      const { disabled, label, value } =
        typeof suggestion === 'string'
          ? { disabled: false, label: undefined, value: suggestion }
          : suggestion
      const option = document.createElement(tag) as SuggestionOption
      option.slot = 'suggestions'
      option.setAttribute('value', value)
      option.textContent = label ?? value
      if (disabled) {
        option.setAttribute('disabled', '')
      }
      return option
    })
    this.append(...this.sourced)
    this.handleSuggestions()
  }

  /**
   * A suggestion `source` gave, chosen: its value written over the term at the
   * caret, and a finished `field:value` read into a chip, as Enter reads it.
   *
   * **After every listener has had its turn**, as a chip under `chips` is
   * drawn, so a `preventDefault()` on the `helix-before-select` is read and leaves the
   * text to you.
   */
  private readonly handleSourcedSelect = (event: Event): void => {
    const option = event.composedPath()[0]
    if (!this.sourced.includes(option as SuggestionOption)) {
      return
    }
    queueMicrotask(() => {
      if (event.defaultPrevented || !this.sourced.includes(option as SuggestionOption)) {
        return
      }
      const value = (option as SuggestionOption).value
      const written = completeTerm(
        this.value,
        this.control?.selectionStart ?? this.value.length,
        value,
      )
      if (!this.requestValue(written.text)) {
        return
      }
      const control = this.control
      if (control) {
        restoreValue(control, this.value)
        control.setSelectionRange(written.caret, written.caret)
      }
      this.activeAt = -1
      this.dismissed = false
      if (currentField(written.text, written.caret - 1) !== '') {
        this.readFilters()
      }
      this.ask()
    })
  }

  /** Moves the highlight, wrapping, and opens the panel if it was closed. */
  private move(by: number): void {
    const options = this.suggestions
    if (options.length === 0) {
      return
    }
    if (!this.open) {
      this.dismissed = false
      this.settleOpen()
    }
    const from = this.activeAt
    /* From nothing, Down lands on the first and Up on the last, which is what
       every list a reader has met does. */
    this.activeAt =
      from < 0 ? (by > 0 ? 0 : options.length - 1) : (from + by + options.length) % options.length
  }

  /* `value` rather than the control's own text, which is what the mixin's note
     about passing `typed` is for: here the two agree, and saying which one is
     meant keeps it true if that ever stops being so. */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    /* A key that an input method is composing with is the input method's.
       Enter there accepts a candidate in Japanese, Chinese or Korean, and read
       here it chose a suggestion or turned half a word into a chip. */
    if (composing(event)) {
      return
    }
    if (this.tokenKeydown(event, this.value)) {
      return
    }
    if (event.key === 'Enter' && event.repeat) {
      event.preventDefault()
      return
    }
    /* A key that acts on the suggestions acts on what was typed, so a request
       still waiting out `filterDelay` goes now, as Combobox narrows. */
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
      this.asking.flush()
    }

    /* Enter over a highlighted suggestion is that suggestion's, and falls
       through to the case below. Anywhere else it is the reader saying they have
       finished writing, which is when what they wrote gets read: a filter
       becomes a chip, and text that was not one stays text and reaches the form
       as it always did. */
    if (event.key === 'Enter' && !(this.open && this.suggestions[this.activeAt])) {
      if (this.readFilters() > 0) {
        event.preventDefault()
      }
      return
    }

    /* **Escape with the panel shut empties the text**, as a search field does,
       and stops there, so a dialog around the field stays open until the text
       is gone. An empty field leaves the key to the page. */
    if (event.key === 'Escape' && !this.open && this.value !== '') {
      event.preventDefault()
      event.stopPropagation()
      this.handleClear()
      return
    }

    /* Nothing below means anything without a panel, and a field that swallowed
       these keys anyway would be one a reader cannot press Enter in. */
    if (!this.suggesting) {
      return
    }

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        this.move(1)
        return
      case 'ArrowUp':
        event.preventDefault()
        this.move(-1)
        return
      case 'Home':
        if (this.open) {
          event.preventDefault()
          this.activeAt = 0
        }
        return
      case 'End':
        if (this.open) {
          event.preventDefault()
          this.activeAt = this.suggestions.length - 1
        }
        return
      case 'Escape':
        if (this.open) {
          /* Stopped as well as prevented: a filter field is often inside a
             dialog, and Escape that closes the panel must not also close the
             thing the panel is in. */
          event.preventDefault()
          event.stopPropagation()
          this.dismissed = true
          this.activeAt = -1
          this.requestOpen(false)
        }
        return
      case 'Enter': {
        const active = this.suggestions[this.activeAt]
        if (!this.open || !active) {
          /* No highlight means Enter is the form's, which is what a reader
             pressing it after typing a whole query means by it. */
          return
        }
        /* **The option's own `select`, not a synthetic click.** It announces
           from a handler on its inner part rather than from the host, so a click
           on the host reaches nothing; and asking an element to make its own
           choice is the API rather than an imitation of a pointer. It fires
           `helix-before-select`, cancelable and composed, so the consumer hears the
           same event from the keyboard as from a press and this element never
           has to say what choosing means. */
        event.preventDefault()
        active.select()
        return
      }
      default:
    }
  }

  /**
   * What is on offer, settled before the render that draws it.
   *
   * **Not left to `slotchange`, for the reason the token row is not.** That
   * event reports the assignment moving and nothing else, and it does not fire
   * at all under the harness these are tested in, so a panel that learned only
   * from it would be a panel that never opened. Reading the slot every update is
   * what makes the answer true whenever anyone asks.
   *
   * State only. Opening is an announcement and belongs after the render, which
   * is why `settleOpen` is not called from here.
   */
  private refreshSuggesting(): void {
    this.narrow()
    const options = this.suggestions
    this.suggesting = options.length > 0 || this.busy || this.unmatched
    /* Clamped rather than kept: the list under the highlight has just been
       replaced, and an index into the old one points at whatever happens to sit
       there now. Reset, so a reader who has not moved since is not holding a
       highlight they never put anywhere. */
    this.activeAt = this.activeAt < options.length ? this.activeAt : -1
  }

  /**
   * Whether `filter-suggestions` has hidden every suggestion there is, where a
   * `no-results-text` or a `no-results` slot says so. The panel stays open on
   * it, and `:state(no-results)` is on the host.
   */
  private get unmatched(): boolean {
    const said =
      this.noResultsText !== '' || this.knownChildren.some((child) => child.slot === 'no-results')
    return said && !this.busy && this.options.length > 0 && this.suggestions.length === 0
  }

  /** The panel again, whenever what is in it changes. */
  private readonly handleSuggestions = (): void => {
    this.refreshSuggesting()
    this.settleOpen()
  }

  /** Focus arriving in the field is a reader asking what they can type. */
  private readonly handleFocusIn = (): void => {
    this.settleOpen()
    /* What can be typed here, before anything is: the keys a source offers
       for an empty field. Once for each text, so focus moving between the
       text and a token asks nothing. */
    if (this.suggestionSource && this.asked !== this.value) {
      this.ask()
    }
  }

  /**
   * Focus leaving the element closes it.
   *
   * `relatedTarget` and not a timer: a press inside the panel moves focus within
   * this element and must not close what is being pressed.
   */
  private readonly handleFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget
    if (next instanceof Node && this.contains(next)) {
      return
    }
    this.activeAt = -1
    this.requestOpen(false)
  }

  /** The leading box again, whenever what is in front of the text changes. */
  private readonly handleLeading = (event: Event): void => {
    this.leading = (event.target as HTMLSlotElement).assignedNodes({ flatten: true }).length > 0
  }

  /**
   * The row again, whenever what is in it changes.
   *
   * **And the text is the field's one tab stop.** Each token's remove button
   * was a stop of its own, so Tab through a field with five filters took six
   * presses. A `Tag` or `FilterChip` takes `dismissTabStop` for this, as the
   * tags of a `multiple` Combobox do, and the arrow keys still reach every one.
   * A token not yet defined is told once it is.
   */
  private readonly handleTokens = (): void => {
    this.over = this.hideOverflow(this.tokens)
    for (const token of this.tokenElements()) {
      const quiet = (): void => {
        if ('dismissTabStop' in token) {
          ;(token as HTMLElement & { dismissTabStop: boolean }).dismissTabStop = false
        }
      }
      if (token.localName.includes('-') && !customElements.get(token.localName)) {
        void customElements.whenDefined(token.localName).then(quiet)
      } else {
        quiet()
      }
    }
  }

  /** The tokens slotted in `tags`, which the arrow keys reach from the text. */
  protected override tokenElements(): HTMLElement[] {
    return (this.tokens?.assignedElements({ flatten: true }) ?? []) as HTMLElement[]
  }

  /**
   * Asks the last token to go, rather than taking it.
   *
   * `dismiss()` is the tag's own, so this is the code path its remove control
   * already runs on a press: the consumer hears one `helix-dismiss`, cancels it
   * or removes the element, and never learns which of the two asked. A slotted
   * node that is not a `Tag` has no such method and is left alone, because
   * hiding a consumer's element on Backspace would be this element deciding
   * something it was never given.
   */
  protected override removeLastToken(): void {
    /* The last one shown. `max-tags` hides the ones over the cap, and taking
       the last of those removed a filter the reader could not see. */
    const last = this.tokens
      ?.assignedElements({ flatten: true })
      .filter((token) => !(token as HTMLElement).hidden)
      .at(-1)
    if (asksToGo(last)) {
      last.dismiss()
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    auditChildren(this, 'option', 'option', 'the field suggests nothing')
    this.addEventListener('helix-dismiss', this.handleDismiss, { capture: true })
    this.addEventListener(HelixFacetEvent.eventName, this.handleFacet)
    this.addEventListener('helix-before-select', this.handleSourcedSelect)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('helix-dismiss', this.handleDismiss, { capture: true })
    this.removeEventListener(HelixFacetEvent.eventName, this.handleFacet)
    this.removeEventListener('helix-before-select', this.handleSourcedSelect)
    this.listened?.removeEventListener('helix-view-change', this.handleTableView)
    this.listened = null
    this.request?.abort()
    this.request = undefined
    this.fetching = false
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* The leading box's first answer, from the children and before the render
       that draws it. `slotchange` alone left a hydrated field without its box:
       a declarative shadow root reports its slots as it is parsed, before any
       listener is there to hear it. `slotchange` keeps it in step after. */
    if (!this.leadRead && this.childrenKnown) {
      this.leadRead = true
      this.leading = this.knownChildren.some((child) => child.slot === 'start')
    }
    /* Never before the first update, which is the one the server does: there is
       no render root to query there. See `Input`. */
    if (!this.hasUpdated) {
      return
    }
    const control = this.control
    if (changed.has('value') && control && this.shadowRoot?.activeElement === control) {
      this.releaseCaret = holdCaret(control)
    }
    /* **The row is settled before this render, not after it.** `slotchange`
       reports the assignment moving and nothing else, so a cap that changed
       would otherwise leave the count saying what the old one allowed. Doing it
       here puts the new number in the render already under way; doing it in
       `updated` would need a second one, and a consumer who awaited
       `updateComplete` would read the count from before the change. */
    this.handleTokens()
    this.refreshSuggesting()
    this.toggleState('loading', this.busy)
    this.toggleState('no-results', this.unmatched)
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
    /* The first assignment, which `willUpdate` could not see: there was no
       render root to query until this render made one. */
    this.handleTokens()
    this.refreshSuggesting()
    this.auditPicker()
  }

  /**
   * Says so when a picker is written in the field and never registered.
   *
   * The picker has an entry of its own, so a page that imports only the field
   * gets an inert element there: a trigger that opens nothing. Core's
   * `auditChildren` asks once the page has loaded and painted, and again once
   * it has registered nothing for `QUIET` milliseconds, so an entry a later
   * module or a later chunk imports is not taken for a missing one.
   */
  private auditPicker(): void {
    auditChildren(this, 'filter-menu', 'filter-input/menu', 'its trigger opens nothing')
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (changed.has('source') || changed.has('for')) {
      queueMicrotask(() => this.resetSource())
    }
    this.bindTable()
    this.releaseCaret?.()
    this.releaseCaret = undefined
    /* The text as the restore state, because with tokens the value is a
       `FormData`, and a page the browser brings back would hand that back to
       a restore that reads text: the field came back empty. The tokens are
       your elements, and come back with your markup. */
    internalsOf(this).setFormValue(this.formValue(), this.value)
    this.sayCount()
    /* The control's own validity, anchored on it, the way `Input` takes it.
       The control is in this shadow root and takes no part in the form, so
       `required` on it alone let an empty filter submit. */
    const control = this.control
    if (control) {
      this.copyValidity(control)
      this.refreshFeedback()
    }
    this.markActive()
    /* **After the render, because opening is an announcement.** `requestOpen`
       fires `helix-before-open` and `toggle`, and an element that dispatched
       those from inside its own render would hand a consumer a half-drawn
       element to read. Idempotent, so the second pass this may schedule settles
       on the same answer and stops. */
    this.settleOpen()
  }

  /**
   * Marks the highlighted suggestion, and tells the control which one it is.
   *
   * **Two halves, and neither does the other's job.** `active` is the option's
   * own published flag and is what a stylesheet draws from. The control carries
   * `aria-activedescendant`, because focus never leaves the text: a screen
   * reader is told what is highlighted by the field the caret is in, not by the
   * list.
   *
   * Through `ariaActiveDescendantElement` rather than an id, which is what
   * `Listbox` reaches for and for the same two reasons: it crosses a shadow
   * boundary, where an `aria-activedescendant` naming an id cannot, and it needs
   * no ids invented for the consumer's own elements. Feature-tested, because
   * where it is missing the assignment is a silent no-op rather than an error,
   * and the highlight is still drawn.
   */
  private markActive(): void {
    const options = this.suggestions
    const active = this.open ? options[this.activeAt] : undefined
    for (const [at, option] of options.entries()) {
      option.active = this.open && at === this.activeAt
      /* A suggestion is never kept, so the highlighted one is the selection. */
      option.selectionFollowsActive = true
    }
    const control = this.control
    if (control && 'ariaActiveDescendantElement' in control) {
      ;(
        control as HTMLInputElement & { ariaActiveDescendantElement: Element | null }
      ).ariaActiveDescendantElement = active ?? null
    }
    /* Into view, since the highlight moves with a key and the panel scrolls.
       Inside the panel only: `Element.scrollIntoView` scrolls every ancestor
       as well, so a key pressed in the field moved the page under it. */
    if (active) {
      scrollItemIntoView(active)
    }
  }

  /** Puts the caret in the text field. */
  override focus(options?: FocusOptions): void {
    this.control?.focus(options)
  }

  /** The cross on the clear button, behind a seam a tier can move. */
  protected renderClearIcon(): TemplateResult {
    return html`<slot name="clear-icon">${drawIcon(x)}</slot>`
  }

  protected override voiceField(): HTMLInputElement | null {
    return this.partNamed<HTMLInputElement>('control')
  }

  protected override render(): TemplateResult {
    /* The row is always rendered, unlike Combobox's, because a slot that is not
       in the tree assigns nothing: guarding it on a count would mean the count
       could never leave zero. It costs no box either way, `[part="tags"]` being
       `display: contents` with an empty slot inside it. */
    return html`${this.renderLabel()}
    <div part="field" @focusin=${this.handleFocusIn} @focusout=${this.handleFocusOut}>
      <div part="lead" ?hidden=${!this.leading}>
        <slot name="start" @slotchange=${this.handleLeading}></slot>
      </div>
      ${this.renderTokenRow(
        html`<slot name="tags" @slotchange=${this.handleTokens}></slot>`,
        this.over,
      )}
      <input
        part="control"
        id=${this.controlId}
        type="text"
        .value=${this.value}
        name=${this.name || nothing}
        placeholder=${this.placeholder || nothing}
        autocomplete=${this.autocomplete || nothing}
        aria-describedby=${this.describedBy ?? nothing}
        aria-invalid=${this.invalidity ?? nothing}
        role=${this.suggesting ? 'combobox' : nothing}
        aria-autocomplete=${this.suggesting ? 'list' : nothing}
        aria-controls=${this.suggesting ? 'suggestions' : nothing}
        aria-expanded=${this.suggesting ? (this.open ? 'true' : 'false') : nothing}
        ?disabled=${this.isDisabled}
        ?required=${this.required}
        @input=${this.handleInput}
        @change=${this.handleChange}
        @keydown=${this.handleKeydown}
      />
      <slot name="end"></slot>
      ${
        this.showsClear
          ? html`<button
              part="clear"
              type="button"
              aria-label=${this.clearLabel}
              @click=${this.handleClear}
            >
              ${this.renderClearIcon()}
            </button>`
          : nothing
      }${this.renderVoice()}
    </div>
    <!-- **Always rendered, and hidden rather than absent**, for the reason the
         token row is: a slot that is not in the tree assigns nothing, so a panel
         built only once there were options could never learn that there are
         any. A manual popover puts it in the top layer, so it is not clipped by
         a scrolling table or an overflow on an ancestor. -->
    <div
      part="surface"
      id="suggestions"
      role="listbox"
      aria-labelledby=${this.labeled ? this.labelId : nothing}
      popover="manual"
      ?hidden=${!this.open}
    >
      <slot name="suggestions" @slotchange=${this.handleSuggestions}></slot>
      <!-- Hidden from the tree, which a listbox keeps for its options: the
           live region says these. -->
      <div part="loading" aria-hidden="true" ?hidden=${!this.busy}>
        <slot name="loading">${this.loadingText}</slot>
      </div>
      <div part="empty" aria-hidden="true" ?hidden=${!this.unmatched}>
        <slot name="no-results">${this.noResultsText}</slot>
      </div>
    </div>
    ${drawStatus(this.status)}
    ${this.renderHint()}${this.renderFeedback()}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-filter-input': HelixHeadlessFilterInput
  }
}
