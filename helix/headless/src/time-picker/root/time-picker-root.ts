import {
  auditName,
  clockLocale,
  commaList,
  customElement,
  dayPeriod,
  formatWords,
  type HelixBeforeChangeEvent,
  HelixFormElement,
  type HourCycle,
  hostWords,
  inlineStep,
  internalsOf,
  isTwelveHour,
  MixinControllerValue,
  MixinPickerFeedback,
  nearestTime,
  numberConverter,
  offeredTimes,
  type PickerFailure,
  reportValues,
  secondsAsValue,
  slotFilled,
  slottedWords,
  timeBarred,
  timeFault,
  valueAsSeconds,
  wheelParts,
  wholeHour,
  words,
  wordsLocale,
  writeClock,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
import { wheelName } from '../wheel-name.js'
/* Relative, so this registers the headless elements and the styled file's
   identical imports register the styled ones. `tier` picks which the template
   asks for. */
import '../../listbox/index.js'
import '../../option/root/index.js'

/**
 * @summary A control for choosing a time from a list or from wheels.
 *
 * @description
 * Shows the times at each `step` as a `Listbox`, which provides the keyboard
 * behavior, typeahead, scrolling into view, and announcements for a set of
 * options. `picker="wheels"` shows a column each for the hour, the minute, and
 * the meridiem, and one for the second with `seconds`. Left and Right move
 * between the wheels, and Tab does too.
 *
 * `hour-cycle` writes every time on a twelve or a twenty-four hour clock
 * whatever the locale, and `seconds` holds times to the second. `show-now`
 * draws a button that chooses the current time, on the step and inside the
 * bounds.
 *
 * Use the list for the times your product offers, and Time Input for any
 * time, the same way Date Input separates typing a date from picking one on
 * the calendar.
 *
 * Each row's text follows the person's own conventions, from `Intl`.
 *
 * The chosen row is marked in the served markup. The listbox gets the answer as
 * `.value`, and Lit SSR serializes no property binding, so without more the
 * served rows would carry no mark until the listbox upgrades and runs `place`.
 * Each option also gets `selected`, an attribute binding that does serialize,
 * and `place` then writes the same answer from the same value. This is the same
 * `selected` you write on `Option` elsewhere in Helix, and Date Picker marks
 * its choice in markup for the same reason. The list and the wheels both do
 * this, because each wheel is also a listbox.
 *
 * **Keyboard.** The list is one tab stop, and each wheel is one.
 *
 * | Key | What it does |
 * |---|---|
 * | Down, Up | Moves to the next or the previous time, or in a wheel to the next or the previous hour, minute, second, or half of the day. |
 * | Home, End | Moves to the first or the last time, or the first or the last in a wheel. |
 * | Page Down, Page Up | Moves by as many times as the list shows at once. |
 * | Digits | Moves to the next time that starts with what you typed, such as `9` for 9:00. |
 * | Enter, Space | Chooses the highlighted time. Moving chooses too, except under `manual` or with a `mode`. With a `mode`, Space adds or removes the time. |
 * | Right, Left | In the wheels, moves to the next or the previous wheel, mirrored right to left. |
 * | Tab | Moves to the next wheel, then out of the picker. |
 *
 * **ARIA.** The list is a `listbox` named by `label`, a slotted label, the
 * host's `aria-label` or its `aria-labelledby`. A development build warns
 * where all four are empty. The list is described by the hint, or by the
 * message in `feedback` in its place, and carries `aria-multiselectable` with
 * a `mode`. It carries `aria-invalid` while `feedback` says what is wrong,
 * while it holds a time outside `min` and `max` or one the picker does not
 * offer, and, for a `required` picker with no time, once the reader has
 * chosen one or a form has refused the picker. The wheels
 * are a `group` with that name, holding one `listbox` per wheel, named "Hour",
 * "Minute", "Second" and "AM/PM" in the page's language, and each described
 * the same way.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Time, TimeList
 * @use A time chosen on the page from a list of times, such as a booking slot.
 * @instead time-input - A time in a form field, typed or picked from a panel that opens.
 * @instead date-picker - A date on a month calendar.
 * @anatomy list
 * @anatomy option
 * @practice {limits} Write `value`, `min`, and `max` as 24-hour `HH:mm`, or `HH:mm:ss` with `seconds`. - The form submits that shape, and it sorts correctly as a string.
 * @practice Keep `step` at 15 minutes or more where the list spans a day. - At 15 minutes a day is 96 rows, which people can scroll or type into, and at 1 minute it is 1,440.
 * @documentation https://fusion.dev/design/components/time-picker
 *
 * @slot empty - What the list shows when no time falls between `min` and `max`, for content richer than `empty-text`.
 * @slot hint - Help under the times, for content richer than the `hint` text.
 * @slot label - A visible label above the times, which names the list, for content richer than the `label` text.
 *
 * @event {Event} change - Fired after the value changes.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before the time changes, and cancelable. Canceling it keeps the current time.
 * @event {Event} input - Fired after the value changes.
 *
 * @csspart column - One column of the wheels.
 * @csspart column-empty - The text shown when the filter hides every option.
 * @csspart column-error - A wheel's `error` part, which Time Picker never sets: its times do not load.
 * @csspart column-feedback - The message that says what is wrong with the value.
 * @csspart column-filter-icon - The icon beside the filter field.
 * @csspart column-filter-mark - The default icon beside the filter field, shown when none is slotted.
 * @csspart column-hint - Help under the list.
 * @csspart column-items - The list of options.
 * @csspart column-label - The label above the list.
 * @csspart column-live - A copy of the empty and loading text, in a region that screen readers announce when it changes. Visually hidden in the styled tier.
 * @csspart column-loading - The text shown while the options load.
 * @csspart column-search - The region that holds the filter field.
 * @csspart column-search-field - The filter field.
 * @csspart column-voice - The dictation button in the filter field.
 * @csspart column-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart column-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart column-voice-listening - The dictation button while it listens.
 * @csspart column-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart column-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart columns - The row of columns, in `wheels`.
 * @csspart feedback - The message under the times, while `feedback` is set.
 * @csspart hint - Help under the times, shown while there is no message in `feedback`.
 * @csspart label - The visible label above the times, drawn while a label is slotted.
 * @csspart list - The listbox holding the times, in `list`.
 * @csspart list-empty - The text shown when the filter hides every option.
 * @csspart list-error - The list's `error` part, which Time Picker never sets: its times do not load.
 * @csspart list-feedback - The message that says what is wrong with the value.
 * @csspart list-filter-icon - The icon beside the filter field.
 * @csspart list-filter-mark - The default icon beside the filter field, shown when none is slotted.
 * @csspart list-hint - Help under the list.
 * @csspart list-items - The list of options.
 * @csspart list-label - The label above the list.
 * @csspart list-live - A copy of the empty and loading text, in a region that screen readers announce when it changes. Visually hidden in the styled tier.
 * @csspart list-loading - The text shown while the options load.
 * @csspart list-search - The region that holds the filter field.
 * @csspart list-search-field - The filter field.
 * @csspart list-voice - The dictation button in the filter field.
 * @csspart list-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart list-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart list-voice-listening - The dictation button while it listens.
 * @csspart list-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart list-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart now - The button that chooses the current time, drawn with `show-now`.
 * @csspart option - One time in the list. It carries `data-between` inside a range, and inside the run to the time under the pointer while a range waits for its second end.
 * @csspart option-between - A time inside a chosen range, excluding its ends, beside `option`.
 * @csspart option-description - The caption under the time's label, when there is one.
 * @csspart option-item - The row.
 * @csspart option-item-active - The row the keyboard is on.
 * @csspart option-item-selected - The row of a chosen time: the one time, or either end of a range.
 * @csspart option-label - The time's label.
 * @csspart option-text - The label and the caption, as one column.
 *
 * @cssstate blank - While no time is chosen.
 * @cssstate invalid - While `invalid` is set, `feedback` says what is wrong, or the list carries `aria-invalid`.
 * @cssstate range-pending - While a `range` holds its first time and waits for the second.
 */
@customElement('helix-headless-time-picker')
export class HelixHeadlessTimePicker extends MixinPickerFeedback(
  MixinControllerValue(HelixFormElement),
) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-time-picker': { fallbackLabel: 'Uhrzeit' } })`.
   */
  static words = 'helix-time-picker'

  /**
   * The validation message for a value that is not a time.
   *
   * **Every sentence a control raises in the browser's bubble is a property**,
   * named for the validity flag it reports, so a form in another language
   * speaks it. Unset is the sentence registered for the page's language, then
   * the English. `{example}` is a time written as the picker writes one,
   * `2:30 PM` in `en-US` and `14:30` in `de-DE`, `{shape}` is `HH:mm` or
   * `HH:mm:ss`, and `{mode}` is `single`, `range` or `multiple`, so each can
   * have its own sentence.
   *
   * **The default names a time as the picker shows one.** It said "Enter a
   * time as HH:mm." to a reader whose list showed `2:30 PM`, and a pattern
   * token is words for a developer. Time Input says the same.
   */
  @words
  @property({ attribute: 'bad-input-message' })
  badInputMessage =
    '{mode, select, single {Enter a time such as {example}.} other {Enter times such as {example}, separated by commas.}}'

  /**
   * Times that cannot be chosen, as `HH:mm`, separated by commas or spaces.
   *
   * The counterpart to Date Picker's `disable-dates`, and it exists for the same
   * shape of problem: `min` and `max` take away a span, and what a booking
   * usually has to take away is a scatter. A morning with 09:30 and 11:00
   * already gone is not two bounds.
   *
   * A time not on the step is simply never offered, so it is not an error to
   * name one, and naming every time in the list is how the empty state is
   * reached honestly rather than by handing over an empty range.
   */
  @property({ attribute: 'disable-times' })
  disableTimes = ''

  /**
   * What the list says when no time falls between `min` and `max`.
   *
   * The fallback of the `empty` slot.
   */
  @words
  @property({ attribute: 'empty-text' })
  emptyText = 'No times to choose from'

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Time'

  /**
   * Help under the times, such as the hours a shop is open, read by screen
   * readers as the list's description. A message in `feedback` replaces it.
   *
   * The fallback of the `hint` slot.
   */
  @property()
  hint = ''

  /**
   * The clock the times are written on: `h12` for twelve hours with a
   * meridiem, `h23` for twenty-four.
   *
   * Absent is the locale's own, which is right for a reader's own form. Set it
   * where every reader must see the same clock whatever their language, as a
   * timetable does. The value is `HH:mm` on twenty-four hours either way.
   */
  @property({ attribute: 'hour-cycle' })
  hourCycle?: HourCycle

  /**
   * What the wheel of hours is called, read by screen readers.
   *
   * Absent is the locale's own word, from `Intl.DisplayNames`: "Hour" in
   * English, "Stunde" in German.
   */
  @property({ attribute: 'hour-label' })
  hourLabel?: string

  /**
   * Accessible name for the list, which has no visible one of its own.
   *
   * An `aria-label` or `aria-labelledby` on the host names the list instead,
   * and so does a label slotted into `label`, which is also drawn above it.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * Language tag the times and the wheels' names are written in.
   *
   * Absent is the page's: the `lang` of the nearest element with one, as
   * Shoelace and Web Awesome read it, then the runtime's own.
   */
  @property()
  locale = ''

  /** The locale the words are written in: `locale`, or the page's `lang`. */
  private get language(): string {
    return wordsLocale(this)
  }

  /**
   * Stops the arrow keys in the list from choosing each time they move to.
   * Enter, Space or a click chooses.
   *
   * Time Input sets it, so a reader moves through the list before the panel
   * closes on a time.
   */
  @property({ type: Boolean })
  manual = false

  /**
   * Latest time offered, as `HH:mm`.
   */
  @property()
  max = '23:59'

  /**
   * What the wheel of the half of the day is called, read by screen readers.
   * Its two options are written as the locale writes them, such as AM and PM.
   *
   * Absent is the locale's own word, from `Intl.DisplayNames`: "AM/PM" in
   * English, "Tageshälfte" in German.
   */
  @property({ attribute: 'meridiem-label' })
  meridiemLabel?: string

  /**
   * Earliest time offered, as `HH:mm`.
   */
  @property()
  min = '00:00'

  /**
   * What the wheel of minutes is called, read by screen readers.
   *
   * Absent is the locale's own word, from `Intl.DisplayNames`: "Minute" in
   * English and German, "分" in Japanese.
   */
  @property({ attribute: 'minute-label' })
  minuteLabel?: string

  /**
   * How many times can be held at once.
   *
   * Absent is one. `range` holds a start and an end with everything between
   * them shown as part of the answer, `multiple` holds any number, and both are
   * carried as one comma-separated value: the same shape `DatePicker` uses,
   * because it is the same question asked of a different unit.
   *
   * **A range is two picks, and a third starts over.** That is the calendar's
   * behavior and a reader who has met one has met both. The alternative, a
   * separate "from" and "to" control, is two answers to what a product asks as
   * one, and it makes the between part impossible to show.
   *
   * **Neither works on wheels and the picker falls back.** A range on
   * wheels is two sets of wheels, which is two controls; a multiple is a set,
   * and a wheel has exactly one value by construction. Rather than draw
   * something that cannot say what it holds, `wheels` renders as a list
   * whenever a mode is set.
   */
  @property({ reflect: true })
  mode?: 'multiple' | 'range'

  /**
   * The words on the button that chooses the current time, drawn with
   * `show-now`.
   */
  @words
  @property({ attribute: 'now-label' })
  nowLabel = 'Now'

  /**
   * @internal The step `selectNow` falls on, where a Time Input lists its times
   * farther apart than its value may stand. The list's own `step`, where unset.
   */
  @property({ attribute: false })
  nowStep?: number | undefined

  /**
   * Shows the times as one `list`, or as `wheels` with a column for each part
   * of the time.
   *
   * `list` is the default and offers whole times, which is what a product with
   * opening hours or slots actually has. `wheels` splits them into an hour, a
   * minute and, where the locale uses one, a meridiem: three short columns
   * instead of ninety-six rows, and the only way to reach `23:45` without
   * scrolling most of a day.
   *
   * The trade is that a wheel cannot say which *combinations* are on offer. A
   * list of half hours from nine to five is seventeen rows and every one of them
   * is a time the product has; the same thing as columns is an hour column and a
   * minute column, and nothing in either says the two are only valid together.
   * The bounds are still enforced, so a reader can be refused after the fact,
   * which is worse than not being offered it.
   *
   * So: `list` where the set is the point, `wheels` where any time is allowed
   * and the range is a whole day.
   *
   * **Optional rather than defaulted, which is not a style preference.** A
   * reflecting property with a default writes its attribute onto every host the
   * moment the element upgrades, including the ones a consumer rendered and did
   * not touch, and React reads that as a hydration mismatch. The absent
   * attribute *is* the list, which the stylesheet reads as the base rule, so
   * only the departure has to be named.
   */
  @property({ reflect: true })
  picker?: 'list' | 'wheels'

  /**
   * The validation message for a time after `max`. `{max}` is replaced with
   * `max`, written in `locale`.
   */
  @words
  @property({ attribute: 'range-overflow-message' })
  rangeOverflowMessage = 'Choose a time at or before {max}.'

  /**
   * Every time on offer, as seconds since midnight.
   *
   * Built from `min` upward rather than from midnight, so a list that starts at
   * `09:00` steps from nine rather than offering `09:15` because that is where
   * the quarter hours from midnight happen to land. A step that does not divide
   * the hour is a real thing to want, twenty minutes being the obvious one, and
   * this is the reading that makes it behave. See `offeredTimes`.
   */
  private get times(): number[] {
    return offeredTimes(this.min, this.max, this.step, this.seconds)
  }

  /** The locale with the clock `hour-cycle` asks for. */
  private get clock(): string {
    return clockLocale(this.language, this.hourCycle)
  }

  /** A time as the value writes it, to the second where `seconds` asks. */
  private valueFor(at: number): string {
    return secondsAsValue(at, this.seconds)
  }

  /**
   * Whether a time is barred by name.
   *
   * `barred`, not `disabled`, for the reason Date Picker records: this is a form
   * control and `HelixFormElement.disabled` is a boolean about the whole of it,
   * so a method and a flag cannot share the name.
   *
   * Only the named list. `min` and `max` are not consulted here because they
   * never produce a row to bar: `times` builds the list between them, so a time
   * outside the bounds is absent rather than present and refused.
   */
  private barred(at: string): boolean {
    const seconds = valueAsSeconds(at)
    return seconds !== null && this.barredAt(seconds)
  }

  /** The same question of seconds since midnight, matching `09:30` and `09:30:00` alike. */
  private barredAt(at: number): boolean {
    return timeBarred(at, this.disableTimes)
  }

  /**
   * The offered time nearest to one the wheels built, which keeps them inside
   * `min`, `max` and `step`.
   *
   * A wheel sets one part of a time and keeps the others, so moving the hour
   * from 16:45 to 17 built 17:45 against a `max` of 17:00, and moving the half
   * of the day built 05:45 against a `min` of 09:00. Measured before this,
   * both reported valid and were submitted. The nearest earlier time wins a
   * tie, so a step past `max` lands on `max`'s own row.
   */
  private nearest(at: number): number {
    return nearestTime(this.times, at)
  }

  /**
   * Whether every offered time in an hour is barred.
   *
   * `shown` is the meridiem the wheel is on, so `1` means 01:00 under AM and
   * 13:00 under PM. Absent is a 24 hour clock, where the number is the hour.
   */
  private wholeHourBarred(shown: number, half?: 'AM' | 'PM'): boolean {
    const whole = wholeHour(shown, half)
    const within = this.times.filter((at) => Math.floor(at / 3600) === whole)
    return within.length > 0 && within.every((at) => this.barredAt(at))
  }

  /** Whether every offered time in a half of the clock is barred. */
  private halfBarred(half: 'AM' | 'PM'): boolean {
    const within = this.times.filter((at) => (half === 'PM') === at >= 43_200)
    return within.length > 0 && within.every((at) => this.barredAt(at))
  }

  /** The times held, which is a list whether or not a mode is set. */
  private get held(): string[] {
    return commaList(this.value)
  }

  /**
   * The list's own `input`, stopped at the boundary.
   *
   * It is composed, so it crosses out of this shadow root on its own, and this
   * element announces the time itself: a page listening here heard two `input`s
   * for one choice, the second from the list inside, after the `change` that
   * should have been the last word. Found running the events example.
   */
  private readonly handleListInput = (event: Event): void => {
    event.stopPropagation()
  }

  /**
   * Takes what the list announced and constrains it to what the mode allows.
   *
   * The listbox is put in `multiple` for both modes, because that is what marks
   * more than one row and toggles on press. A range then differs only in what is
   * kept: two, and a third pick starts again from that third one. Working out
   * which is newest by difference rather than by position, since a toggle can
   * remove as easily as add and the announced list is a set rather than a
   * sequence.
   */
  private readonly handleChange = (event: Event): void => {
    event.stopPropagation()
    /* The listbox is told as well, which is what grays it and takes it out of
       the tab order, and this refuses at the source so every path in is covered
       by one check.
       `isDisabled` rather than `disabled`, which is only the half a consumer
       wrote: an ancestor `<fieldset disabled>` is the other half. */
    const { value } = (event as HelixBeforeChangeEvent).detail
    if (!this.isDisabled) {
      this.choose(value)
    }
    /* The list takes the change only where this holds the same times. Where it
       was refused, or a third pick started a range over, the list would draw
       and announce a time that is not the value. */
    if (this.value !== value) {
      event.preventDefault()
    }
  }

  /**
   * Requests the times a pick announced, kept to what the mode allows, and
   * returns whether the value changed.
   */
  private choose(announced: string): boolean {
    /* The listbox already skips a disabled option, so this is the second lock
       rather than the first: it covers a value arriving from a consumer's own
       dispatch, and it is what makes the refusal a fact about the component
       rather than about the listbox it happens to render. */
    if (announced.split(',').some((one) => this.barred(one.trim()))) {
      return false
    }
    if (this.mode !== 'range') {
      return this.requestValue(announced)
    }
    const next = announced
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean)
    if (next.length <= 2) {
      return this.requestValue(next.sort().join(','))
    }
    const before = new Set(this.held)
    const added = next.find((one) => !before.has(one))
    return this.requestValue(added ?? '')
  }

  /**
   * Chooses the current time, as a press on the `show-now` button does, and
   * returns whether the value changed.
   *
   * The time is read off the reader's clock and moved to the nearest time on
   * offer that is not barred, so it falls on the `step` and inside `min` and
   * `max`. It is requested as a pick is, so `helix-before-change` can cancel
   * it. With a `mode` the time joins the times held, and a range that holds
   * two starts over from it, as a third pick does.
   */
  selectNow(): boolean {
    if (this.isDisabled) {
      return false
    }
    const clock = new Date()
    const at = clock.getHours() * 3600 + clock.getMinutes() * 60 + clock.getSeconds()
    const open = offeredTimes(this.min, this.max, this.nowStep ?? this.step, this.seconds).filter(
      (time) => !this.barredAt(time),
    )
    if (open.length === 0) {
      return false
    }
    const now = this.valueFor(nearestTime(open, at))
    if (this.mode === undefined) {
      return this.requestValue(now)
    }
    if (this.held.includes(now)) {
      return false
    }
    return this.choose([...this.held, now].join(','))
  }

  /**
   * Puts the list's highlight on the offered time nearest one held between two
   * steps, so the arrows move from there.
   *
   * No row holds `14:07` at a step of 15, so the list had nothing to move
   * from: Down went to the top of the list, and in a list that chooses as it
   * moves, the value became 00:00. Down now goes to 14:15.
   */
  private highlightNearest(): void {
    const at = this.mode === undefined ? valueAsSeconds(this.value) : null
    if (at === null || this.times.includes(at)) {
      return
    }
    const open = this.times.filter((time) => !this.barredAt(time))
    if (open.length === 0) {
      return
    }
    this.partNamed<HTMLElement & { highlightValue?: (value: string) => void }>(
      'list',
    )?.highlightValue?.(this.valueFor(nearestTime(open, at)))
  }

  private readonly handleListFocus = (): void => {
    this.highlightNearest()
  }

  private readonly handleNow = (): void => {
    this.selectNow()
  }

  /** The button that chooses the current time, drawn with `show-now`. */
  private renderNow(): TemplateResult | typeof nothing {
    if (!this.showNow) {
      return nothing
    }
    return html`<button
      part="now"
      type="button"
      ?disabled=${this.isDisabled || this.readOnly}
      @click=${this.handleNow}
    >${this.nowLabel}</button>`
  }

  /**
   * The time under the pointer while a range holds one end, which the list
   * bands the range to before it is chosen, as Date Picker does.
   */
  @state()
  private previewed = ''

  private readonly handleListHover = (event: PointerEvent): void => {
    const option = event
      .composedPath()
      .find((one): one is HTMLElement => one instanceof HTMLElement && one.hasAttribute('value'))
    const at = option?.getAttribute('value') ?? ''
    if (this.mode === 'range' && this.held.length === 1 && at !== this.previewed) {
      this.previewed = at
    }
  }

  private readonly handleListLeave = (): void => {
    this.previewed = ''
  }

  /**
   * Whether a time falls inside a range, which is what gets banded: the
   * chosen range, or while one end waits, the run to the time under the
   * pointer.
   */
  private between(at: string): boolean {
    if (this.mode !== 'range') {
      return false
    }
    const [from, to = this.previewed] = this.held
    if (from === undefined || to === '' || this.held.length > 2) {
      return false
    }
    /* Times are text, such as `09:30`, so they sort as text. */
    const [first = '', last = ''] = [from, to].sort()
    return at > first && at < last
  }

  /** The readings the wheels show, from the value or from `min`. */
  private get parts(): ReturnType<typeof wheelParts> {
    const at = valueAsSeconds(this.value) ?? valueAsSeconds(this.min) ?? 0
    return wheelParts(at, isTwelveHour(this.clock))
  }

  /** Puts a changed column back together into a whole time. */
  private readonly moveColumn = (
    part: 'hour' | 'meridiem' | 'minute' | 'second',
    to: string,
  ): void => {
    if (this.isDisabled) {
      return
    }
    const { hour, meridiem, minute, second } = this.parts
    let [h, m, sec] = [hour, minute, second]
    if (part === 'minute') {
      m = Number(to)
    } else if (part === 'second') {
      sec = Number(to)
    } else if (part === 'hour') {
      /* On a twelve hour clock the column says 1 to 12 and the meridiem says
         which half, so the two have to be recombined rather than read straight:
         12 AM is midnight and 12 PM is noon, which is the one pair that does not
         follow the pattern. */
      h = wholeHour(Number(to), isTwelveHour(this.clock) ? meridiem : undefined)
    } else {
      h = (hour % 12) + (to === 'PM' ? 12 : 0)
    }
    /* The wheels build a value from their columns and never reach
       `handleChange`, so the refusal has to be repeated here. Disabling the
       options is not enough on its own: a reader on 09:00 who moves the hour to
       10 lands on 10:00, and 10:00 can be barred while nothing in the hour
       column was. */
    const nearest = this.nearest(h * 3600 + m * 60 + sec)
    if (this.barredAt(nearest)) {
      return
    }
    this.requestValue(this.valueFor(nearest))
  }

  /** Every whole hour that has at least one offered time in it. */
  private get hours(): number[] {
    const found = new Set(this.times.map((at) => Math.floor(at / 3600)))
    return [...found]
  }

  /** Every minute offered within the hour currently shown. */
  private get minutes(): number[] {
    const hour = this.parts.hour
    const found = new Set(
      this.times
        .filter((at) => Math.floor(at / 3600) === hour)
        .map((at) => Math.floor(at / 60) % 60),
    )
    return [...found]
  }

  /** Every second offered within the minute currently shown. */
  private get secondsShown(): number[] {
    const { hour, minute } = this.parts
    return this.times
      .filter((at) => Math.floor(at / 60) === hour * 60 + minute)
      .map((at) => at % 60)
  }

  /**
   * Scrolls each wheel to its selected value, and the list to its selected
   * time.
   *
   * A dial that opens at midnight when it holds ten in the evening is a dial
   * showing the wrong thing, and CSS cannot fix it: `scroll-snap-type` chooses a
   * snap point when something scrolls, and nothing has. Measured before this,
   * with the value at 22:00, the hour wheel sat 288 pixels above its answer. The
   * list had the same fault: holding 09:30 it opened on 12:00 AM with the answer
   * 38 rows down and out of sight, flat on a page and in every Time Input panel.
   * A list holding several, a range or a set, is left where it is, having no
   * one row to come to rest on.
   *
   * The wheels on every update, because the columns re-render as the value
   * moves and the minute column's contents change with the hour. The list on
   * the first only, where it is flat on a page: centering it on every choice
   * would move the row out from under the pointer that chose it.
   *
   * **And it is public, because an update is not the only moment that matters.**
   * Inside a panel this element renders while the panel is still
   * `display: none`, so every box measures zero and there is nothing to center
   * against: measured, the hour wheel stayed 288 pixels off its answer because
   * the only call happened before anything had a size. Whatever shows the panel
   * calls this again afterwards. The guard below makes the early call harmless
   * rather than wrong, which is why it can be left in.
   */
  reveal(): void {
    if (this.mode !== undefined) {
      return
    }
    if (this.picker !== 'wheels') {
      this.highlightNearest()
      this.partNamed<HTMLElement & { reveal?: () => void }>('list')?.reveal?.()
      return
    }
    for (const column of this.renderRoot?.querySelectorAll<HTMLElement & { reveal?: () => void }>(
      '[part="column"]',
    ) ?? []) {
      column.reveal?.()
    }
  }

  /**
   * The validation message for a time before `min`. `{min}` is replaced with
   * `min`, written in `locale`.
   */
  @words
  @property({ attribute: 'range-underflow-message' })
  rangeUnderflowMessage = 'Choose a time at or after {min}.'

  /** Refuses every change while read-only. See `readOnly`. */
  override requestValue(next: string): boolean {
    if (this.readOnly) {
      return false
    }
    return super.requestValue(next)
  }

  /**
   * Blocks changes to the time. The value is still submitted with the form.
   *
   * **Enforced by refusing every request in one place**, which is the seam this
   * component already has: `requestValue` is what every path here comes through,
   * and gating it once is what stops the next call site from being written
   * without the check.
   *
   * Not `disabled`, which is the confusion worth naming: a disabled control
   * submits nothing and leaves the tab order, and a read-only one submits its
   * value and stays reachable, which is what a form showing a value somebody
   * else set needs.
   */
  @property({ attribute: 'readonly', reflect: true, type: Boolean })
  readOnly = false

  /**
   * Stops the form from submitting while no time is chosen.
   */
  @property({ reflect: true, type: Boolean })
  required = false

  /**
   * What the wheel of seconds is called, read by screen readers.
   *
   * Absent is the locale's own word, from `Intl.DisplayNames`: "Second" in
   * English, "Sekunde" in German.
   */
  @property({ attribute: 'second-label' })
  secondLabel?: string

  /**
   * Whether times carry their seconds.
   *
   * The value becomes `HH:mm:ss`, each time is written with its seconds, the
   * wheels take a column of seconds, and `step` counts seconds, the unit
   * `<input type="time">` counts in. A list at a step of one second is 86,400
   * rows, so give `seconds` a `step` and bounds that keep it a list, or use
   * the wheels.
   */
  @property({ type: Boolean })
  seconds = false

  /**
   * Draws a button under the times that chooses the current time, as
   * `selectNow()` does.
   *
   * For a form about something happening now, such as a shift starting or a
   * dose taken, where the reader would otherwise scroll to the time on the
   * clock. The button is a tab stop after the times, and its words are
   * `now-label`.
   */
  @property({ attribute: 'show-now', type: Boolean })
  showNow = false

  /**
   * How far apart the offered times are, in minutes, or in seconds with
   * `seconds`.
   *
   * Fifteen, which is four rows an hour and ninety-six in a day: enough that a
   * reader scrolls rather than hunts, and few enough that the list is a list.
   * Anything under five is a thousand rows and wants a field instead.
   */
  @property({ converter: numberConverter('step', 15) })
  step = 15

  /**
   * The validation message for a time that `step` skips.
   */
  @words
  @property({ attribute: 'step-mismatch-message' })
  stepMismatchMessage = 'Choose one of the times on offer.'

  /**
   * What each time in the list shows: a function given the time as `HH:mm`,
   * or `HH:mm:ss` with `seconds`, and the time as the row writes it, that
   * returns text, an element or a Lit template.
   *
   * For the seats left at a time, or a caption under it, as React Aria's
   * `ListBoxItem` takes children. Content with `slot="start"`, `slot="end"`
   * or `slot="description"` goes to that slot of the row, and a description
   * is read after the time. The row is still named by the written time, and
   * typeahead still finds it by that. Return the written time with your
   * content where it should still show. A property only, there being no way
   * to write a function in markup. The wheels draw their own figures.
   */
  @property({ attribute: false })
  timeContent?: ((time: string, written: string) => unknown) | undefined

  /**
   * The validation message for a time that `disable-times` bars.
   */
  @words
  @property({ attribute: 'unavailable-message' })
  unavailableMessage = 'Choose a time that is available.'

  /**
   * What is wrong with a time the picker can read, as a validity flag and a
   * message, or nothing.
   *
   * Measured before this: a time past `max` or one `disable-times` bars,
   * whether set by a script or built on the wheels, reported valid and was
   * submitted, where a native time input reports the bound it is past.
   */
  private fault(at: string): [keyof ValidityStateFlags, string] | undefined {
    switch (
      timeFault(at, {
        disableTimes: this.disableTimes,
        max: this.max,
        min: this.min,
        offered: this.times,
      })
    ) {
      case 'rangeUnderflow':
        return [
          'rangeUnderflow',
          formatWords(this, 'rangeUnderflowMessage', {
            min: writeClock(this.min, this.clock, this.seconds),
          }),
        ]
      case 'rangeOverflow':
        return [
          'rangeOverflow',
          formatWords(this, 'rangeOverflowMessage', {
            max: writeClock(this.max, this.clock, this.seconds),
          }),
        ]
      case 'unavailable':
        return ['badInput', this.unavailableMessage]
      case 'stepMismatch':
        return ['stepMismatch', this.stepMismatchMessage]
      default:
        return undefined
    }
  }

  /**
   * The validation message for a required time picker with no time chosen.
   */
  @words
  @property({ attribute: 'value-missing-message' })
  valueMissingMessage = 'Choose a time.'

  /**
   * Reports "required and empty", or clears it.
   *
   * Written out rather than taken from `MixinField`, which is where the seven
   * form controls get this. That mixin brings a label, a hint and a feedback
   * region with it, and this is a grid rather than a field: it is composed
   * *into* the field that has those, so taking the mixin would give one control
   * two of each. What is shared is five lines, and the anchor is what the
   * browser points its bubble at.
   */
  private reportRequired(): void {
    const problem = this.problem
    if (problem) {
      internalsOf(this).setValidity(problem[0], problem[1], this.partNamed('list') ?? undefined)
      return
    }
    internalsOf(this).setValidity({})
  }

  /**
   * What is wrong with the answer, as validity flags and a message, or nothing.
   * `reportRequired` hands it to the form, and `failure` to the mark.
   */
  private get problem(): [ValidityStateFlags, string] | undefined {
    if (this.required && this.value === '') {
      return [{ valueMissing: true }, this.valueMissingMessage]
    }
    /* A value the wheels cannot read is bad input, the same as on the calendar:
       `value="not-a-time"` marks no row, and would otherwise report `:valid` and
       be handed to the form. `valueAsSeconds` rejects the hours and minutes
       that are shaped right and out of range as well as the ones that are not
       shaped right at all. */
    const held = this.held
    if (held.length > 0 && held.some((one) => valueAsSeconds(one) === null)) {
      return [
        { badInput: true },
        formatWords(this, 'badInputMessage', {
          example: writeClock(this.seconds ? '14:30:15' : '14:30', this.clock, this.seconds),
          mode: this.mode ?? 'single',
          shape: this.seconds ? 'HH:mm:ss' : 'HH:mm',
        }),
      ]
    }
    for (const one of held) {
      const fault = this.fault(one)
      if (fault) {
        return [{ [fault[0]]: true }, fault[1]]
      }
    }
    return undefined
  }

  /** A missing time waits for the reader; a refused one is marked at once. */
  protected override get failure(): PickerFailure | undefined {
    const problem = this.problem
    if (!problem) {
      return undefined
    }
    return problem[0].valueMissing ? 'missing' : 'refused'
  }

  /**
   * Reports the times to the form, one entry each.
   *
   * `FormData` and one entry per time, which is `DatePicker.report` exactly.
   * `mode="multiple"` is genuinely several answers, and a server reading
   * `times=09:00,17:00` would have to split it on a convention this library
   * invented; `range` sends its two in order, so start and end arrive as the
   * pair they already are.
   *
   * **Nothing at all without a `name`.** A `FormData` carries its own names and
   * its entries are appended whatever the element is called, so an unnamed
   * picker would submit empty-named times rather than being skipped the way a
   * control reporting a plain string is. That is the same guard, for the same
   * reason, that the calendar's own note spells out.
   */
  private report(): void {
    if (this.isDisabled) {
      internalsOf(this).setFormValue(null)
      return
    }
    /* A time the picker cannot read is sent as one empty entry, as a native
       time field sends a time it cannot read. Measured before this:
       `mode="multiple" value="09:00 10:30"` was invalid and submitted the
       text. */
    const held = this.held
    reportValues(
      internalsOf(this),
      this.name,
      held.every((one) => valueAsSeconds(one) !== null) ? held : [''],
    )
  }

  /**
   * Reveals once the wheels, or the list and its rows, have rendered themselves.
   *
   * `updated` is this element's own moment, and each wheel is a `Listbox` that
   * was created during this very render: its first update has been scheduled
   * and has not run, so it has no rows and no height and `reveal` measures zero
   * and gives up. Measured on a standalone picker, every column sat at
   * `scrollTop: 0` with the answer nine rows down, which reads as a wheel
   * showing the wrong time rather than as one that failed to scroll.
   *
   * Whatever opens a panel calls `reveal` again afterwards, for the separate
   * reason that method documents. Flat on a page there is no panel and no
   * second call.
   *
   * Safe to run on every update: the listbox stops as soon as the chosen row is
   * within a pixel of center, so a call with nothing to do costs two rect reads
   * and changes nothing. It cannot fight a reader mid-scroll either, since
   * scrolling a wheel changes no property and so schedules no update.
   */
  private async revealWhenSettled(): Promise<void> {
    const settling = [
      ...(this.renderRoot?.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>(
        '[part="column"], [part="list"], [part~="option"]',
      ) ?? []),
    ]
    await Promise.all(settling.map((one) => one.updateComplete))
    this.reveal()
  }

  /**
   * Whether the list has brought itself to its answer yet. It does that once,
   * and after that only whatever opens a panel calls `reveal`.
   */
  private listRevealed = false

  /* `ariaInvalid` on the host through `ElementInternals`, the same route
     Date Picker takes and for the reason the whole library records: a `role` or a
     state written onto the host as an attribute is one a React consumer's
     server markup never had. **And on each list it draws**, since the host has
     no role and a reader is in a list: read from Chromium's tree, an invalid
     picker's list reported no invalid state. The list carries it to its own
     control through `AriaForwardController`. */
  /**
   * The list's name: the host's `aria-labelledby` read out, then its
   * `aria-label`, then `label`, through core's `hostWords`, which Select reads
   * its list's name through too.
   *
   * Read out as words, because the list is inside two shadow roots and an id on
   * the page reaches neither. Measured before this: `<helix-time-picker
   * aria-label="Slot">` was a listbox named "Time".
   */
  private get listName(): string {
    const slotted = this.labelSlotted ? slottedWords(this, ['label']) : ''
    return hostWords(this, slotted || this.label || this.fallbackLabel)
  }

  /** Whether a hint is slotted, which draws the `hint` part around it. */
  @state()
  private hintSlotted = false

  /** Whether the hint shows: there is one, and no message stands in its place. */
  private get hinted(): boolean {
    return (this.hint !== '' || this.hintSlotted) && this.feedback === ''
  }

  /** The ids that describe each list: the hint, or the message in its place. */
  private get describedBy(): string | typeof nothing {
    return this.feedback !== '' ? 'feedback' : this.hinted ? 'hint' : nothing
  }

  /**
   * The hint under the times, or a bare slot while there is none to show,
   * hidden while a message stands in its place, so a slotted hint goes too.
   */
  private renderHint(): TemplateResult {
    const read = (event: Event): void => {
      this.hintSlotted = slotFilled(event.target as HTMLSlotElement)
    }
    return this.hinted
      ? html`<p part="hint" id="hint"><slot name="hint" @slotchange=${read}>${this.hint}</slot></p>`
      : html`<slot name="hint" ?hidden=${this.feedback !== ''} @slotchange=${read}></slot>`
  }

  /** Whether a label is slotted, which draws the `label` part around it. */
  @state()
  private labelSlotted = false

  /** Reads the `label` slot, and the list's name again with it. */
  private readonly handleLabelSlot = (event: Event): void => {
    this.labelSlotted = slotFilled(event.target as HTMLSlotElement)
    this.requestUpdate()
  }

  /**
   * The slotted label, in the `label` part, above the times. A bare slot while
   * nothing is slotted, which draws no box.
   */
  private renderSlottedLabel(): TemplateResult {
    return this.labelSlotted
      ? html`<div part="label"><slot name="label" @slotchange=${this.handleLabelSlot}></slot></div>`
      : html`<slot name="label" @slotchange=${this.handleLabelSlot}></slot>`
  }

  /**
   * Hears the host's `aria-label` and `aria-labelledby` change, which no
   * property reports. Made on connection, there being no `MutationObserver` on
   * a server.
   */
  private naming: MutationObserver | undefined = undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.naming = new MutationObserver(() => this.requestUpdate())
    this.naming.observe(this, { attributeFilter: ['aria-label', 'aria-labelledby'] })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.naming?.disconnect()
    this.naming = undefined
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* Here rather than in `updated`, which is where `DatePicker` reports from
       too: the value is known before the render and a form read between the two
       should not see the previous one. */
    this.report()
    if (changed.has('value')) {
      this.previewed = ''
    }
    this.toggleState('blank', this.value === '')
    this.toggleState('range-pending', this.mode === 'range' && this.held.length === 1)
  }

  /* A list of times with no name reads as times with nothing saying what
     they are for. Development builds only.

     Said once, for the picker. The list inside is a field that audits its own
     name, and its sentence names a list the page never wrote, so it is asked
     here first and answered as named: `auditName` reads an element once. */
  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    auditName(
      this,
      () => null,
      'time-picker',
      () => this.listName !== '',
    )
    const list = this.partNamed('list')
    if (list) {
      auditName(
        list,
        () => null,
        '',
        () => true,
      )
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.reportRequired()
    if (this.picker === 'wheels') {
      this.reveal()
      void this.revealWhenSettled()
    } else if (!this.listRevealed) {
      this.listRevealed = true
      void this.revealWhenSettled()
    }
  }

  /**
   * Moves focus to the list, or to the first wheel.
   *
   * The wheels render no list, so focus went nowhere on them and a wrapping
   * component could not move focus into the picker.
   */
  override focus(options?: FocusOptions): void {
    /* After a render that is on its way, here and in the list, since Time Input
       draws this as its panel opens and moves focus in at once. */
    if (this.isUpdatePending) {
      void this.updateComplete.then(() => this.focus(options))
      return
    }
    const target =
      this.partNamed<HTMLElement & Partial<HelixFormElement>>('list') ??
      this.partNamed<HTMLElement & Partial<HelixFormElement>>('column')
    if (target?.isUpdatePending) {
      void target.updateComplete?.then(() => target.focus(options))
      return
    }
    target?.focus(options)
  }

  /**
   * One wheel, which is a listbox like the whole list is.
   *
   * `protected` rather than `private`, which is the whole of what a seam is
   * here: a tier above has to be able to reach it.
   *
   * `barred` is passed per column rather than read from `disableTimes` here,
   * because a column holds a third of a time and only the caller knows the
   * other two thirds. What that means differs by column and the difference is
   * not a detail: a minute is barred when *this* hour plus it is, and an hour is
   * barred only when every minute in it is, since one free minute is a reason to
   * open the wheel rather than to close it.
   */
  protected renderColumn(
    part: 'hour' | 'meridiem' | 'minute' | 'second',
    label: string,
    values: string[],
    written: (one: string) => string,
    value: string,
    barred: (one: string) => boolean = () => false,
  ): TemplateResult {
    return html`<${this.tag('listbox')}
      part="column"
      data-column=${part}
      aria-describedby=${this.describedBy}
      aria-invalid=${this.marked ? 'true' : nothing}
      aria-required=${this.required ? 'true' : nothing}
      exportparts="empty: column-empty, error: column-error, feedback: column-feedback, filter-icon: column-filter-icon,
        filter-mark: column-filter-mark, hint: column-hint, items: column-items, label: column-label,
        live: column-live, loading: column-loading, search: column-search, search-field: column-search-field,
        voice: column-voice, voice-level: column-voice-level, voice-level-canvas: column-voice-level-canvas, voice-listening: column-voice-listening, voice-status: column-voice-status, voice-where: column-voice-where"
      aria-label=${label}
      ?disabled=${this.isDisabled}
      .value=${value}
      @helix-before-change=${(event: Event) => {
        event.stopPropagation()
        const to = (event as HelixBeforeChangeEvent).detail.value
        this.moveColumn(part, to)
        /* The wheel turns only where the time took its part: a refused one
           leaves the time alone, and one past `max` lands on the nearest. */
        const { meridiem, minute, second, shown } = this.parts
        if (String({ hour: shown, meridiem, minute, second }[part]) !== to) {
          event.preventDefault()
        }
      }}
      @input=${this.handleListInput}
    >
      ${values.map(
        (one) =>
          html`<${this.tag('option')}
            part="option"
            exportparts="description: option-description, item: option-item,
              item-active: option-item-active, item-selected: option-item-selected,
              label: option-label, text: option-text"
            value=${one}
            ?disabled=${barred(one)}
            ?selected=${one === value}
            >${written(one)}</${this.tag('option')}
          >`,
      )}
    </${this.tag('listbox')}>`
  }

  /**
   * Left and Right move between the wheels, as Web Awesome's columns do, and
   * Tab still does.
   *
   * A wheel is a listbox and takes Up and Down, so the horizontal pair was
   * free. Along the line of text, which runs from the right on a right-to-left
   * page, and stopping at the first and last wheel.
   */
  private readonly handleColumnsKeydown = (event: KeyboardEvent): void => {
    const step = inlineStep(this, event.key)
    if (step === 0 || event.altKey || event.ctrlKey || event.metaKey) {
      return
    }
    const columns = [...(this.renderRoot?.querySelectorAll<HTMLElement>('[part="column"]') ?? [])]
    const at = columns.findIndex((column) => event.composedPath().includes(column))
    const next = columns[at + step]
    if (at < 0 || !next) {
      return
    }
    event.preventDefault()
    next.focus()
  }

  private renderSpinner(): TemplateResult {
    const twelve = isTwelveHour(this.clock)
    const { hour, meridiem, minute, second, shown } = this.parts
    /* The hour column reads 1 to 12 on a twelve hour clock, so the whole hours
       on offer are mapped into that half and de-duplicated: 13:00 and 01:00 are
       both "1", and offering it twice is offering a choice that is not one. */
    const hours = twelve
      ? [...new Set(this.hours.map((one) => (one % 12 === 0 ? 12 : one % 12)))].sort(
          (a, b) => a - b,
        )
      : this.hours
    /* A group named as the list would be, so the wheels are heard as the parts
       of one named time. */
    return html`<div
      part="columns"
      role="group"
      aria-label=${this.listName}
      data-unset=${this.value === '' ? '' : nothing}
      @keydown=${this.handleColumnsKeydown}
    >
      ${this.renderColumn(
        'hour',
        this.hourLabel ?? wheelName('hour', this.language),
        hours.map(String),
        (one) => (twelve ? one : one.padStart(2, '0')),
        String(shown),
        (one) => this.wholeHourBarred(Number(one), twelve ? meridiem : undefined),
      )}
      ${this.renderColumn(
        'minute',
        this.minuteLabel ?? wheelName('minute', this.language),
        this.minutes.map(String),
        (one) => one.padStart(2, '0'),
        String(minute),
        (one) => this.barredAt(hour * 3600 + Number(one) * 60),
      )}
      ${
        this.seconds
          ? this.renderColumn(
              'second',
              this.secondLabel ?? wheelName('second', this.language),
              this.secondsShown.map(String),
              (one) => one.padStart(2, '0'),
              String(second),
              (one) => this.barredAt(hour * 3600 + minute * 60 + Number(one)),
            )
          : nothing
      }
      ${
        twelve
          ? this.renderColumn(
              'meridiem',
              this.meridiemLabel ?? wheelName('dayPeriod', this.language),
              ['AM', 'PM'],
              (one) => dayPeriod(one as 'AM' | 'PM', this.clock),
              meridiem,
              (one) => this.halfBarred(one as 'AM' | 'PM'),
            )
          : nothing
      }
    </div>`
  }

  /**
   * The flat list of times, for the picker that is not wheels, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can render its own,
   * wrap this one, pass it a property the base does not know about, or leave it
   * out, without reimplementing the whole template to do any of them. The tag is
   * interpolated rather than written, so `tier` resolves it: this renders the
   * headless element, and a styled subclass that sets `tier` renders the styled one
   * from the same template.
   */
  protected renderList(): TemplateResult {
    /* Read once rather than for every row. */
    const { clock, held, timeContent: drawn } = this
    return html`<${this.tag('listbox')}
      part="list"
      aria-describedby=${this.describedBy}
      aria-invalid=${this.marked ? 'true' : nothing}
      aria-required=${this.required ? 'true' : nothing}
      exportparts="empty: list-empty, error: list-error, feedback: list-feedback, filter-icon: list-filter-icon,
        filter-mark: list-filter-mark, hint: list-hint, items: list-items, label: list-label,
        live: list-live, loading: list-loading, search: list-search, search-field: list-search-field,
        voice: list-voice, voice-level: list-voice-level, voice-level-canvas: list-voice-level-canvas, voice-listening: list-voice-listening, voice-status: list-voice-status, voice-where: list-voice-where"
      aria-label=${this.listName}
      data-unset=${this.value === '' ? '' : nothing}
      ?disabled=${this.isDisabled}
      empty-text=${this.emptyText}
      ?manual=${this.manual}
      ?multiple=${this.mode !== undefined}
      .value=${this.value}
      @focusin=${this.handleListFocus}
      @helix-before-change=${this.handleChange}
      @input=${this.handleListInput}
      @pointerleave=${this.handleListLeave}
      @pointerover=${this.handleListHover}
    >
      ${this.times.map((seconds) => {
        const at = this.valueFor(seconds)
        const between = this.between(at)
        const written = writeClock(at, clock, this.seconds)
        return html`<${this.tag('option')}
          part="option${between ? ' option-between' : ''}"
          exportparts="description: option-description, item: option-item,
            item-active: option-item-active, item-selected: option-item-selected,
            label: option-label, text: option-text"
          value=${at}
          ?disabled=${this.barred(at)}
          ?selected=${held.includes(at)}
          data-between=${between ? '' : nothing}
          aria-label=${drawn ? written : nothing}
          text-value=${drawn ? written : nothing}
          >${drawn ? drawn(at, written) : written}</${this.tag('option')}
        >`
      })}
      <slot name="empty" slot="empty">${this.emptyText}</slot>
    </${this.tag('listbox')}>`
  }

  protected override render(): TemplateResult {
    /* A mode falls back to the list, for the reason the property records: a
       range on wheels is two sets of wheels and a multiple is a set, which a
       wheel cannot hold. */
    if (this.picker === 'wheels' && this.mode === undefined) {
      return html`${this.renderSlottedLabel()}${this.renderSpinner()}${this.renderNow()}${this.renderHint()}${this.renderPickerFeedback()}`
    }
    return html`${this.renderSlottedLabel()}${this.renderList()}${this.renderNow()}${this.renderHint()}${this.renderPickerFeedback()}`
  }

  /**
   * The value as a `Date` on 1 January 1970 UTC, or `null` while there is no time.
   *
   * The platform's own pair on `<input type="time">`, epoch day included: a time
   * is an offset into a day rather than an instant, and putting it on the epoch
   * is what makes `valueAsNumber` come out as milliseconds since midnight rather
   * than as a moment nobody meant. Assigning any date reads the clock off it, so
   * a consumer handing over `new Date()` gets the time of day they expected.
   */
  get valueAsDate(): Date | null {
    const at = valueAsSeconds(this.value)
    return at === null ? null : new Date(at * 1000)
  }

  set valueAsDate(date: Date | null) {
    this.valueAsNumber = date ? date.getTime() : Number.NaN
  }

  /** The value as milliseconds since midnight, or `NaN` while there is no time. */
  get valueAsNumber(): number {
    const at = valueAsSeconds(this.value)
    return at === null ? Number.NaN : at * 1000
  }

  /* Read off the day the time falls in, so any `Date` gives its time of day,
     to the minute or, with `seconds`, to the second. */
  set valueAsNumber(ms: number) {
    this.value = Number.isNaN(ms)
      ? ''
      : this.valueFor(Math.floor((((ms % 86_400_000) + 86_400_000) % 86_400_000) / 1000))
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-time-picker': HelixHeadlessTimePicker
  }
}
