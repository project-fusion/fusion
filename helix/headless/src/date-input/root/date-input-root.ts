import {
  AriaForwardController,
  valueAsDate as asDate,
  barredBy,
  calendarLocale,
  composing,
  customElement,
  type DateCalendar,
  drawIcon,
  formatWords,
  dateAsValue as fromDate,
  type HelixBeforeChangeEvent,
  HelixClearEvent,
  HelixFormElement,
  handedLocale,
  isDateValue,
  LayoutMotionController,
  MixinControllerOpen,
  MixinControllerValue,
  MixinField,
  MixinPickerEditing,
  MixinPickerField,
  MixinSegmentedField,
  MixinTokens,
  MONTH_CALENDARS,
  type MonthCalendar,
  type MonthSystem,
  monthSystem,
  numberConverter,
  readWrittenDate,
  repeat,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { calendarBlank, x } from '@fusion.dev/helix-icons'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { html } from 'lit/static-html.js'
import '../../date-picker/index.js'
import '../../tag/root/index.js'

/**
 * The date the bad-input message names, its day past twelve so no order of day
 * and month misreads it.
 */
const EXAMPLE = '2026-08-24'

/**
 * The dates in a value, which may hold more than one.
 *
 * A range is two and a multiple is any number, comma separated, which is what
 * the calendar announces and what a form field can carry as one string. Empty
 * entries are dropped so a trailing comma while typing is not a date.
 */
const dates = (value: string): string[] =>
  /* The en dash and the spaced hyphen both mean "to", because a range is shown
     that way and what is shown is what gets typed back. An ISO date holds
     hyphens of its own, so only a spaced one separates: `2026-08-04-2026-08-11`
     is not a thing anybody writes, and treating a bare hyphen as a separator
     would take `2026-08-04` apart into three numbers. */
  value
    .replace(/\s+[–-]\s+/g, ',')
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean)

/**
 * @summary A date, typed or picked from a calendar.
 *
 * @description
 * The calendar is `DatePicker`, which handles months, ranges, disabled days,
 * the first day of the week, and the grid's keyboard behavior. The date input
 * adds the field, the overlay, and the connection between them.
 *
 * You can type a date as well as pick one. The native `<input type="date">`
 * gives a picker and locale formatting but allows almost no styling, so the
 * field is a text field. Typing sends `input` on each keystroke and `change`
 * when you leave the field, as a text field does. A date picked from the
 * calendar sends both. The field reads ISO, `2026-08-04`, and a date written
 * in the order, the digits, and the month names of `locale`, `8/4/2026` or
 * `Aug 4, 2026` in `en-US` and `4.8.2026` in `de-DE`, which becomes the value
 * as you leave the field.
 *
 * The trigger and ArrowDown open the calendar with focus on the selected day,
 * Tab moves between the calendar's controls without leaving it, and Escape
 * closes it and returns focus to the field. A press into the field opens the
 * calendar too. Tab into the field opens nothing, and Tab out of the field
 * closes the calendar. The text field is a `combobox` with
 * `aria-haspopup="dialog"`, `aria-expanded`, and `aria-controls`, as in the
 * APG date picker combobox, since Down opens the calendar from it.
 *
 * With `segmented`, the field is a row of segments in place of the text: a
 * month, a day and a year in the order the locale writes them, each set with
 * digits or the arrow keys. Alt+Down opens the calendar from a segment. A
 * `range` is two rows with a dash between them, the start and the end, as
 * React Aria's DateRangePicker draws them, and `multiple` keeps the text.
 * A range whose end is before its start reports `rangeUnderflow`, as Date
 * Picker does, with `range-order-message`.
 *
 * Text that is not a date gives the form an empty value, as a native date
 * field does, and `value` keeps the text so it can be corrected.
 *
 * **Keyboard.** The field is one tab stop, or each segment is with
 * `segmented`, and the trigger is one more.
 *
 * | Key | What it does |
 * |---|---|
 * | Down | In the text field, opens the calendar with focus on the chosen day. |
 * | Alt with Down | Opens the calendar, from the text field or a segment. |
 * | Enter | In the text field, takes the typed date and submits the form, as a native field does. |
 * | Escape | Closes the calendar and puts focus back in the field. |
 * | Tab | In the open calendar, moves between its controls. Out of the field, closes it. |
 * | Up, Down on a segment | Steps the segment by one, round from its last value to its first. |
 * | Page Up, Page Down on a segment | Steps by a page: a week of days, two months, or five years. |
 * | Home, End on a segment | Goes to the segment's first or last value. |
 * | Digits on a segment | Fill it, and move to the next once it can take no more. |
 * | Backspace, Delete on a segment | Take off its last digit, or move to the segment before where it is empty. |
 * | Left, Right on a segment | Move to the previous or the next segment, along the line of text. |
 *
 * In the calendar, the keys are `DatePicker`'s: the arrows move by a day or a
 * week, Page Up and Page Down by a month, with Shift by a year, and Home and
 * End to the start and the end of the week.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases DatePicker, DateField, InputDate
 * @use A date in a form, typed or picked from a calendar that opens, such as a start date.
 * @instead date-picker - A calendar that stays open on the page, such as on a booking page.
 * @instead time-input - A time of day in a form.
 * @anatomy label
 * @anatomy field
 * @anatomy trigger
 * @anatomy hint?
 * @anatomy surface
 * @documentation https://fusion.dev/design/components/date-input
 *
 * @slot clear-icon - Replaces the cross on the clear button, under `clearable`.
 * @slot end - Content after the date, before the trigger, such as a clear button.
 * @slot feedback - The error message under the field.
 * @slot hint - The help text under the field.
 * @slot label - The label, for content richer than the `label` text.
 * @slot next-icon - The icon on the calendar's next month control.
 * @slot panel-footer - Content in the panel under the calendar, such as a note or an action.
 * @slot panel-header - Content in the panel above the calendar, such as a heading or a shortcut.
 * @slot previous-icon - The icon on the calendar's previous month control.
 * @slot start - Content before the date, such as an icon.
 * @slot trigger - The icon on the button that opens the calendar.
 *
 * @event {Event} change - Fired after the value changes.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before the date changes. Cancelable: call `preventDefault()` to keep the current date.
 * @event {HelixBeforeCloseEvent} helix-before-close - Fired before the calendar closes. Cancelable: call `preventDefault()` to keep it open.
 * @event {HelixBeforeOpenEvent} helix-before-open - Fired before the calendar opens. Cancelable: call `preventDefault()` to keep it closed.
 * @event {HelixClearEvent} helix-clear - Fired after the clear button has emptied the field, after `input` and `change`.
 * @event {Event} input - Fired after the value changes.
 * @event {ToggleEvent} toggle - Fired when the calendar opens or closes, with `newState` and `oldState`.
 *
 * @csspart clear - The button that empties the field, under `clearable`, while it holds a date.
 * @csspart control - The text input.
 * @csspart date - One held date, as a tag, in `multiple`.
 * @csspart date-cell - The tag's grid cell, which a tag draws only inside a tag group.
 * @csspart date-dismiss - The remove button, when `dismissible`.
 * @csspart date-dismiss-mark - The icon on the remove button, shown when no icon is slotted.
 * @csspart date-label - The label, trimmed to its capitals and baseline.
 * @csspart date-link - The tag's link around its label, which a tag draws only with `href`.
 * @csspart date-start - The category before the label.
 * @csspart feedback - The error message under the field.
 * @csspart field - The box that holds the text and the trigger.
 * @csspart hint - The help text under the field, shown while there is no error.
 * @csspart label - The label above the field.
 * @csspart literal - The text the locale writes between two segments, such as a slash, in `segmented`.
 * @csspart picker - The date picker inside the panel.
 * @csspart picker-cell - One cell in a row of days. A range colors these cells.
 * @csspart picker-cell-range-end - The cell of a range's last day. Applied with `picker-cell`.
 * @csspart picker-cell-range-middle - A cell between a range's ends. Applied with `picker-cell`.
 * @csspart picker-cell-range-start - The cell of a range's first day. Applied with `picker-cell`.
 * @csspart picker-day - The shape inside a cell. A single chosen date colors the shape.
 * @csspart picker-day-disabled - A day that cannot be chosen. Applied with `picker-day`.
 * @csspart picker-day-outside - A day from a neighboring month. Applied with `picker-day`.
 * @csspart picker-day-selected - The chosen day, or either end of a chosen range. Applied with `picker-day`.
 * @csspart picker-day-today - Today. Applied with `picker-day`.
 * @csspart picker-day-weekend - A day of the weekend where the calendar's language is spoken, beside `picker-day`.
 * @csspart picker-feedback - The calendar's own message, under it, while the calendar's `feedback` is set.
 * @csspart picker-grid - The grid of days.
 * @csspart picker-header - The month name and its controls.
 * @csspart picker-heading - The month and year being shown.
 * @csspart picker-heading-button - The calendar's heading as a button that shows the months or the years, where `max-view` is set.
 * @csspart picker-month - One month, with its header and its grid.
 * @csspart picker-months - The row of months.
 * @csspart picker-next - The control that moves to the next month.
 * @csspart picker-next-mark - The icon on the next month control.
 * @csspart picker-period - One month or one year, in the calendar's months and years views.
 * @csspart picker-period-current - This month or this year, beside `picker-period`.
 * @csspart picker-period-disabled - A month or a year wholly outside `min` and `max`, beside `picker-period`.
 * @csspart picker-period-row - One row of three months or years.
 * @csspart picker-period-selected - The month or the year on show, beside `picker-period`.
 * @csspart picker-periods - The grid of months or years.
 * @csspart picker-previous - The control that moves to the previous month.
 * @csspart picker-previous-mark - The icon on the previous month control.
 * @csspart picker-selection - The chosen date or range in words, which screen readers hear when it changes. Drawn for screen readers only.
 * @csspart picker-week - One row of days.
 * @csspart picker-weekday - A column header naming a day of the week.
 * @csspart range-separator - The dash between a range's two rows of segments, in `segmented`, beside `literal`.
 * @csspart rest - The count of dates beyond the ones shown. It is a `<button>` with `expandable` and a `<span>` without it.
 * @csspart segment - One part of the date, a year, a month or a day, in `segmented`.
 * @csspart segment-placeholder - A segment with nothing in it yet. Applied with `segment`.
 * @csspart segments - The row of segments that holds the date, in `segmented`.
 * @csspart surface - The floating panel.
 * @csspart tags - The row the dates sit in.
 * @csspart trigger - The control that opens the calendar.
 * @csspart trigger-icon - The icon on the button that opens the calendar.
 *
 * @cssstate aligned-start - While the calendar lines up with the start of the field.
 * @cssstate blank - The field holds no date.
 * @cssstate invalid - The field has an error to show, from the browser's validation or from your `feedback`.
 * @cssstate open - The calendar is open.
 * @cssstate placed-bottom - While the calendar sits below the field.
 * @cssstate placed-top - While the calendar sits above the field, where there was no room below.
 */
@customElement('helix-headless-date-input')
export class HelixHeadlessDateInput extends MixinSegmentedField(
  MixinPickerEditing(
    MixinPickerField(
      MixinControllerOpen(MixinTokens(MixinControllerValue(MixinField(HelixFormElement)))),
    ),
  ),
) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-date-input': { triggerLabel: 'Datum auswählen' } })`.
   */
  static words = 'helix-date-input'

  /**
   * Sliding the dates chosen to their new places as they come and go: one arriving
   * fades in, one leaving fades where it was, and the rest close up. Timed by
   * `--date-input-move-duration` and `--date-input-move-easing`, which this tier never
   * sets, so it moves nothing until a stylesheet does.
   */
  protected readonly motion = new LayoutMotionController(this, {
    arriveIntoEmpty: true,
    items: () => [
      ...(this.renderRoot?.querySelectorAll<HTMLElement>('[part~="date"]:not([data-leaving])') ??
        []),
    ],
    leaving: () => this.partNamed('field'),
    timing: () => {
      const style = getComputedStyle(this)
      return {
        duration: style.getPropertyValue('--date-input-move-duration'),
        easing: style.getPropertyValue('--date-input-move-easing'),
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
    target: () => this.partNamed('control') ?? this.segmentGroup,
  })

  /**
   * What the browser may autofill here, as one of the platform's own tokens,
   * such as `bday`. `off` by default: the text a date is typed into is a text
   * field to the browser, and its form history offered unrelated words a
   * reader had typed elsewhere.
   *
   * **A default, never a fixed value.** Set a token such as `bday` and the
   * browser fills it, so a birthday can still be filled in for a reader. With
   * `segmented`, a hidden native date input carries the token, since no
   * browser fills the segments. Set it empty to leave the attribute off.
   */
  @property()
  autocomplete = 'off'

  /**
   * The calendar the written date, the segments, and the calendar's days are
   * in: `gregory`, `buddhist`, `japanese`, `roc`, or `iso8601`, or a calendar
   * with months of its own that Date Picker's `calendar` names, such as
   * `persian`, `hebrew`, `islamic-umalqura`, `ethiopic`, or `chinese`.
   *
   * Absent is the locale's own where its months are the Gregorian months, and
   * `gregory` for every other, as Date Picker's `calendar` is. The value is
   * `YYYY-MM-DD` in every calendar, and a focused text field is ISO in every
   * calendar. In `segmented`, the segments are the day, month, and year as
   * the calendar counts them, in the order the locale writes them: Mehr 14,
   * 1405 is month 7 and day 14 of 1405 under `persian`. Under the five with
   * Gregorian months they are the Gregorian day, month, and year, or ISO order
   * for `iso8601`.
   */
  @property()
  calendar?: DateCalendar | MonthCalendar

  /**
   * The name of the calendar's grid of days, read by screen readers.
   */
  @words
  @property({ attribute: 'calendar-label' })
  calendarLabel = 'Date Picker'

  /**
   * Whether the field shows a button that empties it, as Input's `clearable`
   * does. Shown only while the field holds something to clear and is neither
   * disabled nor read-only.
   */
  @property({ type: Boolean })
  clearable = false

  /** The accessible name of the clear button, which shows only an icon. */
  @words
  @property({ attribute: 'clear-label' })
  clearLabel = 'Clear'

  /** Typed, so a keystroke is announced as `input` alone. See `announcesInput`. */
  protected override readonly announcesInput = true

  /**
   * How a date is written in the field: `short` through `full`, or ISO.
   *
   * **The field renders when it is idle and holds the value when it is being
   * edited.** A written date is a rendering, and a document being edited must
   * not be a rendering of something else: `Intl.DateTimeFormat` formats and does
   * not parse, so a rendering such as `Tuesday, August 4, 2026` is no text to
   * edit. The field does read a date typed in the locale's order and digits as
   * you leave it, which covers what a reader types.
   *
   * The way out is not to choose between the two but to separate them in time.
   * Idle, the field shows `4 August 2026`, which is what a date is for reading.
   * Focused, it shows `2026-08-04`, which is what a date is for typing, and it
   * goes back on the way out. Nothing parses a rendering, and nothing is
   * read-only, which is what an earlier version of this settled for.
   *
   * A range is the exception that needs no swap: the dash between its two dates
   * is a separator this element understands, so that much reads back either way.
   *
   * `iso` turns the rendering off, for a field whose reader is entering data
   * rather than reading it, or where the ISO form is itself the point.
   *
   * The value is always `YYYY-MM-DD` regardless, because that is what a form
   * submits and what `min` and `max` compare against.
   */
  @property({ attribute: 'date-style' })
  dateStyle: 'full' | 'iso' | 'long' | 'medium' | 'short' = 'long'

  /**
   * What each day in the calendar shows, in place of its number: a function
   * given the date as `YYYY-MM-DD`. Handed to the calendar; see Date Picker's
   * `dayContent`.
   */
  @property({ attribute: false })
  dayContent?: ((date: string) => unknown) | undefined

  /**
   * Dates that cannot be chosen, as `YYYY-MM-DD`, separated by commas or
   * spaces.
   */
  @property({ attribute: 'disable-dates' })
  disableDates = ''

  /**
   * Days of the week that cannot be chosen, from `0` for Sunday to `6` for
   * Saturday, separated by commas or spaces.
   */
  @property({ attribute: 'disable-days' })
  disableDays = ''

  /**
   * The day in the calendar's first column, from `0` for Sunday to `6` for
   * Saturday.
   *
   * Absent follows `locale`, where the engine knows the week of that language,
   * and is Sunday otherwise.
   */
  @property({
    attribute: 'first-day-of-week',
    converter: numberConverter('first-day-of-week', undefined),
  })
  firstDayOfWeek?: number

  /**
   * A rule for which dates cannot be chosen: a function given the date as
   * `YYYY-MM-DD` that returns `true` to bar it. The calendar offers such a date
   * as unavailable, and a typed one is invalid, as with `disable-dates`.
   */
  @property({ attribute: false })
  isDateUnavailable?: ((date: string) => boolean) | undefined

  /**
   * The language tag for the field's order and words, and for the names of
   * months and days in the calendar.
   *
   * Absent is the page's: the `lang` of the nearest element with one, as
   * Shoelace and Web Awesome read it, then the runtime's own.
   */
  @property()
  locale = ''

  /** The locale the words and dates are written in: `locale`, or the page's `lang`. */
  private get language(): string {
    return wordsLocale(this)
  }

  /**
   * The latest date that can be chosen, as `YYYY-MM-DD`.
   */
  @property()
  max = ''

  /**
   * How far the calendar's heading steps back from the days: `month` or
   * `year`. Handed to the calendar; see Date Picker's `max-view`.
   */
  @property({ attribute: 'max-view' })
  maxView?: 'month' | 'year'

  /**
   * The earliest date that can be chosen, as `YYYY-MM-DD`.
   */
  @property()
  min = ''

  /**
   * How many dates can be held at once.
   *
   * Absent is one. `range` holds a start and an end, `multiple` holds any
   * number, and both are carried as one comma-separated value: a form field
   * submits a string, and two fields for one question is a different control.
   */
  @property({ reflect: true })
  mode?: 'range' | 'multiple'

  /**
   * How many months the calendar shows, side by side.
   *
   * Worth more than one mainly for a range, where picking a start in March and
   * an end in April otherwise means paging between them and losing sight of the
   * first. The panel is sized by its content, so this widens it, and where the
   * window has no room for that width it shows one month until there is.
   */
  @property({ converter: numberConverter('months', 1) })
  months = 1

  /**
   * How many months the panel is showing, where that is fewer than `months`.
   *
   * **One month rather than a squeezed two**, and decided here rather than in a
   * stylesheet because what changes is markup. Two months measure 600 pixels
   * across, measured 15 Sep 2026, and in a 390 window that ran past both
   * edges. A rule could only clip them, which hides the next-month control with
   * the month it sits on, or stack them, which makes a panel taller than most
   * of a phone. The count is behavior, as a carousel's per-view is.
   */
  @state()
  private fitted: number | undefined = undefined

  /**
   * How wide the panel was the last time it held every month, in pixels.
   *
   * Measured rather than estimated, because a month's width is its locale's:
   * the weekday names set it. Remembered, so a panel showing one month knows
   * what it would take to show them all, and the answer cannot flip back and
   * forth between two measurements of different things.
   */
  private wide: number | undefined = undefined

  /**
   * Shows one month where the window has no room for them all, and all of them
   * again once it does.
   *
   * Called after every placement, with the room the floating pass measured,
   * which is the window less a margin on each side. The panel hangs in the top
   * layer, so the window is its box, the argument Dialog makes for reading the
   * viewport. The surface's own width is read, since it is sized by its content
   * and never capped.
   */
  protected override placed(room: number | undefined): void {
    const all = Math.max(1, Math.floor(this.months) || 1)
    const surface = this.partNamed('surface')
    if (room === undefined || all === 1 || !surface) {
      return
    }
    if (this.fitted === undefined) {
      this.wide = surface.offsetWidth
    }
    const next = this.wide === undefined || this.wide <= room ? undefined : 1
    if (next !== this.fitted) {
      this.fitted = next
    }
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('blank', this.value === '')
    /* A different count, language or calendar is a different width, so what
       was measured no longer answers and every month is shown to be measured
       again at the next placement. */
    if (changed.has('months') || changed.has('locale') || changed.has('calendar')) {
      this.fitted = undefined
      this.wide = undefined
    }
    /* Each opening starts on the chosen date, as the APG date picker dialog
       does, whatever month the reader paged to the last time. */
    if (changed.has('open') && this.open) {
      this.partNamed<HTMLElement & { showChosen?: () => void }>('picker')?.showChosen?.()
    }
  }

  /**
   * The name of the calendar's heading where it shows the months, with
   * `{heading}` filled in.
   */
  @words
  @property({ attribute: 'month-view-label' })
  monthViewLabel = '{heading}. Choose a month'

  /**
   * The name of the calendar's control that moves to the next month.
   */
  @words
  @property({ attribute: 'next-label' })
  nextLabel = 'Next month'

  /**
   * The name of the calendar's control that moves forward a year.
   */
  @words
  @property({ attribute: 'next-year-label' })
  nextYearLabel = 'Next year'

  /**
   * The name of the calendar's control that moves forward a page of years.
   */
  @words
  @property({ attribute: 'next-years-label' })
  nextYearsLabel = 'Later years'

  /**
   * The text the field shows before a date is entered.
   */
  @words
  @property()
  placeholder = 'YYYY-MM-DD'

  /**
   * The name of the calendar's control that moves to the previous month.
   */
  @words
  @property({ attribute: 'previous-label' })
  previousLabel = 'Previous month'

  /**
   * The name of the calendar's control that moves back a year.
   */
  @words
  @property({ attribute: 'previous-year-label' })
  previousYearLabel = 'Previous year'

  /**
   * The name of the calendar's control that moves back a page of years.
   */
  @words
  @property({ attribute: 'previous-years-label' })
  previousYearsLabel = 'Earlier years'

  /**
   * The message shown when a range holds more than two dates.
   *
   * **Every sentence a control raises in the browser's bubble is a property**,
   * so a form in another language speaks it. Unset is the sentence registered
   * for the page's language, then the English.
   */
  @words
  @property({ attribute: 'range-length-message' })
  rangeLengthMessage = 'A range is two dates.'

  /**
   * The message shown when a range ends before it starts. `{start}` is
   * replaced with the start, written the way the field writes dates.
   */
  @words
  @property({ attribute: 'range-order-message' })
  rangeOrderMessage = 'Choose an end on or after {start}.'

  /**
   * The message shown when a date is after `max`. `{max}` is replaced with
   * `max`, written the way the field writes dates.
   */
  @words
  @property({ attribute: 'range-overflow-message' })
  rangeOverflowMessage = 'Choose a date on or before {max}.'

  /**
   * The message shown when a date is before `min`. `{min}` is replaced with
   * `min`, written the way the field writes dates.
   */
  @words
  @property({ attribute: 'range-underflow-message' })
  rangeUnderflowMessage = 'Choose a date on or after {min}.'

  /**
   * The name of the button that removes one date. `{name}` is replaced with
   * the date.
   *
   * **The name goes in**, so a row of them is heard as which one each
   * removes rather than as "Remove" said once per date.
   */
  @words
  @property({ attribute: 'remove-label' })
  removeLabel = 'Remove {name}'

  /**
   * What a screen reader hears about the dates chosen in the calendar, with
   * `{kind}`, `{start}`, `{end}` and `{count}` filled in as Date Picker's
   * `selection-label` says.
   */
  @words
  @property({ attribute: 'selection-label' })
  selectionLabel =
    '{kind, select, date {Selected date: {start}} start {Range starts {start}. Choose the day it ends.} range {Selected range: {start} to {end}} other {{count, plural, one {# date selected} other {# dates selected}}}}'

  /**
   * How far apart the selectable dates are, in days.
   *
   * `<input type="date" step>`'s own unit, handed to the calendar this renders
   * so the field and the grid agree about which dates exist. Counted from `min`
   * where there is one and from 1 January 1970 where there is not, which is the
   * platform's base.
   */
  @property({ converter: numberConverter('step', 1, 'days') })
  step = 1

  /**
   * The message shown when a date is not on `step`.
   */
  @words
  @property({ attribute: 'step-mismatch-message' })
  stepMismatchMessage = 'Choose one of the dates the calendar offers.'

  /**
   * The time zone today is read in, such as `America/New_York`, handed to the
   * calendar: the day marked today, and the month an empty field opens on.
   * Empty is the reader's own. Dates are plain `YYYY-MM-DD` and carry no zone.
   */
  @property({ attribute: 'time-zone' })
  timeZone = ''

  /**
   * The name of the button that opens the calendar, read by screen readers.
   */
  @words
  @property({ attribute: 'trigger-label' })
  triggerLabel = 'Choose a date'

  /**
   * What the calendar should show, which is only ever a whole date.
   *
   * Half-typed input reaches here on every keystroke, and `2026-08-1` is not a
   * date: handing it to the calendar would move the month under a reader
   * mid-word. So the grid follows the field only once the field says something
   * complete.
   */
  private get picked(): string {
    const held = dates(this.value)
    return held.length > 0 && held.every(isDateValue) ? held.join(',') : ''
  }

  /**
   * A row of segments holds one date, and `range` takes two rows with a dash
   * between them, as React Aria's range fields do. `multiple` keeps the line
   * of text, whose tags are how it writes several.
   */
  protected override get segmentable(): boolean {
    return this.mode !== 'multiple'
  }

  protected override get segmentGroups(): number {
    return this.mode === 'range' ? 2 : 1
  }

  protected override get segmentedKind(): 'date' {
    return 'date'
  }

  /**
   * The segments are the Gregorian day, month and year, which is what they
   * hold, in ISO order where the calendar is `iso8601`. A year shown as 2569
   * or Reiwa 8 would be a year the segment does not hold. Under a calendar
   * with months of its own they hold that calendar's parts, so they are laid
   * out and named in it.
   */
  protected override get segmentLocale(): string {
    const tag = calendarLocale(this.language, this.calendar)
    return tag.includes('-ca-iso8601') || this.segmentSystem ? tag : calendarLocale(tag, 'gregory')
  }

  /** The calendar the segments count in, where it has months of its own. */
  protected override get segmentSystem(): MonthSystem | undefined {
    return MONTH_CALENDARS.includes(this.calendar ?? '') ? monthSystem(this.calendar) : undefined
  }

  /** One date, written the way `dateStyle` asks for. */
  private written(date: string): string {
    if (this.dateStyle === 'iso' || !isDateValue(date)) {
      return date
    }
    /* UTC, because the dates are UTC throughout: a date parsed in a zone behind
       Greenwich renders as the day before, which is the classic off-by-one that
       makes a calendar disagree with the field beside it. */
    const at = new Date(`${date}T00:00:00Z`)
    return Number.isNaN(at.getTime())
      ? date
      : new Intl.DateTimeFormat(calendarLocale(this.language, this.calendar) || undefined, {
          dateStyle: this.dateStyle,
          timeZone: 'UTC',
        }).format(at)
  }

  /*
   * What the field shows, which is the value in every mode but one.
   *
   * A range reads `2026-08-04 – 2026-08-11`, because two dates separated by a
   * comma is a list and a range is a span: the comma says "and these", the dash
   * says "through". It is the one place this component shows something other
   * than the value it holds, and it is safe because the dash reads back: `dates`
   * takes a spaced dash as a separator, so what is shown is what can be typed.
   *
   * `multiple` shows nothing here at all. Its dates are tags beside the input
   * and the input is a draft.
   */
  protected override get display(): string {
    if (this.mode === 'multiple') {
      return this.draft
    }
    const held = dates(this.value)
    /* Being edited, the field is the value. The rendering is what it shows when
       nobody is in it, so there is never a moment where what is on screen is
       something this element could not read back. */
    if (this.editing || this.dateStyle === 'iso') {
      return this.mode === 'range' && held.length === 2 ? held.join(' – ') : this.value
    }
    const written = held.map((one) => this.written(one))
    return this.mode === 'range' ? written.join(' – ') : written.join(', ')
  }

  /** Relayed under this element's name, so a consumer hears one control. */
  private readonly handleInput = (event: Event): void => {
    event.stopPropagation()
    // Typing is editing, whatever the focus did. The field has to hold the value
    // while it is being changed, or a keystroke lands in a rendering.
    this.editing = true
    const typed = (event.target as HTMLInputElement).value
    if (this.mode === 'multiple') {
      this.draft = typed
      return
    }
    /* Stored as commas once every date in it is whole, and kept exactly as typed
       until then. A form should submit `2026-08-04,2026-08-11` however the dash
       was written, and the dash is a reading of that rather than a second value
       shape to support. Half-typed text stays verbatim, for the reason the class
       gives about a document being edited: normalizing `2026-08-0` would take
       the caret away mid-date. */
    const held = dates(typed)
    const whole = held.length > 0 && held.every(isDateValue)
    this.requestValue(whole ? held.join(',') : typed)
    this.restore()
  }

  /**
   * A date as the reader wrote it, as `YYYY-MM-DD`: ISO as it is, and the
   * order, the digits, and the month names of the field's locale and calendar
   * read back, so `8/4/2026` in `en-US` is August 4, 2026. Empty where it is
   * no date.
   */
  private read(text: string): string {
    return isDateValue(text) ? text : readWrittenDate(text, this.segmentLocale, this.segmentSystem)
  }

  /**
   * The text the reader leaves, read in the field's locale: a date written as
   * the locale writes one becomes the value, as ISO, when the field commits.
   * Not on each key, where `8/4/202` is a date in the year 202 and taking it
   * would move the caret mid-year.
   */
  private readonly handleTextCommit = (event: Event): void => {
    /* In `multiple` the text is a date being added, so leaving it adds it, and
       the pick says `change` itself. */
    if (this.mode === 'multiple' && this.takeDraft()) {
      event.stopPropagation()
      return
    }
    if (this.mode !== 'multiple') {
      /* A range written with a dash keeps the commas inside each end, as in
         `Aug 4, 2026 – Aug 11, 2026`, and one date is the whole text, as in
         `Aug 4, 2026`, the way en-US writes the date the field shows. */
      const held =
        this.mode !== 'range'
          ? [this.value.trim()].filter(Boolean)
          : /\s[–-]\s/.test(this.value)
            ? this.value.split(/\s+[–-]\s+/).map((one) => one.trim())
            : dates(this.value)
      const read = held.map((one) => this.read(one))
      if (held.length > 0 && !held.every(isDateValue) && read.every(Boolean)) {
        this.requestValue(read.join(','))
      }
    }
    this.handleCommit(event)
  }

  /**
   * Adds the date typed in `multiple` to the set, and returns whether the text
   * was one. Text that is not stays as it was typed, and `validate` reports it.
   */
  private takeDraft(): boolean {
    const draft = this.read(this.draft.trim())
    if (draft === '') {
      return false
    }
    const held = dates(this.value)
    this.draft = ''
    if (!held.includes(draft)) {
      this.requestPicked([...held, draft].join(','))
    }
    return true
  }

  /** Adds what was typed to the set, or takes the last one back out. */
  private readonly handleDraftKey = (event: KeyboardEvent): void => {
    if (this.mode !== 'multiple' || composing(event)) {
      return
    }
    const held = dates(this.value)
    if (event.key === 'Enter' && this.takeDraft()) {
      event.preventDefault()
    } else if (event.key === 'Backspace' && this.draft === '' && held.length > 0) {
      /* The convention every tag field has: an empty field and a backspace takes
         the last one back, so a mistake costs one key rather than a hunt for a
         small control. */
      this.requestPicked(held.slice(0, -1).join(','))
    }
  }

  /** The dates that get a tag, which is all of them until the cap says not. */
  private get shownDates(): string[] {
    const held = dates(this.value)
    /* `shownLimit` rather than `maxTags`, which is the whole of what
       expanding does: the mixin returns zero while expanded, so the cap
       lifts and every date gets a tag. */
    return this.shownLimit > 0 ? held.slice(0, this.shownLimit) : held
  }

  /** How many are held beyond the ones shown. */
  private get restCount(): number {
    return Math.max(0, dates(this.value).length - this.shownDates.length)
  }

  /** Takes one date back out of the set. */
  private readonly removeDate = (date: string): void => {
    this.requestPicked(
      dates(this.value)
        .filter((one) => one !== date)
        .join(','),
    )
  }

  private readonly handleCalendarChange = (event: Event): void => {
    event.stopPropagation()
    const { value } = (event as HelixBeforeChangeEvent).detail
    /* A refusal reaches the calendar too, so it stays on the date the field
       holds. Measured before this: a read-only field, or a consumer refusing
       the change, kept its date while the calendar moved to the refused one
       and showed it again on reopening. */
    if (!this.requestPicked(value)) {
      event.preventDefault()
      this.restore()
      return
    }
    this.restore()
    /* A single date has nothing more to say, so the panel gets out of the way.
       A range or a multiple has: the reader is still choosing, and shutting the
       calendar under them after the first date is taking the control away
       mid-answer. */
    if (this.mode === undefined) {
      this.requestOpen(false)
      this.updateComplete.then(() => this.returnFocus())
    }
  }

  /**
   * Each date, where `mode` holds several, sent one entry each.
   *
   * Text that is no date, such as `August 5`, is sent as one empty entry, as
   * a native date field sends a date it cannot read, in every mode.
   */
  protected override get answers(): readonly string[] | undefined {
    if (this.mode !== undefined) {
      const held = dates(this.value)
      return held.every(isDateValue) ? held : ['']
    }
    const text = this.value.trim()
    return text === '' || isDateValue(text) ? undefined : ['']
  }

  /** What is wrong with the dates, which the text input cannot say. */
  protected override validate(): string | readonly [keyof ValidityStateFlags, string] {
    /* Bounds are checked here rather than left to the input, which is `text`
       and has no idea what a date is: `min` and `max` on a text input do
       nothing, and `type="date"` is what was given up to own the calendar.
       String comparison is enough because ISO dates sort lexically, which is
       the whole reason the value is that shape. */
    /* Every date in the value, not the value itself: a range is two of them and
       a multiple is any number, so a string comparison against `min` would be
       comparing a bound to a list. */
    const held = dates(this.value)
    const draft = this.mode === 'multiple' ? this.draft.trim() : ''
    if (
      (held.length > 0 && !held.every(isDateValue)) ||
      (draft !== '' && this.read(draft) === '')
    ) {
      return (
        this.badInputMessage ||
        formatWords(this, 'unreadableMessage', {
          example: this.written(EXAMPLE),
          mode: this.mode ?? 'single',
        })
      )
    }
    /* Text the reader has not left yet satisfies the browser's own `required`,
       and the form would be sent with no date in it. */
    if (this.required && held.length === 0 && draft !== '') {
      return ['valueMissing', this.valueMissingMessage || 'Please fill out this field.']
    }
    /* The bound as the field writes a date, the way Time Input writes its
       own: a reader who sees "4 Aug 2026" in the field is told about the same
       day in the same words. */
    /* Each with the flag a native date input sets for it, as Date Picker
       reports them: `rangeUnderflow`, `rangeOverflow` and `stepMismatch`. A
       date the calendar bars by name is `badInput`, React Aria's choice for an
       unavailable date, there being no native flag for one. */
    if (this.min !== '' && held.some((one) => one < this.min)) {
      return [
        'rangeUnderflow',
        formatWords(this, 'rangeUnderflowMessage', { min: this.written(this.min) }),
      ]
    }
    if (this.max !== '' && held.some((one) => one > this.max)) {
      return [
        'rangeOverflow',
        formatWords(this, 'rangeOverflowMessage', { max: this.written(this.max) }),
      ]
    }
    /* What the calendar bars, a typed or seeded date is barred from too.
       Measured before this: a weekend typed into a field that disables
       weekends reported valid and was submitted. */
    const why = held.map((one) => {
      const date = asDate(one)
      return date ? barredBy(date, this) : null
    })
    if (why.includes('listed')) {
      return this.unavailableMessage
    }
    if (why.includes('step')) {
      return ['stepMismatch', this.stepMismatchMessage]
    }
    if (this.mode === 'range' && held.length > 2) {
      return this.rangeLengthMessage
    }
    /* An end before its start, as Date Picker reports one. Measured before
       this: a segmented range stepped to 2026-06-03 to 2026-05-09 reported
       valid and was submitted, where React Aria's DateRangePicker reports it
       invalid. `rangeUnderflow`, since the end is under the bound its start
       sets. */
    const [start, end] = held
    if (this.mode === 'range' && start !== undefined && end !== undefined && end < start) {
      return [
        'rangeUnderflow',
        formatWords(this, 'rangeOrderMessage', { start: this.written(start) }),
      ]
    }
    return ''
  }

  /**
   * The message shown when `disable-dates` or `disable-days` bars a date.
   */
  @words
  @property({ attribute: 'unavailable-message' })
  unavailableMessage = 'Choose a date that is available.'

  /**
   * The message for text that is no date, where `bad-input-message` is not
   * set. `{mode}` is `single`, `range`, or `multiple`, and `{example}` is a
   * date written as the field writes one, `August 24, 2026` in `en-US` and
   * `24. August 2026` in `de-DE` at the default `date-style`.
   *
   * **The default names a date the field reads back.** It said "Enter a date
   * as YYYY-MM-DD." to a reader whose field showed `August 4, 2026`, and a
   * pattern token is words for a developer. Time Input says the same.
   */
  @words
  @property({ attribute: 'unreadable-message' })
  unreadableMessage =
    '{mode, select, single {Enter a date such as {example}.} other {Enter dates such as {example}, separated by commas.}}'

  /**
   * The name of the calendar's heading where it shows a page of years, with
   * `{heading}` filled in.
   */
  @words
  @property({ attribute: 'year-view-label' })
  yearViewLabel = '{heading}. Choose a year'

  /**
   * The calendar the field opens, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can replace, wrap
   * or omit it without reimplementing the whole template. The tag is
   * interpolated rather than written, so `tier` resolves it: this renders the
   * headless element, and a styled subclass that sets `tier` renders the styled
   * one from the same template.
   */
  protected renderPicker(): TemplateResult {
    return html`<${this.tag('date-picker')}
      part="picker"
      exportparts="cell: picker-cell, cell-range-end: picker-cell-range-end,
        cell-range-middle: picker-cell-range-middle, cell-range-start: picker-cell-range-start,
        day: picker-day, day-disabled: picker-day-disabled, day-outside: picker-day-outside,
        day-selected: picker-day-selected, day-today: picker-day-today, day-weekend: picker-day-weekend,
        feedback: picker-feedback, grid: picker-grid,
        header: picker-header, heading: picker-heading, heading-button: picker-heading-button,
        month: picker-month, months: picker-months, next: picker-next,
        next-mark: picker-next-mark, period: picker-period, period-current: picker-period-current,
        period-disabled: picker-period-disabled, period-row: picker-period-row,
        period-selected: picker-period-selected, periods: picker-periods,
        previous: picker-previous, previous-mark: picker-previous-mark,
        selection: picker-selection, week: picker-week, weekday: picker-weekday"
      ?invalid=${this.resolvedFeedback !== ''}
      mode=${this.mode ?? nothing}
      months=${this.fitted ?? this.months}
      .value=${this.picked}
      calendar=${this.calendar ?? nothing}
      disable-dates=${this.disableDates || nothing}
      disable-days=${this.disableDays || nothing}
      first-day-of-week=${this.firstDayOfWeek ?? nothing}
      label=${this.calendarLabel}
      locale=${handedLocale(this) || nothing}
      max=${this.max || nothing}
      max-view=${this.maxView ?? nothing}
      min=${this.min || nothing}
      month-view-label=${this.monthViewLabel}
      next-label=${this.nextLabel}
      next-year-label=${this.nextYearLabel}
      next-years-label=${this.nextYearsLabel}
      previous-label=${this.previousLabel}
      previous-year-label=${this.previousYearLabel}
      previous-years-label=${this.previousYearsLabel}
      selection-label=${this.selectionLabel}
      step=${this.step}
      time-zone=${this.timeZone || nothing}
      year-view-label=${this.yearViewLabel}
      .dayContent=${this.dayContent}
      .isDateUnavailable=${this.isDateUnavailable}
      @helix-before-change=${this.handleCalendarChange}
      @change=${this.stopInner}
      @input=${this.stopInner}
    >
      ${this.renderIconSlot('previous-icon')}
      ${this.renderIconSlot('next-icon')}
    </${this.tag('date-picker')}>`
  }

  /**
   * Passes an icon slotted on the field to the calendar's slot of that name.
   *
   * **Forwarded only while the field holds one.** A forwarded slot is assigned
   * to the calendar's slot even when it is empty, and an assigned slot does
   * not show its fallback, so the calendar's own caret went missing whenever
   * the field had no icon. With no `slot` attribute the forwarding slot is
   * assigned nowhere, as the calendar has no default slot, and it still hears
   * an icon arrive or leave.
   */
  private renderIconSlot(name: 'next-icon' | 'previous-icon'): TemplateResult {
    const given = this.querySelector?.(`:scope > [slot="${name}"]`) != null
    return html`<slot
      name=${name}
      slot=${given ? name : nothing}
      @slotchange=${this.handleIconChange}
    ></slot>`
  }

  private readonly handleIconChange = (): void => {
    this.requestUpdate()
  }

  /* Time Input's tag is this one under its own part name, with its own label
     on the remove control, which is why neither is the mixin's. */
  /**
   * One chosen date, as a tag, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can replace, wrap
   * or omit it without reimplementing the whole template. The tag is
   * interpolated rather than written, so `tier` resolves it: this renders the
   * headless element, and a styled subclass that sets `tier` renders the styled
   * one from the same template.
   */
  protected renderTag(date: string): TemplateResult {
    return html`<${this.tag('tag')}
                  part="date"
      exportparts="cell: date-cell, dismiss: date-dismiss, dismiss-mark: date-dismiss-mark, label: date-label, link: date-link, start: date-start"
                  dismissible
                  dismiss-label=${formatWords(this, 'removeLabel', { name: this.written(date) })}
                  ?disabled=${this.isDisabled}
                  @helix-dismiss=${(event: Event) => {
                    event.stopPropagation()
                    this.removeDate(date)
                  }}
                  >${this.written(date)}</${this.tag('tag')}
                >`
  }

  /* Time Input has this seam with its own icon, and it is not the mixin's
     because a part a mixin renders is credited to every host that applies it,
     Color Input included, whose trigger is a swatch. */
  /**
   * The mark on the button that opens the calendar, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting; and a method, so the
   * tier above replaces it by overriding.
   *
   * **A named import rather than `<helix-headless-icon>`**, which loses on
   * three counts. `Icon` indexes the whole icon map at runtime,
   * `icons[this.name]`, and no bundler can shake a runtime lookup, so every
   * consumer of any component that renders one ships all 50kB of path data; a
   * named import ships one path. The import is checked when the package
   * compiles, where a `name` string is checked only by a later name lookup. And
   * `Icon` is not registered on the headless tier at all, which registers
   * `helix-headless-icon`, so a headless consumer gets an inert unknown element
   * and no mark whatsoever.
   */
  protected renderTrigger(): TemplateResult {
    return html`<slot name="trigger"><svg aria-hidden="true" fill="currentColor" part="trigger-icon" viewBox=${calendarBlank.viewBox}>
        ${unsafeSVG(calendarBlank.content)}
      </svg></slot>`
  }

  /**
   * A native date input a browser's autofill can fill, where the field shows
   * segments: a row of spans that no browser fills. React Aria's
   * `HiddenDateInput` is the same answer for its segmented field.
   *
   * Drawn and never seen, a pixel and see-through, as Select's hidden select
   * is, since Safari skips a field that is `display: none`. `aria-hidden` and
   * out of the tab order, and in this shadow root, so the form still takes
   * the value once, from the host. A fill is taken as a pick, with `input`
   * and `change` from the host.
   */
  private renderAutofill(): TemplateResult | typeof nothing {
    if (this.autocomplete === '' || this.autocomplete === 'off') {
      return nothing
    }
    return html`<input
      type="date"
      aria-hidden="true"
      autocomplete=${this.autocomplete}
      name=${this.name || nothing}
      style="position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none"
      tabindex="-1"
      .value=${isDateValue(this.value) ? this.value : ''}
      ?disabled=${this.isDisabled}
      @change=${this.handleAutofill}
      @input=${this.stopInner}
    />`
  }

  private readonly handleAutofill = (event: Event): void => {
    const filled = (event.currentTarget as HTMLInputElement).value
    if (isDateValue(filled)) {
      this.requestPicked(filled)
    }
  }

  /** Whether there is a clear button on screen right now. */
  private get showsClear(): boolean {
    return this.clearable && this.value !== '' && !this.isDisabled && !this.readOnly
  }

  /**
   * Empties the field, through `requestValue` so a consumer who owns the
   * value decides, then says `change` and `helix-clear` and puts focus back
   * in the field, the button having gone.
   */
  private readonly handleClear = (): void => {
    if (this.value !== '' && this.requestValue('')) {
      this.announceChange()
      this.dispatchEvent(new HelixClearEvent())
    }
    void this.updateComplete.then(() => this.returnFocus())
  }

  /** The cross on the clear button, behind a seam a tier can move. */
  protected renderClearIcon(): TemplateResult {
    return html`<slot name="clear-icon">${drawIcon(x)}</slot>`
  }

  /** The line of text the dates are typed into, where the field shows no segments. */
  private renderControl(): TemplateResult {
    return html`<input
      part="control"
      id=${this.controlId}
      type="text"
      .value=${this.display}
      name=${this.name || nothing}
      placeholder=${
        this.mode === 'multiple' && dates(this.value).length > 0
          ? nothing
          : this.placeholder || nothing
      }
      role="combobox"
      aria-controls="surface"
      aria-expanded=${this.open ? 'true' : 'false'}
      aria-haspopup="dialog"
      autocomplete=${this.autocomplete || nothing}
      inputmode="numeric"
      aria-describedby=${this.describedBy ?? nothing}
      aria-invalid=${this.invalidity ?? nothing}
      ?disabled=${this.isDisabled}
      ?readonly=${this.readOnly}
      ?required=${this.required && !(this.mode === 'multiple' && this.value !== '')}
      aria-required=${this.required && this.mode === 'multiple' ? 'true' : nothing}
      @blur=${this.handleBlur}
      @change=${this.handleTextCommit}
      @focus=${this.handleFocus}
      @input=${this.handleInput}
      @keydown=${this.handleDraftKey}
      @keypress=${this.handleKeypress}
    />`
  }

  /**
   * A press on the field's own box, beside the text, puts focus in the text,
   * as a press on a native field's padding does. Without it a field drawn
   * narrower than its box, as a field sized to its value is, took no focus
   * from most of its box.
   */
  private readonly handleFieldPress = (event: MouseEvent): void => {
    const control = this.partNamed('control')
    if (event.composedPath()[0] !== event.currentTarget || !control || this.disabled) {
      return
    }
    event.preventDefault()
    control.focus()
  }

  protected override render(): TemplateResult {
    return html`${this.renderLabel()}
      <div part="field" @keydown=${this.handleKeydown} @mousedown=${this.handleFieldPress}>
        <slot name="start"></slot>
        ${
          this.mode === 'multiple'
            ? this.renderTokenRow(
                repeat(
                  this.shownDates,
                  (date) => date,
                  (date) => this.renderTag(date),
                ),
                this.restCount,
              )
            : nothing
        }
        ${this.segmentsShown ? html`${this.renderSegments()}${this.renderAutofill()}` : this.renderControl()}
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
        }
        <button
          part="trigger"
          type="button"
          aria-controls="surface"
          aria-disabled=${this.readOnly ? 'true' : nothing}
          aria-expanded=${this.open ? 'true' : 'false'}
          aria-haspopup="dialog"
          aria-label=${this.triggerLabel}
          ?disabled=${this.isDisabled}
          @click=${this.handleTriggerClick}
        >
          ${this.renderTrigger()}
        </button>
      </div>

      ${
        /* A dialog, which is what the trigger's `aria-haspopup` promised: the
           surface had no role, so the promise named something that was not
           there. Named by the trigger's words, which say what it is for. */
        ''
      }
      <div
        part="surface"
        id="surface"
        role="dialog"
        aria-label=${this.triggerLabel}
        popover="manual"
        ?hidden=${!this.open}
      >
        <slot name="panel-header"></slot>
        ${this.renderPicker()}
        <slot name="panel-footer"></slot>
      </div>
      ${this.renderHint()}${this.renderFeedback()}`
  }

  /* Date Picker holds this pair identically and Time Input holds it over a
     different conversion. Why all four write it out rather than sharing a
     mixin is argued once, on `value-as.ts`. */
  /**
   * The value as a `Date`, at midnight UTC, or `null` while there is no date.
   *
   * The platform's own pair on `<input type="date">`, and this control holds the
   * same `YYYY-MM-DD` string, so a consumer moving from one to the other reads
   * the same two properties. UTC because the platform chose UTC: a date that is
   * the same date everywhere must not become a different one by crossing a
   * timezone, and midnight local would do exactly that for anybody west of
   * Greenwich.
   *
   * `null` while the value is half typed, which is most of the keystrokes a
   * reader makes in one of these.
   */
  get valueAsDate(): Date | null {
    return asDate(this.value)
  }

  set valueAsDate(date: Date | null) {
    this.value = fromDate(date)
  }

  /** The value as milliseconds since the epoch, or `NaN` while there is no date. */
  get valueAsNumber(): number {
    return asDate(this.value)?.getTime() ?? Number.NaN
  }

  set valueAsNumber(ms: number) {
    this.value = Number.isNaN(ms) ? '' : fromDate(new Date(ms))
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-date-input': HelixHeadlessDateInput
  }
}
