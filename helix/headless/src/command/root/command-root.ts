import {
  auditChildren,
  chordParts,
  customElement,
  type DataOptionItem,
  drawStatus,
  formatWords,
  type HelixBeforeChangeEvent,
  type HelixBeforeFilterEvent,
  HelixBeforeSelectEvent,
  HelixElement,
  HelixSelectEvent,
  keyNames,
  type ListedControl,
  listControls,
  MixinControllerOpen,
  matchesChord,
  onApple,
  registerShortcut,
  runControl,
  type SelectDetail,
  StatusController,
  timeConverter,
  words,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import type { HelixHeadlessListbox } from '../../listbox/root/listbox-root.js'
import { optionsAmong } from '../../option/among.js'
/* Relative, so this registers the base pair and the styled file's identical
   imports register the styled pair. `tier` picks which the template asks for. */
import '../../dialog/index.js'
import '../../listbox/index.js'
import '../../option/index.js'

/** Whether an element is in a custom state, where the engine can say. */
const says = (element: Element | null, state: string): boolean => {
  try {
    return element?.matches(`:state(${state})`) ?? false
  } catch {
    return false
  }
}

/** The value a control on screen is listed under, followed by its place in the list. */
const CONTROL = 'helix-control:'

/**
 * @summary A command palette: a list of commands that opens from anywhere on the page and filters as you type.
 *
 * @description
 * The list is a `Listbox`, which handles filtering, the empty state, the match
 * highlight, `aria-activedescendant`, scrolling an option into view, and moving
 * between options with the keyboard. The palette adds a dialog and a hotkey
 * that opens it.
 *
 * The palette keeps no value. It is not a form control and submits nothing.
 * Choosing an option dispatches `helix-before-select` once. To remember the last
 * command, store it yourself. An option with `href` is a link to a page, which
 * the browser follows once the palette has closed.
 *
 * The hotkey listener is on the document, so the hotkey works from anywhere on
 * the page, including inside another control's text field, whether or not the
 * palette is open. `mod` means Command on a Mac and Control elsewhere, so you
 * write one binding.
 *
 * With `inline`, the palette is drawn in the page with no dialog, as a search
 * over a list that is always shown.
 *
 * **Pages.** A command can open a page of commands of its own, as a palette
 * offers "Change theme" and then the themes. Give the option `opens` with a
 * name, and slot the page's commands as `page:` and that name:
 *
 * ```html
 * <helix-command>
 *   <helix-option value="theme" opens="theme">Change theme</helix-option>
 *   <helix-option value="dark" slot="page:theme">Dark</helix-option>
 *   <helix-option value="light" slot="page:theme">Light</helix-option>
 * </helix-command>
 * ```
 *
 * Choosing the opener says `helix-before-select` with its value, and canceling it
 * keeps the page that is shown. The list then shows the page, named by the
 * opener's words, and a screen reader hears those words. Backspace in an empty
 * filter goes back, and a screen reader hears the name of the page it goes
 * back to. `page` says which page is shown.
 *
 * The filter is cleared when the palette closes, so each opening starts from
 * the full list. Combobox and Select do the same. As typing narrows the list, a
 * screen reader hears how many commands are left, such as "3 commands".
 *
 * **Keyboard.** Focus goes to the filter field as the palette opens, with no
 * command highlighted, as in React Aria's Autocomplete, so Enter runs nothing
 * until you type or press Down. Typing highlights the first command left, and
 * the highlight moves through the commands while you type. Emptying the filter
 * puts the list back as it opened, with no command highlighted and the list at
 * its top. Escape clears the filter before it closes the palette, so a hint
 * for Escape in the `footer` slot says Clear while the filter holds text.
 *
 * | Key | What it does |
 * |---|---|
 * | `hotkey`, Command or Control with K by default | Opens the palette from anywhere on the page, or closes it. With `inline`, puts focus in its filter field. |
 * | Down, Up | Moves the highlight to the next or the previous command, round from the last to the first. |
 * | Page Down, Page Up | Moves the highlight by as many commands as the list shows at once. |
 * | Home, End | Move the caret in the filter field. With `home-end="list"`, move the highlight to the first or the last command. |
 * | Left, Right | Move the caret in the filter field. |
 * | Enter | Runs the highlighted command, or follows it where it is a link, and closes the palette. On a command with `opens`, shows its page. |
 * | Command or Control with Enter | Takes the highlighted command's `alternate` destination, where it has one. |
 * | Backspace | In an empty filter on a page, goes back to the page before. |
 * | Escape | Clears the filter. With the filter empty, closes the palette and puts focus back where it was. |
 * | Tab | Stays in the palette, which is modal. With `inline`, moves on through the page. |
 *
 * **ARIA.** The palette is a modal `dialog` named by `label`, or with
 * `inline` no dialog at all. Inside it the filter field is a text field with
 * `aria-autocomplete="list"`, `aria-controls` on the list, and
 * `aria-activedescendant` on the highlighted command, as the field of React
 * Aria's `Autocomplete` is. The commands are a `listbox` of `option`s. How many commands typing left, the empty text and
 * the loading text are said in a polite live region.
 *
 * A tier of your own registers its own option, and in development a palette
 * holding one nobody registered says so.
 *
 * Under `controls`, each control is listed with its shortcut. Choosing one closes the palette and presses it, or
 * moves focus into a field. `unlisted` on a control, or on a region around it,
 * leaves it out.
 *
 * @since 0.1.0
 * @status stable
 * @category navigation
 * @aliases Command palette, Quick open, Spotlight
 * @use Commands you find by typing, opened from anywhere on the page with a shortcut.
 * @instead menu - Commands that open from one trigger, such as a row's More button.
 * @instead combobox - One value for a form, found by typing.
 * @instead find - Words to find in the content on the page.
 * @anatomy dialog-surface
 * @anatomy listbox-search-field
 * @anatomy listbox-items
 * @anatomy footer?
 * @practice Import Command alone for commands written as options. - The palette registers Option itself, since it draws the controls on screen as options.
 * @practice {controls} Set `controls` to find any control on screen. - Every labeled Helix control puts itself on the page's list, and the palette lists the ones you can reach once you type.
 * @documentation https://fusion.dev/design/components/command
 *
 * @slot - The commands, and any groups of them.
 * @slot empty - What the palette shows when typing matches no commands, for content richer than `empty-text`.
 * @slot error - Content the palette shows after `error-text` while it is set, such as a button that tries again.
 * @slot filter-icon - Replaces the magnifying glass in the filter field.
 * @slot footer - Content under the list, such as the keys that work in the palette.
 * @slot header - Content above the filter field, such as a title or the scope being searched. A heading here does not rename the palette, which `label` names.
 * @slot loading - What the palette shows while the commands load, for content richer than `loading-text`.
 * @slot no-results - What the palette shows when typing matches no commands, for content richer than `no-results-text`.
 *
 * @event {HelixBeforeCloseEvent} helix-before-close - The palette is about to close. Cancelable: cancel it to keep it open.
 * @event {HelixBeforeFilterEvent} helix-before-filter - Fired as the user types, with the text the list is filtered by. Cancelable: cancel it to leave the list unfiltered and filter the commands yourself, for example on a server while `loading` is set.
 * @event {HelixBeforeOpenEvent} helix-before-open - The palette is about to open. Cancelable: cancel it to keep it closed.
 * @event {HelixBeforeSelectEvent} helix-before-select - A command was chosen, with its `href` where the option is a link. Cancelable: cancel it to keep the palette open, and to keep the browser from following the link.
 * @event {HelixFilterEvent} helix-filter - Fired after the list is filtered, with the text it is filtered by.
 * @event {HelixLoadMoreEvent} helix-load-more - Fired once the list is scrolled within a screen of its end, once for each number of commands, and not while `loading` is set. Add the next page and set `loading` while you fetch it.
 * @event {HelixSelectEvent} helix-select - Fired after a choice stood, with the same detail as `helix-before-select`. Run the command from it.
 * @event {ToggleEvent} toggle - The palette opened or closed. The event carries `newState` and `oldState`.
 *
 * @csspart control - A control on screen, listed with `controls`.
 * @csspart control-description - Its region's name.
 * @csspart control-item - Its row.
 * @csspart control-item-active - Its row while the keyboard is on it.
 * @csspart control-item-selected - Its row while selected.
 * @csspart control-label - Its name.
 * @csspart control-text - Its name and region, as one column.
 * @csspart controls - The group of controls on screen.
 * @csspart controls-items - What holds the group's controls.
 * @csspart controls-label - The group's heading.
 * @csspart dialog - The dialog the palette opens in. Its box is `dialog-surface`.
 * @csspart dialog-body - The dialog's slot for its content, which holds the list. It draws no box until you give it one.
 * @csspart dialog-dismiss - The dialog's close control, drawn when the dialog is `dismissible`.
 * @csspart dialog-dismiss-mark - The glyph on the dialog's close control, where none is slotted.
 * @csspart dialog-footer - The dialog's slot for its actions, which holds the `footer` row. It draws no box until you give it one.
 * @csspart dialog-header - The dialog's slot for its title. It draws no box until you give it one.
 * @csspart dialog-surface - The box of the dialog the palette opens in, forwarded from `Dialog`.
 * @csspart footer - The row under the list.
 * @csspart listbox - The listbox inside the palette.
 * @csspart listbox-empty - The text shown when the filter matches no commands.
 * @csspart listbox-error - The text shown while `error-text` is set.
 * @csspart listbox-feedback - The listbox's error message.
 * @csspart listbox-filter-icon - The icon beside the filter field.
 * @csspart listbox-filter-mark - The default icon beside the filter field, drawn when no icon is slotted.
 * @csspart listbox-hint - Help text under the list.
 * @csspart listbox-items - The list of commands.
 * @csspart listbox-label - The label above the list.
 * @csspart listbox-live - The listbox's `live` part, a live region that holds the empty and loading text, and how many commands typing left, for screen readers.
 * @csspart listbox-loading - The text shown while the commands are loading.
 * @csspart listbox-search - The region that holds the filter field.
 * @csspart listbox-search-field - The filter field.
 * @csspart listbox-voice - The dictation button in the filter field, under `voice`.
 * @csspart listbox-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart listbox-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart listbox-voice-listening - The dictation button while it listens.
 * @csspart listbox-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart listbox-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart live - The region a screen reader announces the page shown from, by the words of the command that opens it, drawn once there is one to say. Visually hidden in the styled tier.
 *
 * @cssstate empty - The list shows no commands: there are none, or typing hid every one.
 * @cssstate error - While `error-text` is set.
 * @cssstate loading - While `loading` is set.
 * @cssstate no-results - Typing hid every one of the commands, where there are some.
 * @cssstate open - While the palette is open.
 */
@customElement('helix-headless-command')
export class HelixHeadlessCommand extends MixinControllerOpen(HelixElement) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-command': { placeholder: 'Befehle suchen' } })`.
   */
  static words = 'helix-command'

  /**
   * Lists the controls on screen below the palette's own commands, once the
   * reader types: every labeled Helix button, field, tab, switch and the
   * rest, by its name, with its shortcut. Choosing one closes the palette and
   * presses the control, or moves focus into a field.
   *
   * A control that is disabled, inert, hidden or under `unlisted` is left out,
   * and so is anything inside the palette. Off by default, so a palette used
   * as a search box lists only what it holds.
   */
  @property({ type: Boolean })
  controls = false

  /** The heading over the controls on screen. */
  @words
  @property({ attribute: 'controls-label' })
  controlsLabel = 'On this screen'

  /**
   * Draws a control that closes the palette, in the dialog's corner.
   *
   * Handed on to the dialog the palette opens in. Escape and a press on the
   * scrim close it either way; a phone has neither key nor much scrim, so a
   * palette that fills a narrow screen needs a way out it can see.
   */
  @property({ reflect: true, type: Boolean })
  dismissible = false

  /**
   * The text shown when the filter matches no commands.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'No commands'

  /**
   * What the list says when its commands could not be loaded, such as after a
   * request to a server fails. Empty, null or no attribute is no error, so
   * removing the attribute clears it. Passed to the list, which shows it
   * under any commands there are and tells screen readers.
   */
  @property({ attribute: 'error-text' })
  errorText: string | null = ''

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Commands'

  /**
   * How long typing rests before the commands are filtered, in milliseconds, so
   * a palette filtered on a server sends one `helix-before-filter` for a word. `0`
   * filters on every keystroke. See Listbox's `filter-delay`. The attribute
   * also takes a CSS time, such as `300ms`.
   */
  @property({ attribute: 'filter-delay', converter: timeConverter('filter-delay', 0) })
  filterDelay = 0

  /**
   * Whether a command is kept by the filter: a function given the command's
   * words and the filter, trimmed, that returns `true` to keep it showing, as
   * React Aria's `Autocomplete` takes `filter`. See Listbox's `filterMatch`.
   *
   * Absent, a command is kept where its words hold the filter, in any case. A
   * property only, there being no way to write a function in markup.
   */
  @property({ attribute: false })
  filterMatch?: ((text: string, filter: string) => boolean) | undefined

  /**
   * Where Home and End go from the filter field.
   *
   * Absent, they move the caret, as APG's combobox has them. `list` moves the
   * highlight to the first or the last command, as React Aria's Autocomplete
   * does, and Shift with either still selects the text.
   */
  @property({ attribute: 'home-end' })
  homeEnd?: 'list'

  /**
   * The key that opens the palette, written as `mod+k`, `shift+p`, or `k`,
   * in Kbd's chord spelling: `mod` is Command or Control, `ctrl`, `cmd`,
   * `alt` and `shift` the keys they name.
   *
   * Empty turns it off, for a consumer who opens the palette from a button or
   * from their own shortcut handler. There is no list of defaults to fight
   * with: one key, said once.
   */
  @property()
  hotkey = 'mod+k'

  /**
   * What the hotkey does, as a list of the page's shortcuts says it, with
   * `{label}` for the palette's `label`.
   */
  @words
  @property({ attribute: 'hotkey-label' })
  hotkeyLabel = 'Open {label}'

  /**
   * Draws the palette in the page, where it stands, with no dialog: a search
   * over a list of commands, as React Aria's Autocomplete is drawn.
   *
   * The list is always shown, and `hotkey` puts focus in its filter field.
   * Choosing a command says `helix-before-select` and leaves the list where it is,
   * and `open`, `toggle` and the dialog's parts do nothing.
   */
  @property({ reflect: true, type: Boolean })
  inline = false

  /**
   * The commands as data, for a palette too long to draw whole: each a value,
   * which is also its words, or a record with a `value`, a `label` and
   * `disabled`. Handed to the list, which draws only the commands in sight and
   * reads no children while it is set. See Listbox's `items`.
   *
   * Choosing one says `helix-before-select` with its value, as a child option does.
   * A command that is a link, or that has an `alternate`, is an option you
   * write as a child.
   */
  @property({ attribute: false })
  items: readonly DataOptionItem[] | undefined = undefined

  /**
   * Accessible name for the overlay, which has no visible heading.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * How the commands are laid out, as Listbox's `layout`: `grid` draws them in
   * rows and columns, for a palette of icons or emoji, and the arrow keys
   * follow the rows and the columns. Absent is one command under another.
   */
  @property({ reflect: true })
  layout?: 'grid' | 'stack'

  /**
   * The old name of `error-text`, read only where a page sets it.
   *
   * @deprecated Use `error-text`. Removed in the next release.
   */
  @property({ attribute: 'load-error' })
  loadError?: string | null

  /**
   * Whether the commands are still loading, for a palette that asks a server
   * for them as the user types.
   *
   * Passed to the list, which shows `loading-text` and tells screen readers.
   */
  @property({ reflect: true, type: Boolean })
  loading = false

  /**
   * The text shown while the commands load.
   */
  @words
  @property({ attribute: 'loading-text' })
  loadingText = 'Loading'

  /**
   * The text shown when typing hides every one of the commands, where there are
   * some. Absent, `empty-text` shows. See Listbox's `no-results-text`.
   */
  @property({ attribute: 'no-results-text' })
  noResultsText?: string

  /**
   * The page of commands shown, by name: empty for the commands you write
   * with no `slot`, or a name for the commands slotted as `page:` and the
   * name, such as `slot="page:theme"`.
   *
   * An option with `opens` set to a name goes to that page when it is chosen,
   * in place of running, and Backspace in an empty filter goes back to the
   * page before. Closing the palette goes back to the first page. Set it to
   * open the palette on a page of your choosing.
   */
  @property()
  page = ''

  /** The pages gone through to reach this one, which Backspace walks back. */
  private trail: string[] = []

  /**
   * The text shown in the filter field before anything is typed.
   */
  @words
  @property()
  placeholder = 'Search commands'

  /**
   * What a screen reader hears when typing leaves one command, where
   * `results-label` should not say it. `{count}` is the count.
   *
   * @deprecated Write every form in `results-label`, as `{count, plural, one
   * {# command} other {# commands}}`. Removed in the next major version.
   */
  @property({ attribute: 'result-label' })
  resultLabel?: string

  /**
   * What a screen reader hears when typing narrows the commands. `{count}` is
   * how many are left, written in the locale, and each language writes the
   * forms it has: `{count, plural, one {# polecenie} few {# polecenia} many
   * {# poleceń} other {# polecenia}}`.
   */
  @words
  @property({ attribute: 'results-label' })
  resultsLabel = '{count, plural, one {# command} other {# commands}}'

  /**
   * Draws a dictation button in the search field, which listens through the
   * page's speech engine and types what it hears, as a field's `voice` does.
   */
  @property({ type: Boolean })
  voice = false

  /**
   * Whether the consumer put anything under the list.
   *
   * Asked of the slot rather than of CSS. A wrapper holding a slot always has a
   * child element, which is the slot, so `:not(:has(*))` on it is never true
   * and an empty footer would draw its rule and its padding over nothing. Steps
   * was caught by the same thing.
   *
   * Read from the children before each render, and heard from the slot when
   * they change. The slot alone left the first render without its footer and a
   * second to follow, and a hydrated palette without one for good: a
   * declarative shadow root reports its slots before anything listens.
   */
  @state()
  private footed = false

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
   * Answers the hotkey from wherever the reader is.
   *
   * On the document rather than on this element, which is never the thing with
   * focus: a palette that only answered when it already had focus would be a
   * palette nobody could open.
   *
   * `preventDefault` because every key worth using is already the browser's.
   * Command-K focuses the address bar in some browsers and opens a search in
   * others, and a palette that opened underneath one of those would be a
   * palette the reader never sees.
   *
   * Nothing where the page has already canceled the press, such as an editor
   * that adds a link with Command-K.
   */
  private readonly handleHotkey = (event: KeyboardEvent): void => {
    /* Core's chord, read both ways, so `mod` is Command or Control on any
       keyboard: a palette summoned by the habit of either platform. */
    if (
      event.defaultPrevented ||
      (!matchesChord(event, this.hotkey, true) && !matchesChord(event, this.hotkey, false))
    ) {
      return
    }
    event.preventDefault()
    if (this.inline) {
      this.searchField?.focus()
      return
    }
    this.requestOpen(!this.open)
  }

  /** The list's filter field, where a reader types. */
  private get searchField(): HTMLInputElement | null {
    return (
      this.listbox?.renderRoot?.querySelector<HTMLInputElement>('[part="search-field"]') ?? null
    )
  }

  /**
   * Takes what the list announced and says it under this element's name.
   *
   * The listbox says `helix-before-change`, which is the right word for a control that
   * holds a value and the wrong one for a palette: nothing here changed, a
   * command ran. It is stopped and re-announced rather than relayed, so a
   * consumer hears one event naming the element they put on the page.
   *
   * **And refused, so the list keeps no answer.** A listbox holding what was
   * chosen hears the same row chosen again as no change and says nothing, so
   * the command a reader ran last, which on a site is the page they are on,
   * could not be run again: Enter did nothing and the palette stayed open.
   */
  private readonly handleChange = (event: Event): void => {
    event.stopPropagation()
    event.preventDefault()
    const { value } = (event as HelixBeforeChangeEvent).detail
    const control = value.startsWith(CONTROL)
      ? this.onScreen[Number(value.slice(CONTROL.length))]
      : undefined
    if (control) {
      /* Closed first, so focus is back on the page before the control takes it. */
      this.requestOpen(false)
      void this.updateComplete.then(() => runControl(control))
      return
    }
    if (!this.choose({ value })) {
      return
    }
    /* A command that opens a page goes there, and the palette stays open. */
    const opens = (this.listbox?.options ?? []).find((option) => option.value === value)?.opens
    if (opens) {
      this.goTo([...this.trail, this.page], opens)
      return
    }
    this.requestOpen(false)
  }

  /**
   * Shows a page of commands, with the trail that leads back from it. The
   * filter starts empty, as it does on opening, and the field keeps focus.
   */
  private goTo(trail: string[], page: string): void {
    this.trail = trail
    this.page = page
    this.listbox?.requestFilter('')
    void this.updateComplete.then(() => {
      this.searchField?.focus()
      /* The list is renamed for the page, and a name that changes is not
         announced, so the page is said by its name. */
      if (this.listName !== '') {
        this.status.say(this.listName)
      }
    })
  }

  /** The region the page shown is said from as it changes. */
  private readonly status = new StatusController(this)

  /** Backspace in an empty filter, on a page, goes back to the page before. */
  private readonly handleBack = (event: KeyboardEvent): void => {
    if (
      event.key !== 'Backspace' ||
      this.page === '' ||
      event.composedPath()[0] !== this.searchField ||
      this.searchField?.value !== ''
    ) {
      return
    }
    event.preventDefault()
    const trail = [...this.trail]
    this.goTo(trail, trail.pop() ?? '')
  }

  /**
   * The list's name: the palette's, or on a page, the words of the command
   * that opens it.
   */
  private get listName(): string {
    if (this.page === '') {
      return this.label || this.fallbackLabel
    }
    const opener = optionsAmong(this.knownChildren).find((option) => option.opens === this.page)
    return opener?.text || this.label || this.fallbackLabel
  }

  /**
   * The row under the keyboard, read from the `active` property the listbox
   * writes on each option.
   *
   * Off the options rather than a reference the listbox hands over, because
   * they are this element's own light DOM children and already say it.
   */
  private get activeOption(): (Element & { alternate?: string; value?: string }) | null {
    return (
      this.listbox?.options.find((option) => option.active && !option.hidden) ??
      this.querySelector('[data-active]')
    )
  }

  /**
   * Takes the row's second destination, where the reader asked for it.
   *
   * **Command intercepts rather than Listbox reporting, and that is the whole
   * design.** Enter belongs to the listbox: it owns the active row, it decides
   * what choosing means, and it announces `helix-before-change`. Teaching it about a
   * modifier would put a palette's idea of a second destination inside a
   * control that is also a select and a combobox, neither of which has one.
   *
   * So this listens in the capture phase, before the listbox sees the key, and
   * only for the one combination that means something here. Anything else falls
   * straight through and the listbox behaves exactly as it always did.
   *
   * `mod` is Command on a Mac and Control elsewhere, which is what `hotkey`
   * already means by it two methods up.
   *
   * The pointer takes the same path for the same reason: a modifier-click on a
   * row is the same intent as a modifier-Enter on it, and both have to be
   * stopped before the row announces its ordinary selection.
   */
  private readonly handleAlternate = (event: KeyboardEvent | MouseEvent): void => {
    if (!(event.metaKey || event.ctrlKey) || !(this.open || this.inline)) {
      return
    }
    if (event instanceof KeyboardEvent && event.key !== 'Enter') {
      return
    }
    const row =
      event instanceof KeyboardEvent
        ? this.activeOption
        : (event.target as Element | null)?.closest?.(
            '[data-active], helix-option, helix-headless-option',
          )
    const alternate = (row as { alternate?: string } | null)?.alternate
    if (row === null || row === undefined || !alternate) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    const held = event instanceof KeyboardEvent && event.repeat
    if (!held && this.choose({ alternate: true, value: alternate })) {
      this.requestOpen(false)
    }
  }

  /**
   * Asks whether a command may run, and says it was chosen once nobody
   * refused: `helix-before-select`, then `helix-select` with the same detail.
   */
  private choose(detail: SelectDetail): boolean {
    if (!this.dispatchEvent(new HelixBeforeSelectEvent(detail))) {
      return false
    }
    this.dispatchEvent(new HelixSelectEvent(detail))
    return true
  }

  /*
   * Keeps an option's own announcement inside the palette.
   *
   * Every option says `helix-before-select` when it is chosen, which is how the list
   * hears it, and the options are light DOM children of this element, so it
   * carries straight on out to the consumer: two selections for one command
   * under one event name, told apart only by the target. The one this element
   * dispatches has itself as the target and is let past.
   *
   * `stopImmediatePropagation`, not `stopPropagation`. The consumer's listener
   * is on this same element, and stopping propagation only keeps an event off
   * the *next* node, so every other listener already bound here still runs. The
   * listbox hears it well before this, from inside the shadow root, so nothing
   * this element needs is lost by ending it here.
   */
  private readonly swallowOptionSelect = (event: Event): void => {
    if (event.target === this) {
      return
    }
    event.stopImmediatePropagation()
    /* A row that is a link is said under this element's name with its `href`,
       and the palette closes as it does for any command. Canceled, the palette
       stays open and the row does not follow its link, so a client-side router
       takes it. */
    const { href, value } = (event as HelixBeforeSelectEvent).detail
    if (href === undefined) {
      return
    }
    if (!this.choose({ href, value })) {
      event.preventDefault()
      return
    }
    this.requestOpen(false)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    auditChildren(this, 'option', 'option', 'the palette lists no commands')
    auditChildren(this, 'listbox', 'listbox', 'the palette has no working list', true)
    this.addEventListener('helix-before-select', this.swallowOptionSelect)
    /* Capture, so both reach this before the listbox and the row do. */
    this.addEventListener('keydown', this.handleAlternate, { capture: true })
    this.addEventListener('keydown', this.noteEscape, { capture: true })
    this.addEventListener('keydown', this.handleBack)
    this.addEventListener('click', this.handleAlternate, { capture: true })
    document.addEventListener('keydown', this.handleHotkey)
    this.unregister = registerShortcut({
      keys: () => (this.inline ? '' : this.hotkey),
      label: () => formatWords(this, 'hotkeyLabel', { label: this.label || this.fallbackLabel }),
      owner: this,
    })
  }

  /** Takes the hotkey off the page's list of shortcuts. */
  private unregister: (() => void) | undefined

  /** The controls on screen, read as the palette opens. */
  @state()
  private onScreen: ListedControl[] = []

  /** What the reader has typed, since the controls are listed only once they type. */
  @state()
  private typed = ''

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.unregister?.()
    this.removeEventListener('helix-before-select', this.swallowOptionSelect)
    this.removeEventListener('keydown', this.handleAlternate, { capture: true })
    this.removeEventListener('keydown', this.noteEscape, { capture: true })
    this.removeEventListener('keydown', this.handleBack)
    this.removeEventListener('click', this.handleAlternate, { capture: true })
    document.removeEventListener('keydown', this.handleHotkey)
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* Closing goes back to the first page, so the next opening starts there. */
    if (changed.get('open') === true && !this.open) {
      this.trail = []
      this.page = ''
    }
    if (this.childrenKnown) {
      this.footed = this.knownChildren.some((child) => child.slot === 'footer')
    }
    /* The controls on screen are read as the palette opens, here rather than
       in `updated`, so the opening renders them in its own pass instead of a
       second one. */
    if (changed.has('open') && this.open) {
      this.readControls()
    }
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
  }

  /**
   * The list's loading, error and empty states on the host too, so a page
   * styles the whole palette from them, as Combobox does. Read once the list
   * has drawn its filter, since `hidden` is what the filter writes onto a
   * command.
   */
  private markStatus(): void {
    const list = this.listbox
    const options = list?.options ?? []
    const shown = options.some((option) => !option.hidden)
    const settled = list !== null && !this.loading
    this.toggleState('loading', this.loading)
    this.toggleState('error', Boolean(this.loadError || this.errorText))
    if (this.items !== undefined) {
      /* Commands drawn from `items` are the list's own, and it says what it
         shows in its states, which a browser reads with `:state()`. */
      this.toggleState('empty', settled && says(list, 'empty'))
      this.toggleState('no-results', settled && says(list, 'no-results'))
      return
    }
    this.toggleState('empty', settled && !shown)
    this.toggleState('no-results', settled && list.filter !== '' && options.length > 0 && !shown)
  }

  /**
   * After the list has filtered on what was typed. The event comes before the
   * filter is applied, so the list's update is waited for a turn later.
   */
  private readonly handleFilter = (event: Event): void => {
    const typed = (event as HelixBeforeFilterEvent).detail?.value ?? ''
    /* Read as typing starts, which is when they are first shown, so a palette
       drawn `inline`, which never opens, reads them too. */
    if (this.typed.trim() === '' && typed.trim() !== '') {
      this.readControls()
    }
    const emptied = this.typed !== '' && typed === ''
    const cleared = this.escaping
    this.escaping = false
    this.typed = typed
    this.filterTurn += 1
    const turn = this.filterTurn
    void Promise.resolve()
      .then(() => this.listbox?.updateComplete)
      .then(() => {
        this.markStatus()
        /* Only when Escape emptied it, and only for the latest filter event.
           The palette empties the filter itself as it shuts and as it opens a
           page, and starting over on those, in a browser where the list's
           update lands after the next keystroke, cleared the highlight a
           reader's typing had just put on the first match. */
        if (emptied && cleared && turn === this.filterTurn) {
          this.startOver()
        }
      })
  }

  /** Counts filter events, so a start over waits on the latest one only. */
  private filterTurn = 0

  /** Whether the next emptied filter is an Escape a reader pressed at a query. */
  private escaping = false

  /** Notes an Escape pressed while something is typed, before the list clears it. */
  private readonly noteEscape = (event: KeyboardEvent): void => {
    this.escaping = event.key === 'Escape' && this.typed !== ''
  }

  /**
   * Puts the full list back as an opening shows it: no command highlighted,
   * and the list at its top.
   *
   * **An emptied filter is the list a reader opened**, so it looks the same.
   * After Escape cleared a query, the first command left by the query stayed
   * highlighted and the list stayed scrolled about 22 pixels down, cutting the
   * first group's heading, where the same list on opening had no highlight and
   * its heading in full.
   */
  private startOver(): void {
    const list = this.listbox
    if (!list || this.typed !== '' || list.filter !== '') {
      return
    }
    list.highlight('none')
    const items = list.shadowRoot?.querySelector<HTMLElement>('[part="items"]')
    if (items) {
      items.scrollTop = 0
    }
  }

  /** Whether a child fills the named slot, so it is handed on to the dialog or the list. */
  private fills(name: string): boolean {
    return this.querySelector?.(`:scope > [slot="${name}"]`) != null
  }

  protected override updated(changed: PropertyValues): void {
    super.updated?.(changed)
    void (this.listbox?.updateComplete ?? Promise.resolve()).then(() => this.markStatus())
    /* On the change rather than on every update. Both of these reach into the
       listbox, and asking it to filter on a render it did not cause is how a
       render becomes a loop: the list updates, something it owns comes back
       through this element, and the next update asks again. Only the moment the
       palette opens or shuts is either of them true. */
    if (!changed.has('open')) {
      return
    }
    if (this.open) {
      /* Each opening starts with no command highlighted, as React Aria's
         Autocomplete does, so Enter runs nothing until a reader types or moves.
         The highlight a reader left on closing stayed, and a filter emptied on
         closing put it on the first command, so the second opening began on a
         command where the first began on none. */
      this.listbox?.highlight('none')
      /* The field takes focus as the palette arrives. A reader who pressed a
         key to summon a search expects to be typing in it, and the dialog would
         otherwise put focus on itself. */
      this.searchField?.focus()
    } else {
      this.listbox?.requestFilter('')
    }
  }

  /**
   * The surface the palette opens in, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can render its own,
   * wrap this one, pass it a property the base does not know about, or leave it
   * out, without reimplementing the whole template to do any of them. The tag is
   * interpolated rather than written, so `tier` resolves it: this renders the
   * headless element, and a styled subclass that sets `tier` renders the styled one
   * from the same template.
   */
  protected renderDialog(): TemplateResult {
    return html`<${this.tag('dialog')}
      part="dialog"
      exportparts="body: dialog-body, dismiss: dialog-dismiss, dismiss-mark: dialog-dismiss-mark,
      footer: dialog-footer, header: dialog-header, surface: dialog-surface"
      label=${this.label || this.fallbackLabel}
      ?dismissible=${this.dismissible}
      .open=${this.open}
      @helix-before-close=${() => {
        if (this.open) {
          this.requestOpen(false)
        }
      }}
    >
      ${this.renderListbox()}${drawStatus(this.status)}
      <!-- Handed on only while something fills it, as the list's slots are,
           so an empty header draws nothing in the dialog. -->
      <slot
        name="header"
        slot=${this.fills('header') ? 'header' : nothing}
        @slotchange=${() => this.requestUpdate()}
      ></slot>
      ${this.renderFooter('footer')}
    </${this.tag('dialog')}>`
  }

  /** Reads the controls a reader can reach now, leaving out the palette and anything in it. */
  private readControls(): void {
    this.onScreen = this.controls
      ? listControls().filter(
          (control) => control.element !== this && !this.contains(control.element),
        )
      : []
  }

  /**
   * The controls on screen as a group of options, once the reader types, on
   * the first page and only where the commands are children.
   */
  protected renderControls(): TemplateResult | typeof nothing {
    if (
      !this.controls ||
      this.typed.trim() === '' ||
      this.page !== '' ||
      this.items !== undefined
    ) {
      return nothing
    }
    const apple = onApple()
    const group = this.tag('option-group')
    const option = this.tag('option')
    return html`<${group}
      part="controls"
      exportparts="items: controls-items, label: controls-label"
      label=${this.controlsLabel}
    >${this.onScreen.map((control, index) => {
      const [keys] = control.keys
      const names = keys ? keyNames(chordParts(keys), apple) : undefined
      return html`<${option}
        part="control"
        exportparts="description: control-description, item: control-item, item-active: control-item-active,
          item-selected: control-item-selected, label: control-label, text: control-text"
        value=${`${CONTROL}${index}`}
        text-value=${control.name}
        description=${control.group || nothing}
      >${control.name}${names ? html`<span slot="end" aria-hidden="true">${names.keys.join(names.separator)}</span>` : nothing}</${option}>`
    })}</${group}>`
  }

  /**
   * The filterable list of commands, which the dialog holds, or the page with
   * `inline`, behind a seam the styled tier can move.
   */
  protected renderListbox(): TemplateResult {
    return html`<${this.tag('listbox')}
        part="listbox"
        exportparts="empty: listbox-empty, error: listbox-error, feedback: listbox-feedback,
          filter-icon: listbox-filter-icon, filter-mark: listbox-filter-mark, hint: listbox-hint,
          items: listbox-items, label: listbox-label, live: listbox-live, loading: listbox-loading,
          search: listbox-search, search-field: listbox-search-field,
        voice: listbox-voice, voice-level: listbox-voice-level, voice-level-canvas: listbox-voice-level-canvas, voice-listening: listbox-voice-listening, voice-status: listbox-voice-status, voice-where: listbox-voice-where"
        aria-label=${this.listName}
        empty-text=${this.emptyText}
        filter-delay=${this.filterDelay}
        .filterMatch=${this.filterMatch}
        filter-label=${this.placeholder}
        error-text=${this.loadError || this.errorText}
        loading-text=${this.loadingText}
        no-results-text=${this.noResultsText ?? this.emptyText}
        result-label=${this.resultLabel ?? ''}
        results-label=${this.resultsLabel}
        ?loading=${this.loading}
        .items=${this.items}
        .fieldHomeEnd=${this.homeEnd === 'list'}
        layout=${this.layout ?? nothing}
        ?voice=${this.voice}
        filterable
        @helix-before-change=${this.handleChange}
        @helix-before-filter=${this.handleFilter}
        @change=${this.stopInner}
        @input=${this.stopInner}
      >
        ${this.page === '' ? html`<slot></slot>` : html`<slot name=${`page:${this.page}`}></slot>`}
        ${this.renderControls()}
        <!-- Handed on with the text as the fallback, for the reason Combobox
             gives: the list's own fallback never shows behind a passed slot.
             The palette's empty line is what typing that matches nothing
             shows, so it goes to the list's no-results line unless the
             no-results slot is filled. With no commands at all, the list's
             own empty line says empty-text. -->
        <slot name="empty" slot=${this.fills('no-results') ? 'empty' : 'no-results'}>${this.emptyText}</slot>
        <slot name="loading" slot="loading">${this.loadingText}</slot>
        <!-- No fallback: the list shows the error words itself and this slot
             after them, so words here would say them twice. -->
        <slot name="error" slot="error"></slot>
        <!-- Handed on only while something fills it: an assigned slot hides the
             list's own fallback, which is no-results-text or empty-text. -->
        <slot
          name="no-results"
          slot=${this.fills('no-results') ? 'no-results' : nothing}
          @slotchange=${() => this.requestUpdate()}
        ></slot>
        <slot
          name="filter-icon"
          slot=${this.fills('filter-icon') ? 'filter-icon' : nothing}
          @slotchange=${() => this.requestUpdate()}
        ></slot>
      </${this.tag('listbox')}>`
  }

  /** The row under the list, in the dialog's footer or, `inline`, under the list itself. */
  private renderFooter(slot: string | typeof nothing): TemplateResult {
    return html`<div ?hidden=${!this.footed} part="footer" slot=${slot}>
      <slot
        name="footer"
        @slotchange=${(event: Event) => {
          this.footed = (event.target as HTMLSlotElement).assignedNodes().length > 0
        }}
      ></slot>
    </div>`
  }

  protected override render(): TemplateResult {
    /* The dialog's own box forwarded as `dialog-surface`, so `::part(dialog-surface)`
       reaches the thing with the shadow and the padding, rather than the `dialog`
       part, a host that is only a wrapper. The styled sheet reaches the box through
       that part, as `[part="dialog"]::part(surface)`. `align`
       is not set here either, being a styled-tier property: where the panel sits
       is presentation, and this tier renders no CSS. */
    if (this.inline) {
      return html`<slot name="header"></slot>${this.renderListbox()}${drawStatus(this.status)}${this.renderFooter(nothing)}`
    }
    return html`${this.renderDialog()}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-command': HelixHeadlessCommand
  }
}
