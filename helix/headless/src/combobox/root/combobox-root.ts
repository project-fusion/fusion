import {
  AriaForwardController,
  afterLinkFollowed,
  auditChildren,
  auditEntry,
  chosenValues,
  composing,
  countLabel,
  customElement,
  DelayController,
  drawAutofill,
  drawStatus,
  formatWords,
  type HelixBeforeChangeEvent,
  HelixBeforeFilterEvent,
  HelixFilterEvent,
  HelixFormElement,
  handedLocale,
  internalsOf,
  LayoutMotionController,
  ListedController,
  MixinControllerOpen,
  MixinControllerValue,
  MixinField,
  MixinTokens,
  onApple,
  PopoverController,
  placedStates,
  reportValues,
  type SheetController,
  StatusController,
  submitImplicitly,
  timeConverter,
  UpgradeController,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { caretDown } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { html } from 'lit/static-html.js'
import type { HelixHeadlessListbox } from '../../listbox/root/listbox-root.js'
import { optionsAmong } from '../../option/among.js'
import { HelixHeadlessTag } from '../../tag/root/tag-root.js'
import { HelixCreateEvent } from '../events/index.js'
/* Relative, so this registers the base listbox and the styled file's identical
   import registers the styled one. `tier` picks which the template asks for. */
import '../../listbox/index.js'
/* And the tags, for the same reason: `multiple` renders one per chosen option
   and a custom element registers on import. */
import '../../tag/root/index.js'

/**
 * Whether an edit added characters rather than taking them away.
 *
 * `beforeinput` and `input` both carry `inputType`, and it is the platform's
 * own answer to what the reader just did: `insertText` for typing,
 * `insertFromPaste` for a paste, and one of several `delete*` for the ways of
 * removing. Anything without one is treated as an insertion, because the only
 * events with no `inputType` here are the ones a script dispatches, and a test
 * or a consumer setting the value means it to behave like typing.
 */
const isInsertion = (event: Event): boolean =>
  !(event as InputEvent).inputType?.startsWith('delete')

/**
 * @summary A text field that filters a list of options as you type.
 *
 * @description
 * The list is a `Listbox`, which handles filtering, the empty state, the
 * highlight, `aria-activedescendant`, and scrolling an option into view. This
 * element handles the field, the panel, and the communication between them.
 *
 * The typed text and the value are separate. The text is a filter: it narrows
 * the list and is then discarded. The value is the option you choose, and the
 * field then shows that option's text. The filter clears on close, so a
 * reopened combobox starts from the whole list.
 *
 * Focus stays in the text field. The arrow keys move through the list with the
 * listbox's public `navigate` method. As typing narrows the list, a screen
 * reader hears how many options are left, such as "3 results". Emptying the
 * field and leaving it clears a single choice.
 *
 * **Keyboard.**
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Up | On a closed field, opens the list on the chosen option, or the first or the last. In the open list, moves the highlight, round from the last option to the first. |
 * | Alt with Down, Alt with Up | Opens the list without moving the highlight, and closes it, choosing nothing. |
 * | Page Down, Page Up | In the open list, moves the highlight by as many options as the list shows at once. |
 * | Enter | Chooses the highlighted option. With nothing left in the list, creates what was typed with `creatable`, or takes it with `allows-custom-value`. On a closed field, submits the form. |
 * | Escape | Closes the list and puts the chosen words back. On a closed field, a second Escape clears a single choice. |
 * | Tab | Closes the list and moves on. |
 * | Backspace | With `multiple`, on an empty field, removes the last tag. |
 * | Left | With `multiple`, with the caret at the start of the text, moves to the last tag's remove button. Right on a right-to-left page. |
 * | Left, Right on a tag | Move between the tags, and past the last back to the text. |
 * | Delete, Backspace on a tag | Removes the tag. |
 * | Space, Home, End, letters | Edit the text. |
 *
 * **ARIA.** The input is the `combobox`, named by the label, with
 * `aria-expanded`, `aria-controls` naming the list, `aria-autocomplete`
 * (`both` with `suggest`, `list` otherwise) and `aria-activedescendant` on
 * the highlighted option. The list is the listbox `Listbox` describes.
 *
 * On Apple devices, where VoiceOver does not read the option the field points
 * to, the field says it in a live region as the highlight moves, says how many
 * options there are as the list opens, and says a choice once it is made, as
 * React Aria's combobox does there.
 *
 * Set `autocomplete` to let a browser's autofill choose an option.
 *
 * With `multiple`, each chosen option is a tag in the field with its own remove
 * control. The text is the field's one tab stop, and the arrow keys reach the
 * tags from it. The panel stays open and the filter clears after each choice, so the
 * next choice starts from the whole list.
 *
 * With `creatable`, the combobox offers a create row and fires `helix-create`.
 *
 * In development, a combobox holding an option nobody registered says so once
 * the page has loaded, with the line to add.
 *
 * **A sheet on a phone.** With the sheet imported and `presentation` set to
 * `sheet`, the list opens from the bottom of the window over a backdrop, with
 * a grip at its top. `auto` opens it so where the window is narrower than 640
 * pixels and the pointer is coarse, and as a popover elsewhere, decided each
 * time the list opens.
 *
 * ```js
 * import '@fusion.dev/helix/combobox'
 * import '@fusion.dev/helix/combobox/sheet'
 * ```
 *
 * Focus stays in the field, as it does with a popover, so the on-screen
 * keyboard stays up. The sheet sits above the keyboard, no taller than the
 * room between the field and the keyboard, and the backdrop starts under the
 * field, so the words being typed are not dimmed. Choosing an option, Escape,
 * a press on the backdrop, and a touch or a pen dragging the grip down each
 * close the list. While it is open the page behind it does not scroll.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Autocomplete, Typeahead, Search select
 * @use One value from a long list, found by typing.
 * @instead select - A short list you scan.
 * @instead filter-input - Several values that narrow a list.
 * @anatomy label
 * @anatomy field
 * @anatomy hint?
 * @anatomy surface
 * @practice Import Option beside Combobox. - An option belongs to the Option family, which Combobox does not register.
 * @practice Add the option yourself when `creatable` sends its create event. - The options are your light DOM, and your framework would render over an option the combobox inserted.
 * @documentation https://fusion.dev/design/components/combobox
 *
 * @slot - The options.
 * @slot empty - What the list shows when it has no options, for content richer than `empty-text`.
 * @slot end - After the text, for a unit or a clear button.
 * @slot error - Content the list shows after `error-text` while it is set, such as a button that tries again.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - The hint, for content richer than plain text.
 * @slot indicator - Replaces the caret that shows the field opens a list.
 * @slot label - The label, for content richer than plain text.
 * @slot loading - What the list shows while the options load, for content richer than `loading-text`.
 * @slot no-results - What the list shows when typing hides every option, for content richer than `no-results-text`.
 * @slot start - Before the text, for an icon.
 *
 * @event {Event} change - Fired after the value changes.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before the chosen option changes. Cancelable: cancel it to keep the current option.
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before the panel closes. Cancelable: cancel it to keep the panel open.
 * @event {HelixBeforeFilterEvent} helix-before-filter - Fired as the user types, with the text the list is filtered by. Cancelable: cancel it to leave the list unfiltered and do the filtering yourself.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before the panel opens. Cancelable: cancel it to keep the panel closed.
 * @event {HelixCreateEvent} helix-create - Fired when the user adds a value that is not in the list. Cancelable.
 * @event {HelixFilterEvent} helix-filter - Fired after the list is filtered, with the text it is filtered by.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired once the list is scrolled within a screen of its end, once for each number of options, and not while `loading` is set. Add the next page and set `loading` while you fetch it.
 * @event {Event} input - Fired after the value changes.
 * @event {ToggleEvent} toggle - Fired when the panel opens or closes, with `newState` and `oldState`.
 *
 * @csspart backdrop - With the sheet imported and `presentation` set, the box that covers the page under the field while the list is open as a sheet. A press on it closes the list.
 * @csspart control - The text field itself.
 * @csspart create - The row offering to add what was typed.
 * @csspart create-active - The create row while the keyboard is on it. Set alongside `create`.
 * @csspart feedback - The message that explains what is wrong with the value.
 * @csspart field - The box around the text and its marks.
 * @csspart grip - With the sheet imported, the bar at the top of an open sheet that a finger drags down. Hidden from screen readers, and hidden while the list opens as a popover.
 * @csspart hint - Help text under the field, shown while there is no error.
 * @csspart indicator - The caret.
 * @csspart label - The label above the field.
 * @csspart listbox - The list inside the panel.
 * @csspart listbox-empty - Shown when the list has no options, or typing has hidden every one.
 * @csspart listbox-error - Shown while `error-text` is set.
 * @csspart listbox-feedback - The inner list's error message.
 * @csspart listbox-filter-icon - The icon beside the list's filter field.
 * @csspart listbox-filter-mark - The glyph beside the filter field, where none is slotted.
 * @csspart listbox-hint - Help under the list.
 * @csspart listbox-items - The element that holds the options.
 * @csspart listbox-label - The label above the list.
 * @csspart listbox-live - The inner list's `live` part, the region screen readers announce its empty and loading messages, and how many options typing left, from.
 * @csspart listbox-loading - Shown while the options are loading.
 * @csspart listbox-search - The region holding the field that narrows the list.
 * @csspart listbox-search-field - The filter field inside that region.
 * @csspart listbox-voice - The dictation button in the filter field.
 * @csspart listbox-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart listbox-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart listbox-voice-listening - The dictation button while it listens.
 * @csspart listbox-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart listbox-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart live - The region VoiceOver hears the highlight, the count and a choice from on Apple devices, drawn once there is one to say. Visually hidden in the styled tier.
 * @csspart rest - The count of choices held beyond `max-tags`. A `<button>` with `expandable`, a `<span>` without it.
 * @csspart surface - The floating panel.
 * @csspart tag - One chosen option.
 * @csspart tag-cell - The tag's grid cell, which a tag draws only inside a tag group.
 * @csspart tag-dismiss - The remove button, when `dismissible`.
 * @csspart tag-dismiss-mark - The glyph on the dismiss control, where none is slotted.
 * @csspart tag-label - The label, trimmed to its capitals and baseline.
 * @csspart tag-link - The tag's link around its label, which a tag draws only with `href`.
 * @csspart tag-start - The category before the label.
 * @csspart tags - The row of chosen options, when `multiple` is set.
 *
 * @cssproperty --combobox-drag-progress - How far a drag, and the glide after it, has taken a sheet toward the bottom edge, from `0` to `1` at its own height. Written on the backdrop only while the host has `:state(dragging)`.
 * @cssproperty --combobox-release-duration - The longest a released sheet takes to go, or to go back to rest. Unset, it lands at once.
 * @cssproperty --combobox-release-easing - The curve a released sheet goes back to rest along, with the speed it was let go carried in.
 *
 * @cssstate aligned-start - While the list lines up with the start of the field.
 * @cssstate blank - While nothing is chosen.
 * @cssstate dragging - From the moment a finger starts dragging a sheet until its release has come to rest.
 * @cssstate error - While `error-text` is set.
 * @cssstate invalid - The control has an error to show, from the browser's validation or from your `feedback`.
 * @cssstate loading - While `loading` is set.
 * @cssstate no-results - What was typed hid every option of a list that has some.
 * @cssstate open - While the list is open.
 * @cssstate placed-bottom - While the list sits below the field.
 * @cssstate placed-top - While the list sits above the field, where there was no room below.
 * @cssstate sheet - The list opened as a sheet, from the moment it opens until it next opens, so a closing sheet leaves as one.
 */
@customElement('helix-headless-combobox')
export class HelixHeadlessCombobox extends MixinControllerOpen(
  MixinTokens(MixinControllerValue(MixinField(HelixFormElement))),
) {
  /** On the page's list of controls, where a command palette and a shortcut overlay find it. */
  protected readonly listed = new ListedController(
    this,
    'focus',
    () => internalsOf(this)?.ariaKeyShortcuts,
  )

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-combobox': { noResultsText: 'Keine Treffer' } })`.
   */
  static words = 'helix-combobox'

  /**
   * Sliding the tags to their new places as they come and go: one arriving
   * fades in, one leaving fades where it was, and the rest close up. Timed by
   * `--combobox-move-duration` and `--combobox-move-easing`, which this tier never
   * sets, so it moves nothing until a stylesheet does.
   */
  protected readonly motion = new LayoutMotionController(this, {
    arriveIntoEmpty: true,
    items: () => [
      ...(this.renderRoot?.querySelectorAll<HTMLElement>('[part~="tag"]:not([data-leaving])') ??
        []),
    ],
    leaving: () => this.partNamed('field'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--combobox-move-duration'),
        easing: style.getPropertyValue('--combobox-move-easing'),
      }
    },
    watch: 'updates',
  })

  /* A consumer's `aria-describedby` names ids in their own tree and the control
     is in this shadow root, so the reference has to be carried down as an
     element rather than copied as an id. See `AriaForwardController`: measured
     in Chrome's own tree, the host held the description and the control the
     reader is actually on was exposed without it. */
  protected readonly aria = new AriaForwardController(this, {
    target: () => this.partNamed('control'),
  })

  /** The region VoiceOver hears the highlight, the count and a choice from. */
  private readonly status = new StatusController(this)

  /**
   * The option, or the create row, the region last said: `null` for none,
   * and `undefined` until it has spoken since the list opened.
   */
  private told: Element | null | undefined = undefined

  /**
   * Whether text that names no option is taken as the value, as React Aria's
   * `allowsCustomValue`.
   *
   * For a field where the list is a help and not the whole of the answer, a
   * city or a job title. What was typed becomes the value when the reader
   * leaves the field or presses Enter with nothing highlighted, and text that
   * names an option takes that option. Unlike `creatable`, no event asks
   * first and no option is expected to be added: the value is the text.
   */
  @property({ attribute: 'allows-custom-value', type: Boolean })
  allowsCustomValue = false

  /**
   * What the browser may autofill, as a platform token such as `country`.
   *
   * **Defaults to `off`, which is not the platform's default and is the
   * point.** The field filters a list rather than collecting a value, so a
   * browser offering to fill it with a saved address is competing for the same
   * keystrokes as the listbox. A consumer who wants autofill can still ask.
   *
   * Set, a combobox whose answer is one of its options keeps a hidden native
   * `<select>` with the same options for the browser to fill, as React Aria's
   * combobox and Select do, and the option the browser picks, by its value or
   * its words, becomes the value. The text field itself stays `off`, so the
   * browser fills the answer and not the filter. With `allows-custom-value`
   * the token goes on the text field, whose words are the answer.
   */
  @property()
  autocomplete = 'off'

  /**
   * Whether the user can add a value that is not in the list.
   *
   * The row appears while what is typed matches no option's words exactly, so
   * it is offered next to near misses too: a reader typing "Ruby on Rails" with
   * "Ruby" in the list wants the one they are typing, not the one they are
   * halfway through. The arrow keys reach it after the last option, and Enter
   * on it adds what was typed.
   */
  @property({ type: Boolean })
  creatable = false

  /**
   * The text of the create row. `{value}` is what was typed.
   *
   * A sentence without `{value}`, such as `Create`, is followed by what was
   * typed in quotes, as before `{value}` existed.
   */
  @words
  @property({ attribute: 'create-label' })
  createLabel = 'Add "{value}"'

  /**
   * The text shown when the list has no options. Typing that hides every
   * option shows `no-results-text`.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'No options'

  /**
   * What the list says when its options could not be loaded, such as after a
   * request to a server fails. Empty, null or no attribute is no error, so
   * removing the attribute clears it. Passed to the list, which shows it
   * under any options there are and tells screen readers.
   */
  @property({ attribute: 'error-text' })
  errorText: string | null = ''

  /**
   * How long typing rests before the list is narrowed and `helix-before-filter` is
   * sent, in milliseconds. The attribute also takes a CSS time, such as
   * `300ms`.
   *
   * For options filtered on a server, where `helix-before-filter` starts a request: a
   * delay sends one request for a word instead of one per letter. The arrow
   * keys, Enter and Escape narrow at once on what was typed. `0` narrows on
   * every keystroke. See Listbox's `filter-delay`.
   */
  @property({ attribute: 'filter-delay', converter: timeConverter('filter-delay', 0) })
  filterDelay = 0

  /**
   * What the form receives for each chosen option: `key`, its `value`, or
   * `text`, its words, as React Aria's ComboBox `formValue` offers.
   *
   * `text` is for a server that wants what the reader saw, such as a city's
   * name. A value no option carries, typed with `allows-custom-value` or made
   * with `creatable`, is sent as it is either way. Absent is `key`, and the
   * host carries no attribute for it.
   */
  @property({ attribute: 'form-value' })
  formValue?: 'key' | 'text'

  /**
   * The list's name, read by screen readers. The list has no visible name.
   */
  @words
  @property({ attribute: 'list-label' })
  listLabel = 'Options'

  /**
   * The old name of `error-text`, read only where a page sets it.
   *
   * @deprecated Use `error-text`. Removed in the next release.
   */
  @property({ attribute: 'load-error' })
  loadError?: string | null

  /**
   * Whether the options are still loading.
   *
   * Passed straight to the list, which is where the rows are and so where the
   * message belongs.
   */
  @property({ reflect: true, type: Boolean })
  loading = false

  /**
   * Text the list shows while the options load.
   */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading'

  /**
   * The locale the words, plural forms, and numbers are in, as a BCP 47 tag
   * such as `pl`. Empty reads the nearest `lang`, then the browser's
   * language.
   */
  @property()
  locale = ''

  /**
   * Whether more than one option can be chosen.
   *
   * The list already does the work: `value` is the chosen values joined with
   * commas, a press toggles rather than replaces, and the arrows move without
   * choosing. What this adds is the tags, and keeping the panel open between
   * picks.
   *
   * An option's value may hold a comma, and it is read as one value, as
   * `Select` and `Listbox` read it. So may an answer the reader created.
   *
   * **The list is told, and the field is not.** `aria-multiselectable` belongs
   * to `listbox`, `grid`, `tree` and `tablist`, and `combobox` dropped it in
   * ARIA 1.2; the list sets it on itself through `ElementInternals`, where a
   * reader on the field hears it through `aria-controls`. This element wrote it
   * onto its own `role="combobox"` input as well, which an audit reports as a
   * property the role does not support and no spec here ever asserted: the one
   * that covers this says in as many words that telling the list is what this
   * element is responsible for.
   */
  @property({ type: Boolean })
  multiple = false

  /**
   * The text shown when typing hides every one of the options, where there are
   * some. See Listbox's `no-results-text`.
   */
  @words
  @property({ attribute: 'no-results-text' })
  noResultsText = 'No matches'

  /**
   * What opens the list: `input`, typing or pressing Down; `focus`, also
   * arriving in the field, by Tab or a press; or `manual`, only Down, Alt+Down
   * or a press on the caret, so typing narrows a list the reader has asked
   * for. React Aria's `menuTrigger`.
   */
  @property({ attribute: 'open-on' })
  openOn: 'focus' | 'input' | 'manual' = 'input'

  /**
   * Text shown while nothing has been chosen.
   */
  @property()
  placeholder = ''

  /**
   * How the list opens: `popover`, from the field, or `sheet`, from the
   * bottom of the window over a backdrop, above the on-screen keyboard. `auto`
   * opens a sheet where the window is narrower than 640 pixels and the pointer
   * is coarse, such as on a phone, and a popover elsewhere, decided each time
   * the list opens.
   *
   * `sheet` and `auto` need `@fusion.dev/helix/combobox/sheet` (or
   * `@fusion.dev/helix-headless/combobox/sheet`) imported. Without that import
   * the list opens as a popover, and a development build says which import is
   * missing.
   */
  @property()
  presentation: 'auto' | 'popover' | 'sheet' = 'popover'

  /**
   * The sheet `combobox/sheet` gives this combobox, which `presentation`
   * turns on. Declared and never initialized, because the entry sets it from
   * the constructor Lit runs initializers in, which is before this class's
   * own fields: an initializer here would set it back to `undefined`.
   */
  declare private sheeter: SheetController | undefined

  /** Whether the list opened as a sheet, which holds until it next opens. */
  private get sheeted(): boolean {
    return this.sheeter?.active ?? false
  }

  /**
   * Whether the choice is locked. A read-only combobox still submits its value.
   *
   * The field can be read and focused, the list does not open, and the tags of
   * a `multiple` combobox cannot be dismissed.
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
   * The name of the control that removes one chosen option, with `{name}`
   * filled in.
   *
   * **The name goes in**, so a row of them is heard as which one each
   * removes rather than as "Remove" said once per chosen option.
   */
  @words
  @property({ attribute: 'remove-label' })
  removeLabel = 'Remove {name}'

  /**
   * What a screen reader hears when typing leaves one option, where
   * `results-label` should not say it. `{count}` is the count.
   *
   * @deprecated Write every form in `results-label`, as `{count, plural, one
   * {# result} other {# results}}`. Removed in the next major version.
   */
  @property({ attribute: 'result-label' })
  resultLabel?: string

  /**
   * What a screen reader hears when typing narrows the list. `{count}` is how
   * many options are left, written in the locale, and each language writes
   * the forms it has: `{count, plural, one {# wynik} few {# wyniki} many
   * {# wyników} other {# wyniku}}`.
   */
  @words
  @property({ attribute: 'results-label' })
  resultsLabel = '{count, plural, one {# result} other {# results}}'

  /**
   * What VoiceOver hears for a chosen option, as the highlight reaches it and
   * once it is chosen, on Apple devices. `{name}` is the option's words.
   */
  @words
  @property({ attribute: 'selected-label' })
  selectedLabel = '{name}, selected'

  /**
   * Whether the field completes the word as the user types.
   *
   * `suggest` rather than `autocomplete`, which is a real HTML attribute this
   * element already sets on the input it renders, and two things of one name
   * meaning different things on the same control is a question a consumer
   * should not have to ask.
   */
  @property({ type: Boolean })
  suggest = false

  /**
   * The message reported when the field is required and nothing is chosen.
   * Absent, or empty, is this sentence, or the words registered for the page's
   * locale.
   */
  @words
  @property({ attribute: 'value-missing-message' })
  override valueMissingMessage = 'Choose one to continue.'

  /**
   * What the reader has typed, which narrows the list and is not the value.
   *
   * State rather than a property, because it is a keystroke rather than API: a
   * consumer sets `value` to say what is chosen, and nothing outside needs to
   * say what is half-typed.
   */
  @state()
  private typed = ''

  /**
   * The completed words, where the field is finishing one, and empty otherwise.
   *
   * Held apart from `typed` rather than replacing it, because they are needed
   * for different things at the same moment: this one is what the input shows,
   * `typed` is what the list is filtered by, and the selection between them is
   * what the reader is offered.
   */
  @state()
  private suggestion = ''

  /**
   * Whether the reader has typed since the list opened, which decides what the
   * field shows: their text while they type, and the chosen words otherwise.
   */
  @state()
  private editing = false

  /** Whether the keyboard is on the create row rather than on an option. */
  @state()
  private onCreate = false

  /**
   * Whether the reader emptied the field, so leaving it clears the choice.
   *
   * Escape takes it back, being a reader putting things as they were.
   */
  private emptied = false

  /** Where the highlight goes when an arrow opens the list. */
  /* `none` where a pointer opened it, so an option picked last time is not lit again until one is pointed at (December 14, 2026). */
  private opening: 'first' | 'last' | 'none' | 'selected' | undefined = undefined

  /** Hears an option's words change, which no slot reports. See `Select`. */
  private watcher: MutationObserver | undefined = undefined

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

  /* Through this element's own value, which the field shows and the form
     receives. Written to the listbox, the index changed and nothing else did. */
  set selectedIndex(at: number) {
    this.value = this.listbox?.options[at]?.value ?? ''
  }

  /**
   * The control type, `select-one` or `select-multiple`, as on a native
   * `<select>`.
   */
  get type(): string {
    return this.multiple ? 'select-multiple' : 'select-one'
  }

  /**
   * The list, once it has upgraded. A tier of your own that never registered
   * its listbox renders an unknown element here, with none of the list's
   * methods, and calling one threw on every keystroke. Asked of a method,
   * which happy-dom answers as a browser does, where it matches no element
   * to `:defined`.
   */
  private get listbox(): HelixHeadlessListbox | null {
    const list = this.partNamed<HelixHeadlessListbox>('listbox')
    return list && 'requestFilter' in list ? list : null
  }

  /**
   * Hears an option upgrade after it arrived. The options are this element's
   * children, which the listbox reaches through a slot and does not watch, so
   * both read them again: the listbox to select the one `value` names, and this
   * element for the words in its field.
   */
  protected readonly upgradeWatch = new UpgradeController(
    this,
    () => {
      this.listbox?.requestUpdate()
      this.requestUpdate()
    },
    { subtree: true },
  )

  /* Not `MixinPickerField`, though this is a text field with a panel over it.
     The agreement differs at every point the mixin fixes: the whole field is
     inside for a press, the gap is four rather than eight, Escape closes
     through `close()` with no `returning` flag because nothing here opens on
     arrival, and `updated` reconciles the control against a completion rather
     than restoring it to a value. */
  protected readonly panel = new PopoverController(this, {
    anchor: () => this.partNamed('field'),
    /* The surface *and* the field. Scoped to the surface alone, a press on the
       field counts as outside, so `pointerdown` closes the panel and the
       field's own handler reopens it on the `click` that follows. */
    boundary: (): readonly (Element | null | undefined)[] => [
      this.partNamed('surface'),
      this.partNamed('field'),
      /* And a sheet's backdrop, whose own press closes the list, as Select
         counts it. */
      this.sheeter?.backdrop,
    ],
    offset: () => 4,
    onDismiss: () => {
      this.commitEmptied()
      this.close()
    },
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
    /* Not against the field while it is a sheet, which its stylesheet pins
       above the keyboard. */
    place: () => !this.sheeted,
    placement: 'bottom-start',
    surface: () => this.partNamed('surface'),
  })

  /**
   * The values chosen, in the order they were chosen, read against the
   * options' values and the answers created here, so a value that holds a
   * comma is one value. See `chosenValues`.
   *
   * Measured before this: choosing `Paris, France` drew two tags, "Paris" and
   * "France", and the form received two entries.
   */
  private get values(): string[] {
    return this.valuesIn(this.value)
  }

  /** The values a value holds, read as `values` reads this element's own. */
  private valuesIn(value: string): string[] {
    const known = new Set(this.created)
    for (const option of optionsAmong(this.knownChildren)) {
      known.add(option.value)
    }
    return chosenValues(value, known, this.multiple)
  }

  /** The answers created here, which no option holds, kept so their commas read as theirs. */
  private readonly created = new Set<string>()

  /**
   * The chosen options themselves, for their words.
   *
   * Read off the options rather than stored, because the words are the
   * consumer's content and a copy of them goes stale the moment they change it.
   * Select records the same.
   *
   * In the value's own order, which is the order they were chosen. It has to
   * be: a created answer is not in the list at all, so there is no position in
   * the list to give it. Neither order ever reshuffles what is already there,
   * so a tag does not move out from under the pointer about to remove it.
   */
  private get chosen(): { text: string; value: string }[] {
    /* Off this element's own children, not the listbox's: see `optionsAmong`.
       None on a server or while hydrating what one sent. */
    const options = optionsAmong(this.knownChildren)
    /* Nothing at all is not the same as nothing matching.
     *
     * On the server there are no options to look in, because they are light DOM
     * children the server cannot see, nor while hydrating what it sent. Falling
     * back there would put the raw value on screen for one
     * paint and then swap it for the option's words, which reads as the field
     * correcting a mistake. With options present, a value none of them carries
     * is a created one, and showing it is the only way to show it at all. */
    const known = options.length > 0
    const words = new Map(options.map((option) => [option.value, option.text]))
    return this.values
      .filter((value) => known || words.has(value))
      .map((value) => ({ text: words.get(value) ?? value, value }))
  }

  /**
   * Whether a value is declared and this render cannot say what it is.
   *
   * **A placeholder is a statement, so a render that cannot read the words does
   * not make it.** `value` is an attribute and a server has it; the words are
   * the options' and the options are light-DOM children a server has none of.
   * The field then came out empty with "Search owners" over it, which says
   * nothing is chosen where the consumer had already said what is. Blank, it
   * says nothing, keeps its box, and is filled in by the render after
   * hydration, which is the answer `Select.Root.display` reaches for in the same
   * position and for the same reason.
   *
   * The placeholder still stands where there is genuinely no value, which is
   * what it is for and the one case a server can be sure of.
   */
  private get unresolved(): boolean {
    return this.values.length > 0 && !this.childrenKnown
  }

  /**
   * Whether the filter has left anything to choose.
   *
   * Read off the options rather than asked of the listbox, which keeps its own
   * answer to this private. Both come from the same place: `hidden` is what the
   * filter writes onto an option, and it is public because hiding one by hand
   * is a thing a consumer may do.
   */
  private get showing(): boolean {
    return (this.listbox?.options ?? []).some((option) => !option.hidden)
  }

  /**
   * The list's `error` and `no-results` states on the host too, so a page
   * styles the whole control from them, as WA's combobox and its status slots
   * allow. The list keeps its own, which only a stylesheet inside this shadow
   * root could reach.
   *
   * Read once the list has drawn the filter, since `hidden` is what the
   * filter writes onto an option: a filter that hid every option of a list
   * that has some, with nothing loading.
   */
  private markStatus(): void {
    const list = this.listbox
    this.toggleState('blank', this.value === '')
    this.toggleState('loading', this.loading)
    this.toggleState('error', Boolean(this.loadError || this.errorText))
    this.toggleState(
      'no-results',
      list !== null &&
        !this.loading &&
        list.filter !== '' &&
        list.options.length > 0 &&
        !this.showing,
    )
  }

  /**
   * What the create row would add, or nothing where there is nothing to add.
   *
   * Empty where the words already name an option exactly, case aside: offering
   * to add "Rust" under a list showing "Rust" is offering the reader a second
   * copy of what they are looking at.
   */
  private get creation(): string {
    const typed = this.typed.trim()
    if (!this.creatable || typed === '') {
      return ''
    }
    const exists = (this.listbox?.options ?? []).some(
      (option) => option.text.trim().toLowerCase() === typed.toLowerCase(),
    )
    return exists ? '' : typed
  }

  /**
   * Takes what the reader typed as an answer, once anyone listening allows it.
   *
   * Added to the set with `multiple` and replacing it without, which is the
   * same rule choosing an option follows: what differs about a created answer
   * is where it came from, not how many the field holds.
   */
  private create(): void {
    const wanted = this.creation
    if (wanted === '') {
      return
    }
    if (!this.dispatchEvent(new HelixCreateEvent({ value: wanted }))) {
      return
    }
    const next = this.multiple ? [...this.values, wanted].join(',') : wanted
    this.created.add(wanted)
    if (!this.requestValue(next)) {
      return
    }
    this.typed = ''
    this.suggestion = ''
    this.listbox?.requestFilter('')
    if (!this.multiple) {
      this.close()
    }
  }

  /** The choices that get a tag, which is all of them until `maxTags` says not. */
  private get shown(): { text: string; value: string }[] {
    const held = this.chosen
    /* `shownLimit` and not `maxTags`, which is the difference expanding makes:
       the property is what the consumer asked for and the limit is what is in
       force, and reading the first here would slice away the tags the reader
       just pressed the count to see. */
    const limit = this.shownLimit
    return limit > 0 ? held.slice(0, limit) : held
  }

  /** How many are held beyond the ones shown. */
  private get restCount(): number {
    return Math.max(0, this.chosen.length - this.shown.length)
  }

  /** What a single-choice field shows at rest, which the tags replace. */
  private get word(): string {
    return this.chosen[0]?.text ?? ''
  }

  /**
   * Takes one value out of the set, which is what a tag's remove control does.
   *
   * `drop` rather than `remove`, which every element already has: `Element`
   * defines `remove()` and a method of that name here would be overriding it,
   * so `combobox.remove()` would stop taking the combobox out of the document.
   */
  private drop(value: string): void {
    this.requestValue(this.values.filter((one) => one !== value).join(','))
  }

  private close(): void {
    if (!this.open) {
      return
    }
    this.requestOpen(false)
    this.refocusing = true
    this.partNamed('control')?.focus()
    this.refocusing = false
  }

  /**
   * Clears a single choice whose words the reader deleted, as they leave.
   *
   * Measured before this: emptying the field and pressing Tab put the old
   * choice back, so a combobox that was not required could not be emptied
   * once answered.
   */
  private commitEmptied(): void {
    if (this.emptied && !this.multiple && this.value !== '') {
      this.requestValue('')
    }
    this.emptied = false
    this.commitTyped()
  }

  /**
   * Takes what was typed as the answer, where `allows-custom-value` asks: the
   * option its words name, or the text itself. Returns whether it took any.
   */
  private commitTyped(): boolean {
    const typed = this.typed.trim()
    if (!this.allowsCustomValue || !this.editing || typed === '') {
      return false
    }
    const named = (this.listbox?.options ?? []).find(
      (option) => option.text.trim().toLowerCase() === typed.toLowerCase(),
    )
    const answer = named?.value ?? typed
    this.created.add(answer)
    if (this.multiple) {
      if (!this.values.includes(answer)) {
        this.requestValue([...this.values, answer].join(','))
      }
    } else if (answer !== this.value) {
      this.requestValue(answer)
    }
    this.typed = ''
    this.suggestion = ''
    this.editing = false
    this.listbox?.requestFilter('')
    return true
  }

  /** The options the arrows can reach. */
  private get reachable(): HelixHeadlessListbox['options'] {
    return (this.listbox?.options ?? []).filter((option) => !option.hidden && !option.disabled)
  }

  /**
   * Moves between the options and the create row, which sits after the last
   * option, and returns whether the key was taken.
   *
   * The row is outside the list, so the list's own keys never reach it. While
   * it is showing, a Down past the last option lands on it and an Up from the
   * first one does, and either arrow from it goes back into the list.
   */
  private moveAroundCreate(event: KeyboardEvent): boolean {
    if (this.creation === '' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) {
      return false
    }
    const down = event.key === 'ArrowDown'
    if (this.onCreate) {
      event.preventDefault()
      this.onCreate = false
      this.listbox?.highlight(down ? 'first' : 'last')
      return true
    }
    const reachable = this.reachable
    const at = reachable.findIndex((option) => option.active)
    const edge = down ? reachable.length - 1 : 0
    if (reachable.length === 0 || at === edge) {
      event.preventDefault()
      this.onCreate = true
      this.listbox?.highlight('none')
      return true
    }
    return false
  }

  private readonly handleInput = (event: Event): void => {
    // Stopped for the reason `Input.handleInput` gives: the inner control's own
    // `input` is composed and would reach a consumer beside this element's.
    event.stopPropagation()
    const typed = (event.target as HTMLInputElement).value
    this.typed = typed
    this.editing = true
    this.onCreate = false
    this.emptied = typed.trim() === ''
    /* **Announced from here rather than left to escape from the listbox
       inside.** The narrowing was always reaching consumers, because
       `requestFilter` dispatches a composed `helix-before-filter` and nothing stopped
       it at this boundary the way `change` and `input` are stopped. It worked,
       and it was wrong in the two ways an accident is: the element that fired
       it was an implementation detail rather than the one the consumer holds,
       and nothing on this element's page said the event existed, so a refactor
       could have taken it away without anyone noticing it was load-bearing.

       Cancelable, and the refusal is honored the same way it already was: a
       consumer that refuses it leaves the list unnarrowed. Everything after
       this runs either way, because refusing a narrowing is not refusing to
       open, and that is the behavior refusing the listbox's own event had. */
    const inserted = isInsertion(event)
    this.narrowing.cancel()
    if (this.filterDelay > 0) {
      this.suggestion = ''
      this.narrowing.start(this.filterDelay, () => this.narrow(typed, inserted))
    } else {
      this.narrow(typed, inserted)
    }
    if (!this.open && this.openOn !== 'manual') {
      this.requestOpen(true)
    }
  }

  /**
   * Arriving in the field opens the list where `open-on` is `focus`, unless
   * this element is handing focus back to it as the list closes.
   */
  private readonly handleFocus = (): void => {
    if (this.openOn !== 'focus' || this.open || this.refocusing) {
      return
    }
    if (this.isDisabled || this.readOnly) {
      return
    }
    this.requestOpen(true)
  }

  /** Whether `close` is putting focus back in the field, which opens nothing. */
  private refocusing = false

  /** The narrowing waiting out `filterDelay`, if any. */
  private readonly narrowing = new DelayController(this, { renders: false })

  /** Narrows the list to what was typed, and finds the completion in what is left. */
  private narrow(typed: string, inserted: boolean): void {
    this.narrowing.cancel()
    const narrowing = new HelixBeforeFilterEvent({ value: typed })
    /* The list is narrowed before the completion is looked for, because the
       completion is the first thing still showing and that is not known until
       the filter has run. */
    if (this.dispatchEvent(narrowing)) {
      if (this.listbox?.requestFilter(typed)) {
        this.dispatchEvent(new HelixFilterEvent({ value: typed }))
      }
      void this.listbox?.updateComplete.then(() => {
        this.linkActive()
        this.markStatus()
      })
    }
    this.suggestion = this.suggest && inserted ? this.completionFor(typed) : ''
  }

  /**
   * The words of the first option the typing begins, or nothing.
   *
   * Case-insensitively matched and returned in the option's own case, so a
   * reader typing "ru" is offered "Rust" rather than "rust": the completion is
   * a name from the list, and correcting the reader's capitals to match it is
   * the whole point of showing it.
   */
  private completionFor(typed: string): string {
    if (typed === '') {
      return ''
    }
    const needle = typed.toLowerCase()
    const match = (this.listbox?.options ?? []).find(
      (option) =>
        !option.hidden && !option.disabled && option.text.toLowerCase().startsWith(needle),
    )
    return match && match.text.length > typed.length ? match.text : ''
  }

  /**
   * The keys the field answers, and the ones it hands on.
   *
   * Everything that moves within the list goes to the list, which is what
   * `navigate` is for. Escape and Tab are the field's, because they are about
   * the panel rather than about the options in it.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    /* The input carries `disabled` too, so a reader never gets this far: the
       platform suppresses the event before any listener sees it. Said here
       anyway, because then the element's own state is what refuses rather than
       a detail of the node it happens to render, and a consumer dispatching a
       key at it gets the same answer a reader would. */
    if (this.isDisabled) {
      return
    }
    /* A key that belongs to an input method accepts or moves through its own
       candidates, so the Enter that ends a Japanese word chooses no option. */
    if (composing(event)) {
      return
    }
    /* Prevented, so the hold that chose an option submits no form either. */
    if (event.key === 'Enter' && event.repeat) {
      event.preventDefault()
      return
    }
    /* A key that acts on the list acts on what was typed, so a narrowing still
       waiting out `filterDelay` happens first. */
    if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'PageDown', 'PageUp'].includes(event.key)) {
      this.narrowing.flush()
    }
    if (event.key === 'Escape') {
      this.emptied = false
      if (this.open) {
        event.preventDefault()
        this.close()
        return
      }
      /* A second Escape, on the closed field, clears a single choice, which is
         the optional key the APG combobox lists. Only where there is one, so
         an Escape on an empty field still reaches a dialog around it. */
      if (!this.multiple && this.value !== '' && !this.readOnly) {
        event.preventDefault()
        event.stopPropagation()
        this.requestValue('')
      }
      return
    }
    if (event.key === 'Tab') {
      this.commitEmptied()
      if (this.open) {
        this.requestOpen(false)
      } else if (this.openOn === 'manual' && this.editing) {
        /* What a close does, for a field that was typed into and never
           opened: the words go back to the choice, and the list is whole. */
        this.typed = ''
        this.suggestion = ''
        this.editing = false
        this.listbox?.requestFilter('')
        this.requestUpdate()
      }
      return
    }
    /* Backspace on an empty field takes the last tag off, which is the
       keyboard's version of pressing a tag's remove control. The policy lives in
       `MixinTokens` because a filter field wants the same one; what happens to
       the token is this element's, through `removeLastToken` below. */
    if (this.multiple && this.tokenKeydown(event, this.typed)) {
      return
    }
    /* Enter with nothing left in the list creates, where there is anything to
       create. Only then: with matches showing, Enter belongs to whichever one
       the arrows are on, and a reader pressing it over a highlighted "Rust"
       meant Rust. The row is still there to be pressed for the other case. */
    if (event.key === 'Enter' && this.creation !== '' && (this.onCreate || !this.showing)) {
      event.preventDefault()
      this.create()
      return
    }
    /* Enter with nothing highlighted takes the typed text, where custom values
       are allowed: with a match highlighted, Enter belongs to it. */
    if (
      event.key === 'Enter' &&
      this.allowsCustomValue &&
      !this.reachable.some((option) => option.active) &&
      this.commitTyped()
    ) {
      event.preventDefault()
      if (!this.multiple) {
        this.close()
      }
      return
    }
    /* A closed field hands nothing to the list. Its highlight is whatever the
       reader left when they dismissed it, so an Enter here chose the option
       they had just rejected with Escape, and kept the form from submitting.

       Down and Up open it, on the chosen option where there is one: one
       gesture to the reader. Measured before this: Down opened the list one
       past the chosen option. */
    if (!this.open) {
      /* Alt with Down opens the list and moves no highlight, so the one Alt
         with Up closed on is where it was, as the APG combobox and Zag's do. */
      if (event.key === 'ArrowDown' && event.altKey) {
        event.preventDefault()
        this.requestOpen(true)
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const fallback = event.key === 'ArrowDown' ? 'first' : 'last'
        this.opening = this.values.length > 0 ? 'selected' : fallback
        this.requestOpen(true)
      }
      return
    }
    /* Alt with Up closes the list and chooses nothing, as Escape does, and
       leaves the highlight where it was. */
    if (event.key === 'ArrowUp' && event.altKey) {
      event.preventDefault()
      this.close()
      return
    }
    if (this.moveAroundCreate(event)) {
      void this.updateComplete.then(() => this.linkActive())
      return
    }
    this.listbox?.navigate(event)
    void this.listbox?.updateComplete.then(() => this.linkActive())
  }

  /**
   * Enter in a closed field submits the form, as it does in a native text
   * field.
   *
   * The field is in a shadow root and has no form owner, so the platform never
   * runs implicit submission for it. On `keypress`, which a prevented
   * `keydown` suppresses, so an Enter that chose an option or created one
   * submits nothing.
   */
  private readonly handleKeypress = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !this.open && !event.defaultPrevented) {
      submitImplicitly(this.form)
    }
  }

  /** @internal A single line of text counts against implicit submission. */
  protected override get blocksImplicitSubmission(): boolean {
    return true
  }

  /**
   * Tells the input which option is highlighted.
   *
   * **The input is where focus stays**, so it is what a screen reader asks.
   * The listbox points its own list at the option, which is right for a
   * listbox a reader is in and says nothing here: arrowing through a combobox
   * moved the highlight in silence. The list's highlight is its own state, so
   * this runs once the list has drawn the move, after an arrow and after a
   * keystroke narrows it, as well as on every update of this element.
   *
   * Through `ariaActiveDescendantElement`, as `FilterInput` does, because the
   * option is in the light DOM and the input in this shadow root, which an id
   * cannot cross. Feature-tested, the assignment being a silent no-op where it
   * is missing.
   */
  private linkActive(): void {
    const control = this.partNamed('control')
    const active = !this.open
      ? undefined
      : this.onCreate
        ? this.partNamed('create')
        : (this.listbox?.options ?? []).find((option) => option.active && !option.hidden)
    this.tell(active)
    if (!control || !('ariaActiveDescendantElement' in control)) {
      return
    }
    ;(
      control as Element & { ariaActiveDescendantElement: Element | null }
    ).ariaActiveDescendantElement = active ?? null
  }

  /**
   * Says the highlight, and the count as the list opens, where VoiceOver
   * would not.
   *
   * **VoiceOver does not read the option `aria-activedescendant` points to**
   * while focus is in a text field, so on Apple devices the arrows moved
   * through the list in silence. React Aria says the option there, with
   * "selected" where it is chosen, and how many there are as the list opens.
   * Only when the highlight moves to another option, so an update that leaves
   * it where it was says nothing.
   */
  private tell(active: Element | null | undefined): void {
    if (!this.open) {
      this.told = undefined
      return
    }
    /* Only to a reader in the field: a list opened by a script, with focus
       elsewhere, says nothing. */
    if (
      (active ?? null) === this.told ||
      !onApple() ||
      (this.renderRoot as ShadowRoot).activeElement !== this.partNamed('control')
    ) {
      return
    }
    /* After the list has drawn what was typed, never before. Typing opens the
       list in the same task that narrows it, and this element updates first:
       measured before this, typing "g" said "4 results. Go" over a list
       showing one option, which the list itself said as "1 result". */
    if (this.listbox?.isUpdatePending) {
      void this.listbox.updateComplete.then(() => this.linkActive())
      return
    }
    /* Counted again until an option is said with it. A list opened before
       the typing kept the count from the open: opened with a click, typing
       "g" said "3 results. Go" over a list showing one option. */
    if (this.told === undefined || this.counted !== '') {
      this.counted = this.countSaid(this.reachable.length)
    }
    this.told = active ?? null
    const option = active as (Element & { selected?: boolean; text?: string }) | undefined
    const words =
      option?.text === undefined
        ? (active?.textContent?.trim() ?? '')
        : option.selected
          ? formatWords(this, 'selectedLabel', { name: option.text })
          : option.text
    /* The count goes with the first option said, which the highlight often
       reaches in the update after the one that opened the list. */
    this.status.say([this.counted, words].filter(Boolean).join('. '))
    if (active) {
      this.counted = ''
    }
  }

  /** How many options there are, said as the list opens, and read again until an option is said with it. */
  private counted = ''

  /**
   * How many options are left, in `results-label`, or in the deprecated
   * `result-label` for one where a page still sets it.
   */
  private countSaid(count: number): string {
    return this.resultLabel
      ? countLabel(count, this.resultLabel, this.resultsLabel, wordsLocale(this))
      : formatWords(this, 'resultsLabel', { count })
  }

  /**
   * Says the option a choice changed, for VoiceOver, which says nothing when
   * `aria-selected` changes: `Beta, selected` for one taken, and its words
   * alone for one let go, as the highlight says an option not chosen.
   *
   * **The option the choice changed, read from the values before and after.**
   * With `multiple` the value is the whole list, and the option was looked up
   * by it, so no option matched and no choice was ever said: measured with
   * Beta chosen, Enter let it go and the live region kept `Beta, selected`.
   */
  private sayChoice(before: readonly string[], after: readonly string[]): void {
    const taken = this.multiple ? after.find((one) => !before.includes(one)) : after[0]
    const changed = taken ?? before.find((one) => !after.includes(one))
    const option = this.listbox?.options.find((one) => one.value === changed)
    if (!option) {
      return
    }
    this.status.say(
      taken === undefined ? option.text : formatWords(this, 'selectedLabel', { name: option.text }),
    )
  }

  /**
   * Takes what the list announced and stops it there.
   *
   * The listbox says `helix-before-change` under its own name, and a consumer
   * listening on this element would otherwise hear two changes for one choice,
   * one of them naming a control they did not put on the page.
   */
  private readonly handleChange = (event: Event): void => {
    event.stopPropagation()
    /* From the event rather than from the listbox, which is one choice behind:
       it carries what is being *proposed*, dispatched before it is applied,
       which is what makes it refusable. The listbox never applies it anyway,
       since this element passes `.value` down and that is a consumer declaring
       ownership. */
    const { value } = (event as HelixBeforeChangeEvent).detail
    const before = this.values
    /* And nothing happens on a refusal. Refusing a change should leave the
       control where it was, not clear the filter and shut the panel as though
       it had been taken. */
    if (!this.requestValue(value)) {
      event.preventDefault()
      return
    }
    if (onApple()) {
      this.sayChoice(before, this.valuesIn(value))
    }
    // Either way the search is spent: it found what it was for.
    this.emptied = false
    this.typed = ''
    this.suggestion = ''
    this.listbox?.requestFilter('')
    if (!this.multiple) {
      this.close()
    }
  }

  /**
   * Anywhere in the field opens the list, and puts the caret where typing goes.
   *
   * On the field rather than on the `<input>`. The caret is a sibling of the
   * input and so is the tag strip, so a handler on the input alone leaves the
   * one part of the control that visibly says "this opens" doing nothing.
   * Anything drawn inside the field is the field.
   *
   * A tag is the exception, because a tag is its own control: its dismiss
   * removes a choice, and opening the list on the way past would leave the
   * reader looking at a panel they did not ask for. Read from the composed
   * path, since the press lands on a button inside the tag's shadow root and
   * the event has retargeted by the time it arrives here.
   *
   * It only ever opens. Closing is Escape, a choice, or leaving, which is what
   * the input already did and what a text field wants: a control that closed
   * when you clicked into the middle of your own typing would be unusable.
   *
   * The tag is found by identity rather than by tag name. A name matches one
   * tier's element and leaves the other's press falling through to the open,
   * and a subclass under a third name is missed by both.
   */
  private readonly handleFieldClick = (event: MouseEvent): void => {
    if (this.isDisabled) {
      return
    }
    if (event.composedPath().some((node) => node instanceof HelixHeadlessTag)) {
      return
    }
    /* With `open-on="manual"`, a press into the text is for the caret in it;
       the caret indicator still opens. */
    const onText = event.composedPath().includes(this.partNamed('control') as EventTarget)
    this.refocusing = true
    this.partNamed('control')?.focus()
    this.refocusing = false
    if (!this.open && !(this.openOn === 'manual' && onText)) {
      if (event.detail > 0) {
        this.opening = 'none'
      }
      this.requestOpen(true)
    }
  }

  /**
   * The last chosen one goes, which is what Backspace on an empty field means.
   *
   * `MixinTokens` owns when this is asked for and this owns what it does: a
   * token here is a chosen option, so it leaves by the same door a dismissed
   * tag does.
   */
  protected override removeLastToken(): void {
    const last = this.values.at(-1)
    if (last !== undefined) {
      this.drop(last)
    }
  }

  /** The tags, which the arrow keys reach from the text. */
  protected override tokenElements(): HTMLElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('[part="tag"]')]
  }

  /**
   * Focus goes to the text field, the one tab stop, and never to a tag's remove
   * button ahead of it, where Enter or Space would take a choice away.
   */
  protected override get focusTarget(): HTMLElement | null {
    return this.partNamed('control') ?? super.focusTarget
  }

  /** One tag asking to be taken out of the set. */
  private readonly handleDismiss = (event: Event): void => {
    event.stopPropagation()
    const tag = event.currentTarget as HTMLElement
    this.drop(tag.dataset.value ?? '')
  }

  /**
   * Reports the answer and the verdict on it.
   *
   * The value rather than the typed text, which is the whole point of the
   * component: a form that received "jav" got the filter, not an option.
   */
  private sync(): void {
    /* Several answers as several entries, the way a native `<select multiple>`
       sends them; see `reportValues`. One answer as the string it is, since
       a single option's value may hold a comma. */
    const values = this.multiple ? this.values : this.value === '' ? [] : [this.value]
    /* The words where asked, read off the options as `chosen` reads them, and
       the value kept as the state a restored page reads back. */
    const words =
      this.formValue === 'text'
        ? new Map(optionsAmong(this.knownChildren).map((option) => [option.value, option.text]))
        : undefined
    const answers = words ? values.map((value) => words.get(value) ?? value) : values
    if (!this.multiple) {
      internalsOf(this).setFormValue(answers[0] ?? null, this.value)
    } else if (words && this.name !== '' && answers.length > 0) {
      const data = new FormData()
      for (const answer of answers) {
        data.append(this.name, answer)
      }
      internalsOf(this).setFormValue(data, this.value)
    } else {
      reportValues(internalsOf(this), this.name, answers)
    }
    this.reportRequired(this.value === '', this.valueMissingMessage, 'control')
  }

  /** A link option, once followed, closes the panel as a choice does. */
  private readonly handleLinkFollowed = (event: Event): void => {
    afterLinkFollowed(event, () => this.requestOpen(false))
  }

  override connectedCallback(): void {
    super.connectedCallback()
    auditChildren(this, 'option', 'option', 'it suggests nothing')
    auditChildren(this, 'listbox', 'listbox', 'its panel has no working list', true)
    this.addEventListener('helix-before-select', this.handleLinkFollowed)
    this.watcher = new MutationObserver(() => this.requestUpdate())
    this.watcher.observe(this, {
      attributeFilter: ['label', 'value'],
      characterData: true,
      childList: true,
      subtree: true,
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('helix-before-select', this.handleLinkFollowed)
    this.watcher?.disconnect()
    this.watcher = undefined
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* `<helix-option selected>` is the default value where none is written,
       as `<option selected>` is for a native `<select>`. See `Select`. */
    if (this.childrenKnown && this.defaultValue === '' && !this.hasAttribute('default-value')) {
      const declared = optionsAmong(this.knownChildren)
        .filter((option) => option.defaultSelected)
        .map((option) => option.value)
      if (declared.length > 0) {
        this.defaultValue = this.multiple ? declared.join(',') : (declared.at(-1) ?? '')
      }
    }
    if (this.creation === '') {
      this.onCreate = false
    }
    /* The panel follows `open` through the controller. The filter goes with a
       close, for the reason the class note records: a control reopened still
       narrowed is one whose second use starts from the first one's leftovers.

       All three, not the listbox's copy alone. A surviving `typed` is
       invisible on close, because a closed single-choice field shows the
       chosen words instead, and comes back with the list behind it showing
       everything the moment it reopens.

       With `open-on="manual"` the reader types into a shut field on purpose,
       so there only the close itself clears it.

       Here rather than in `updated`, so the close renders once, already
       cleared, instead of rendering the leftovers and then again without
       them. */
    if (!this.open && (this.openOn !== 'manual' || changed.has('open'))) {
      this.typed = ''
      this.suggestion = ''
      this.editing = false
      this.onCreate = false
      this.listbox?.requestFilter('')
    }
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  protected override updated(changed: PropertyValues): void {
    super.updated?.(changed)
    this.sync()
    this.linkActive()
    /* Recorded here, from what `combobox/sheet` decided as the list opened,
       so the combobox that documents both states is the one that records
       them. */
    this.toggleState('sheet', this.sheeted)
    this.toggleState('dragging', this.sheeter?.dragging ?? false)
    if (this.presentation !== 'popover' && !this.sheeter) {
      auditEntry(
        this,
        'presentation',
        'combobox/sheet',
        'its list opens as a popover',
        () => this.presentation !== 'popover' && !this.sheeter,
      )
    }
    void (this.listbox?.updateComplete ?? Promise.resolve()).then(() => this.markStatus())
    /* After the render, not during it: the input's value is a binding, so
       selecting a range of it before Lit has written it selects a range of the
       previous value.
     
       **And written here rather than left to the binding, because the binding
       stops writing.** Lit dirty-checks a property binding against the value it
       last wrote, not against the DOM, and typing changes the DOM underneath
       it. Type `r` into a list holding Ruby and the completion is `Ruby`, so
       the field is written `Ruby` with `uby` selected. Type `u` and the field
       is already `Ru` because the browser replaced the selection, and the
       completion is *still* `Ruby`: unchanged, so Lit writes nothing and
       `changed.has('suggestion')` is false, so nothing is selected either. The
       completion then appears on the first character and never again.
     
       Reconciled against what the input actually holds, which is the only thing
       that knows. */
    const control = this.partNamed<HTMLInputElement>('control')
    /* The same expression the template binds, because this has to agree with it
       in both directions. Writing only when there is a completion puts the
       field right while one is showing and leaves it stale afterwards: this
       reconcile writes behind Lit's back, so Lit's own dirty-check then
       believes the DOM already holds whatever it last wrote and declines to
       correct it. */
    const wanted = this.fieldText
    if (control && control.value !== wanted) {
      control.value = wanted
    }
    if (control && this.suggestion !== '') {
      control.setSelectionRange(this.typed.length, this.suggestion.length)
    }
    /* What a close clears is cleared in `willUpdate`, before the render. */
    if (this.open && changed.has('open')) {
      /* Opened by an arrow, the highlight goes where the arrow says. Opened
         with the chosen words in the field, they are selected, so the first
         letter typed replaces them. Only with focus in the field: Chromium's
         `select()` focuses the input, so a list a script opened, or a page
         served open, took focus from wherever the reader was. */
      if (this.opening !== undefined) {
        this.listbox?.highlight(this.opening)
        this.opening = undefined
        void this.listbox?.updateComplete.then(() => this.linkActive())
      }
      if (
        control &&
        !this.editing &&
        !this.multiple &&
        control.value !== '' &&
        (this.renderRoot as ShadowRoot).activeElement === control
      ) {
        control.select()
      }
    }
  }

  /**
   * What the field shows: the typed text while the reader types, and the
   * chosen words otherwise, open or closed.
   *
   * Measured before this: opening the list emptied the field, so a reader
   * arrowing in to check the choice lost sight of it.
   */
  private get fieldText(): string {
    /* A shut field shows what was typed only where typing does not open it,
       `open-on="manual"`, the reader having typed into it on purpose. */
    if (this.multiple || ((this.open || this.openOn === 'manual') && this.editing)) {
      return this.suggestion || this.typed
    }
    return this.word
  }

  /**
   * The list the field filters, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can replace, wrap
   * or omit it without reimplementing the whole template. The tag is
   * interpolated rather than written, so `tier` resolves it: this renders the
   * headless element, and a styled subclass that sets `tier` renders the styled
   * one from the same template.
   */
  protected renderListbox(): TemplateResult {
    /* Comments here and not in the template, which would ship them.

       The field's words are read off the options, and on the first render
       there are none: the slot has not been assigned yet, so a combobox with a
       value comes up empty. Assignment changes no property, so the default
       slot's `slotchange` is what schedules the update that fixes it.

       `empty`, `loading` and `error` are handed on to the list's own, with the
       text as each slot's fallback: a slot passed into another is assigned
       there whether or not anything fills it, so the list's fallback would
       never show.

       `no-results` is handed on only while something fills it: an assigned
       slot hides the list's own fallback, which is no-results-text or
       empty-text. */
    return html`<${this.tag('listbox')}
      part="listbox"
      id="listbox"
      exportparts="empty: listbox-empty, error: listbox-error, feedback: listbox-feedback,
        filter-icon: listbox-filter-icon, filter-mark: listbox-filter-mark, hint: listbox-hint,
        items: listbox-items, label: listbox-label, live: listbox-live, loading: listbox-loading,
        search: listbox-search, search-field: listbox-search-field,
        voice: listbox-voice, voice-level: listbox-voice-level, voice-level-canvas: listbox-voice-level-canvas, voice-listening: listbox-voice-listening, voice-status: listbox-voice-status, voice-where: listbox-voice-where"
      aria-label=${this.listLabel}
      empty-text=${this.emptyText}
      error-text=${this.loadError || this.errorText}
      loading-text=${this.loadingText}
      no-results-text=${this.noResultsText}
      lang=${handedLocale(this) || nothing}
      result-label=${this.resultLabel ?? ''}
      results-label=${this.resultsLabel}
      ?loading=${this.loading}
      ?multiple=${this.multiple}
      .value=${this.value}
      .chosenAgain=${() => this.close()}
      @helix-before-change=${this.handleChange}
      @change=${this.stopInner}
      @helix-before-filter=${this.stopInner}
      @helix-filter=${this.stopInner}
      @input=${this.stopInner}
    >
      <slot @slotchange=${() => this.requestUpdate()}></slot>
      <slot name="empty" slot="empty">${this.emptyText}</slot>
      <slot name="loading" slot="loading">${this.loadingText}</slot>
      <!-- No fallback: the list shows the error words itself and this slot
           after them, so words here would say them twice. -->
      <slot name="error" slot="error"></slot>
      <slot
        name="no-results"
        slot=${this.querySelector?.(':scope > [slot="no-results"]') ? 'no-results' : nothing}
        @slotchange=${() => this.requestUpdate()}
      ></slot>
    </${this.tag('listbox')}>`
  }

  /**
   * One chosen option, as a tag, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can replace, wrap
   * or omit it without reimplementing the whole template. The tag is
   * interpolated rather than written, so `tier` resolves it: this renders the
   * headless element, and a styled subclass that sets `tier` renders the styled
   * one from the same template.
   */
  protected renderTag(option: { text: string; value: string }): TemplateResult {
    return html`<${this.tag('tag')}
                    part="tag"
      exportparts="cell: tag-cell, dismiss: tag-dismiss, dismiss-mark: tag-dismiss-mark, label: tag-label, link: tag-link, start: tag-start"
                    data-value=${option.value}
                    dismiss-label=${formatWords(this, 'removeLabel', { name: option.text })}
                    ?dismissible=${!this.isDisabled && !this.readOnly}
                    .dismissTabStop=${false}
                    @helix-dismiss=${this.handleDismiss}
                    >${option.text}</${this.tag('tag')}
                  >`
  }

  /**
   * The caret saying the field opens, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting; and a method, so the
   * tier above replaces it by overriding. Those answer different people: the
   * slot is for the page and the method is for whoever is building the styled
   * layer, and a fallback with only the first is one a tier can restyle and
   * cannot change.
   *
   * **One em square by its own attributes**, which any stylesheet overrides.
   * An inline `<svg>` with a `viewBox` and no size fills the width it is given:
   * measured with no stylesheet, the caret was 1,264px tall, the field 1,289px,
   * and the panel opened above the top of the page.
   */
  protected renderIndicator(): TemplateResult {
    return html`<slot name="indicator">
      <svg part="indicator" fill="currentColor" width="1em" height="1em" viewBox=${caretDown.viewBox} aria-hidden="true">
        ${unsafeSVG(caretDown.content)}
      </svg>
    </slot>`
  }

  /**
   * The row offering to add what was typed, after the list.
   *
   * Written out twice rather than bound through `part=${…}`: a part is read
   * from the template as a literal, so a bound one is a `::part(create)` the
   * checks cannot pair with its `@csspart`. The keyboard arriving swaps the
   * element, and `linkActive` runs after the render that swaps it.
   */
  private renderCreate(): TemplateResult | typeof nothing {
    if (this.creation === '') {
      return nothing
    }
    /* A page's sentence without `{value}` is followed by the value in
       quotes, which is how the row read before the sentence held it. */
    const words = this.createLabel.includes('{value}')
      ? formatWords(this, 'createLabel', { value: this.creation })
      : html`${this.createLabel} "${this.creation}"`
    return this.onCreate
      ? html`<button part="create create-active" id="create" type="button" @click=${() => this.create()}>
          ${words}
        </button>`
      : html`<button part="create" id="create" type="button" @click=${() => this.create()}>
          ${words}
        </button>`
  }

  protected override render(): TemplateResult {
    return html`${this.renderLabel()}
      <div part="field" @click=${this.handleFieldClick}>
        <slot name="start"></slot>
        ${
          this.multiple && this.chosen.length > 0
            ? this.renderTokenRow(
                repeat(
                  this.shown,
                  (option) => option.value,
                  (option) => this.renderTag(option),
                ),
                this.restCount,
              )
            : nothing
        }
        <input
          part="control"
          id=${this.controlId}
          type="text"
          role="combobox"
          autocomplete=${(this.fills ? 'off' : this.autocomplete) || nothing}
          spellcheck="false"
          aria-controls="listbox"
          aria-autocomplete=${this.suggest ? 'both' : 'list'}
          aria-expanded=${this.open ? 'true' : 'false'}
          aria-describedby=${this.describedBy ?? nothing}
          aria-invalid=${this.invalidity ?? nothing}
          aria-required=${this.required ? 'true' : nothing}
          placeholder=${(this.chosen.length > 0 || this.unresolved ? '' : this.placeholder) || nothing}
          ?disabled=${this.isDisabled}
          ?readonly=${this.readOnly}
          .value=${this.fieldText}
          @focus=${this.handleFocus}
          @input=${this.handleInput}
          @keydown=${this.handleKeydown}
          @keypress=${this.handleKeypress}
        />
        <slot name="end"></slot>
        ${this.renderIndicator()}
      </div>
      ${this.sheeter?.drawSheet('backdrop') ?? nothing}
      <div part="surface" popover="manual" ?hidden=${!this.open}>
        ${this.sheeter?.drawSheet('grip') ?? nothing}${this.renderListbox()}
        ${this.renderCreate()}
      </div>
      ${this.renderHint()}${this.renderFeedback()}${drawStatus(this.status)}
      ${drawAutofill({
        autocomplete: this.fills ? this.autocomplete : '',
        disabled: this.isDisabled || this.readOnly,
        multiple: this.multiple,
        onFill: (value) => this.requestValue(value),
        options: optionsAmong(this.knownChildren),
        value: this.value,
      })}`
  }

  /** Whether a browser's autofill fills the hidden select, rather than the text field. */
  private get fills(): boolean {
    return !this.allowsCustomValue && this.autocomplete !== 'off' && this.autocomplete !== ''
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-combobox': HelixHeadlessCombobox
  }
}
