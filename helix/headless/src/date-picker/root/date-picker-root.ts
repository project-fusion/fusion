import {
  addDays,
  addMonths,
  valueAsDate as asDate,
  barredBy,
  type CalendarView,
  calendarLocale,
  customElement,
  type DateCalendar,
  formatWords,
  dateAsValue as fromDate,
  HelixBeforeNavigateEvent,
  HelixFormElement,
  HelixNavigateEvent,
  handedLocale,
  hostAria,
  inlineStep,
  internalsOf,
  labelsOf,
  commaList as list,
  MIRROR_RULE,
  MixinControllerValue,
  MixinPickerFeedback,
  type MonthCalendar,
  type MonthSystem,
  monthOut,
  monthSystem,
  numberConverter,
  type PickerFailure,
  periodCells,
  periodKey,
  reportValues,
  requestChange,
  SPOKEN_RULE,
  todayIn,
  weekendOf,
  weekStartOf,
  words,
  wordsLocale,
  YEARS_SHOWN,
  yearOut,
  yearPageOf,
} from '@fusion.dev/helix-core'
import { caretLeft, caretRight } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'

/**
 * The date the bad-input message names, its day past twelve so no order of day
 * and month misreads it.
 */
const EXAMPLE = '2026-08-24'

/** Keys the grid answers to, per the APG date grid. */
const KEYS = new Set([
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'End',
  'Enter',
  'Home',
  'PageDown',
  'PageUp',
  ' ',
])

/**
 * The first of a month at midnight UTC, with the year as written: year 1 is
 * year 1, where `Date.UTC` reads it as 1901.
 */
const firstOf = (year: number, month: number): Date =>
  addMonths(asDate('2000-01-01') as Date, (year - 2000) * 12 + month)

/**
 * The format of the names over the day columns: the short name, or the narrow
 * one in a language whose short names are longer than four characters.
 *
 * A column is a day wide, and the short name is the one a reader expects
 * where it fits. In Arabic, Persian, Hebrew, Thai, Polish, and Vietnamese it
 * does not: "أربعاء" and "niedz." ran past their 40 pixel columns into the
 * next. The narrow names fit any column, and each header still says the long
 * name to a reader.
 */
const columnHeads = (
  utc: (options: Intl.DateTimeFormatOptions) => Intl.DateTimeFormat,
): Intl.DateTimeFormat => {
  const short = utc({ weekday: 'short' })
  const long = Array.from({ length: 7 }, (_, day) => short.format(Date.UTC(2026, 0, 4 + day))).some(
    (name) => [...name].length > 4,
  )
  return long ? utc({ weekday: 'narrow' }) : short
}

/**
 * @summary A month calendar for choosing one or more dates.
 *
 * @description
 * A grid of days that follows the APG date grid pattern:
 *
 * - The grid is one tab stop. Only the focused cell is in the tab sequence.
 * - Arrow keys move by day and by week.
 * - `PageUp` and `PageDown` move by month.
 * - `Home` and `End` move to the start and end of the week.
 *
 * **The months are the ones `calendar` counts**: the Gregorian months for the
 * locale's own calendar where its months are the Gregorian months, as `th-TH`
 * writes 2569 for 2026, and `gregory` where they are not, as for `fa-IR`
 * with no `calendar`. Name a calendar with months of its own, such as
 * `persian`, and every view counts its days, months, and years from `Intl`.
 *
 * `mode` sets how many dates are held. Unset holds one, `range` holds two and
 * marks the dates between them, and `multiple` toggles each date. All three
 * read and write the same comma-separated `value`. With a `mode`, the grid
 * carries `aria-multiselectable`. While a range holds one end, the grid draws
 * the range to the day under the pointer or the focus, marking those cells
 * `data-range-preview`.
 *
 * The chosen date, range, or count of dates is the grid's description, in a
 * region screen readers announce when it changes, as React Aria's calendars
 * do. `selection-label` words it.
 *
 * `max-view` makes the heading a button that steps back to the months of the
 * year, and with `year` to a page of years, as Zag's date picker does. The
 * arrows, Home, End and the page keys move there, Enter or a press chooses, and
 * Escape goes back to the days.
 *
 * `isDateUnavailable` and `dayContent` are properties for a script: a rule
 * that bars dates, and what each day shows in place of its number.
 *
 * The month heading is a live region, so a screen reader hears the new month
 * when Previous or Next is pressed. Neither moves past `min` or `max`: at a
 * bound the control keeps focus and carries `aria-disabled="true"`, and the
 * keys stop there too. A value outside the bounds, on a barred day, or off
 * `step` reports `rangeUnderflow`, `rangeOverflow`, `badInput` or
 * `stepMismatch`, so a form does not submit it. A range set from a script
 * whose end is before its start reports `rangeUnderflow` as well.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases Calendar, Date grid, Month view
 * @use A date or a range chosen on a calendar that stays open on the page.
 * @instead date-input - A date in a form field, typed or picked from a calendar that opens.
 * @instead time-picker - A time of day, chosen from a list.
 * @instead heatmap - Activity drawn day by day, such as contributions.
 * @anatomy previous
 * @anatomy heading
 * @anatomy next
 * @anatomy weekday
 * @anatomy day
 * @practice {limits} Write `value`, `min`, and `max` as `YYYY-MM-DD` strings. - Every calculation is in UTC, since a local-time `Date` shifts across a time zone or daylight-saving boundary.
 * @practice {controlled-month} Set `month` to choose the month on show apart from `value`. - Paging selects nothing, and an unset `month` follows the first chosen date, then the current month.
 * @documentation https://fusion.dev/design/components/date-picker
 *
 * @slot footer - Content under the calendar, such as buttons for today or a common range.
 * @slot header - Content above the calendar, such as a note on what the date is for.
 * @slot next-icon - The glyph on the control that moves forward a month, usually a caret.
 * @slot previous-icon - The glyph on the control that moves back a month, usually a caret.
 *
 * @event {Event} change - Fired after the value changes.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before the dates change, and cancelable.
 * @event {HelixBeforeNavigateEvent} helix-before-navigate - Fired before the month on show changes, and cancelable.
 * @event {HelixNavigateEvent} helix-navigate - Fired after the month on show changes, with the month now on show in `detail.value`, which `month` also holds.
 * @event {Event} input - Fired after the value changes.
 *
 * @csspart cell - One column of a week row. A range is painted on the cells.
 * @csspart cell-range-end - The cell of a range's last day, beside `cell`, or of the day a waiting range is drawn to.
 * @csspart cell-range-middle - A cell between a range's ends, beside `cell`.
 * @csspart cell-range-start - The cell of a range's first day, beside `cell`.
 * @csspart day - The shape inside a cell. A single chosen date is painted on it.
 * @csspart day-disabled - A day that cannot be chosen, beside `day`.
 * @csspart day-outside - A day from a neighboring month, filling the grid out, beside `day`.
 * @csspart day-selected - The chosen day, or either end of a chosen range, beside `day`.
 * @csspart day-today - Today, beside `day`.
 * @csspart day-weekend - A day of the weekend where the calendar's language is spoken, beside `day`: Saturday and Sunday in `en-US`, Friday and Saturday in `ar-EG`.
 * @csspart feedback - The message under the calendar, while `feedback` is set.
 * @csspart grid - The grid of days.
 * @csspart header - The month name and its controls.
 * @csspart heading - The month and year being shown.
 * @csspart heading-button - The heading as a button that shows the months or the years, where `max-view` is set.
 * @csspart month - One month, its header and its grid.
 * @csspart months - The run of months.
 * @csspart next - The control that moves to the next month.
 * @csspart next-mark - The glyph on the next month control, where none is slotted.
 * @csspart period - One month in the months view, or one year in the years view.
 * @csspart period-current - This month or this year, beside `period`.
 * @csspart period-disabled - A month or a year wholly outside `min` and `max`, beside `period`.
 * @csspart period-row - One row of three months or years.
 * @csspart period-selected - The month or the year on show, beside `period`.
 * @csspart periods - The grid of months or years.
 * @csspart previous - The control that moves to the previous month.
 * @csspart previous-mark - The glyph on the previous month control, where none is slotted.
 * @csspart selection - The chosen date or range in words, which screen readers hear when it changes. Drawn for screen readers only.
 * @csspart week - One row of days.
 * @csspart weekday - A column header naming a day of the week. It shows the short name, or the narrow one where short names are long, and says the full one.
 *
 * @cssproperty --date-picker-column-count - How many month columns are drawn, capped at two. `--date-picker-columns` overrides it.
 *
 * @cssstate blank - While no date is chosen.
 * @cssstate invalid - While `invalid` is set, `feedback` says what is wrong, the picker holds a date outside `min` and `max` or one it bars, or it is `required`, holds no date, and the reader has answered once or a form has refused it.
 * @cssstate month-view - While the months of a year are shown, where `max-view` is set.
 * @cssstate range-pending - While a `range` holds its first end and waits for the second.
 * @cssstate year-view - While a page of years is shown, where `max-view` is `year`.
 */
@customElement('helix-headless-date-picker')
export class HelixHeadlessDatePicker extends MixinPickerFeedback(
  MixinControllerValue(HelixFormElement),
) {
  protected static override markRules = [SPOKEN_RULE, MIRROR_RULE]

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-date-picker': { nextLabel: 'Nächster Monat' } })`.
   */
  static words = 'helix-date-picker'

  /**
   * The validation message for a value that is not a date.
   *
   * **Every sentence a control raises in the browser's bubble is a property**,
   * named for the validity flag it reports, so a form in another language
   * speaks it. Unset is the sentence registered for the page's language, then
   * the English. `{example}` is a date written as the calendar names one,
   * `August 24, 2026` in `en-US` and `24. August 2026` in `de-DE`, and `{mode}`
   * is `single`, `range` or `multiple`, so each can have its own sentence.
   *
   * **The default names a date in words.** It said "Enter a date as
   * YYYY-MM-DD.", and a pattern token is words for a developer.
   */
  @words
  @property({ attribute: 'bad-input-message' })
  badInputMessage =
    '{mode, select, single {Enter a date such as {example}.} other {Enter dates such as {example}, separated by commas.}}'

  /**
   * The calendar the heading, the days, and the months are written in.
   *
   * `gregory`, `buddhist`, `japanese`, `roc`, and `iso8601` are the five
   * whose months are the Gregorian months. Absent is the locale's own where
   * it is one of the five, such as `buddhist` for `th-TH` or `japanese` for
   * `ja-JP-u-ca-japanese`, and `gregory` for every other, such as `persian`
   * for `fa-IR`.
   *
   * `persian`, `hebrew`, `islamic`, `islamic-umalqura`, `islamic-civil`,
   * `islamic-tbla`, `islamic-rgsa`, `ethiopic`, `ethioaa`, `coptic`,
   * `indian`, `chinese`, and `dangi` draw a calendar with months of its own,
   * as React Aria's calendars do: each grid is one of that calendar's months,
   * the Hebrew and Chinese leap months and Ethiopia's five-day thirteenth
   * month included, and Previous, Next and the page keys move by those
   * months. With `max-view`, the months view shows that calendar's year, of
   * twelve or thirteen months, and the years view its years. `month` and
   * `helix-before-navigate` then name a month by its first day, `YYYY-MM-DD`. The
   * value is `YYYY-MM-DD` in every calendar.
   */
  @property()
  calendar?: DateCalendar | MonthCalendar

  /**
   * What each day shows, in place of its number: a function given the date as
   * `YYYY-MM-DD` that returns text, an element or a Lit template.
   *
   * For a price or a dot under the number, as React Aria's `CalendarCell`
   * takes children. The cell is still named by its whole date, so what you
   * draw here is for the eye; say anything a reader must hear in the date's
   * description elsewhere. Return the day's number with it where it should
   * still show. A property only, there being no way to write a function in
   * markup.
   */
  @property({ attribute: false })
  dayContent?: ((date: string) => unknown) | undefined

  /**
   * The month to open on when `month` is not set.
   */
  @property({ attribute: 'default-month' })
  defaultMonth = ''

  /**
   * Dates that cannot be chosen, as `YYYY-MM-DD`, separated by commas or
   * spaces.
   */
  @property({ attribute: 'disable-dates' })
  disableDates = ''

  /**
   * Days of the week that cannot be chosen, `0` for Sunday to `6` for
   * Saturday, separated by commas or spaces.
   */
  @property({ attribute: 'disable-days' })
  disableDays = ''

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Date Picker'

  /**
   * First column of the week, `0` for Sunday through `6` for Saturday.
   *
   * Absent follows `locale`, where the engine knows the week of that language
   * (Firefox does not), and is Sunday otherwise.
   */
  @property({
    attribute: 'first-day-of-week',
    converter: numberConverter('first-day-of-week', undefined),
  })
  firstDayOfWeek?: number

  /**
   * A rule for which dates cannot be chosen: a function given the date as
   * `YYYY-MM-DD` that returns `true` to bar it.
   *
   * For what a list cannot say, such as the second Tuesday of each month or
   * the days a server has fully booked. It bars a date as `disable-dates`
   * does, in the grid and in validation. A property only, as React Aria's
   * `isDateUnavailable` is a prop.
   */
  @property({ attribute: false })
  isDateUnavailable?: ((date: string) => boolean) | undefined

  /**
   * Accessible name for the grid.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * Locale for month and day names, and the day a week starts on.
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
   * Latest selectable date, as `YYYY-MM-DD`.
   */
  @property()
  max = ''

  /**
   * How far the heading lets a reader step back from the days: `month` to a
   * year's months, or `year` to a page of years and then its months.
   *
   * Absent, the heading is text and the calendar moves a month at a time. Set,
   * the heading is a button that shows the months, and from there the years,
   * so a birth date forty years back is three presses rather than four hundred
   * and eighty. Choosing a year shows its months, and choosing a month shows
   * its days.
   */
  @property({ attribute: 'max-view' })
  maxView?: 'month' | 'year'

  /**
   * Earliest selectable date, as `YYYY-MM-DD`.
   */
  @property()
  min = ''

  /**
   * How many dates can be held at once.
   */
  @property({ reflect: true })
  mode?: 'range' | 'multiple'

  /** The month on show, whoever set it, and `undefined` until somebody has. */
  private monthState: string | undefined = undefined

  /** Whether the month on show is one the reader paged to, which `showChosen` forgets. */
  private browsed = false

  /**
   * The month shown, as `YYYY-MM`, or as its first day, `YYYY-MM-DD`, under a
   * `calendar` with months of its own. When it is not set, it follows
   * `value`, then the current month.
   *
   * Separate from `value` on purpose, so paging selects nothing and a consumer
   * can drive the view. Reading gives the month on show; writing sets it, and
   * `default-month` seeds one the calendar keeps until somebody does.
   */
  @property()
  get month(): string {
    /* What is on show, which is what the tag says it gives.
     *
     * `show()` compares the requested month against this before moving, so a
     * getter returning `''` while a month is on display leaves that guard dead:
     * the first arrow key writes `monthState` and from then on the grid stops
     * following `value`. */
    return this.monthState ?? (this.defaultMonth || this.system.key(this.derivedMonth))
  }

  set month(next: string) {
    const previous = this.month
    this.browsed = false
    this.monthState = next
    this.requestUpdate('month', previous)
  }

  /**
   * How many months to show, side by side.
   */
  @property({ converter: numberConverter('months', 1) })
  months = 1

  /**
   * The name of the heading where it shows the months, with `{heading}`
   * filled in as the month on show.
   */
  @words
  @property({ attribute: 'month-view-label' })
  monthViewLabel = '{heading}. Choose a month'

  /**
   * Accessible name for the control that pages forward.
   */
  @words
  @property({ attribute: 'next-label' })
  nextLabel = 'Next month'

  /**
   * Accessible name for the control that moves forward a year, in the months.
   */
  @words
  @property({ attribute: 'next-year-label' })
  nextYearLabel = 'Next year'

  /**
   * Accessible name for the control that moves forward a page, in the years.
   */
  @words
  @property({ attribute: 'next-years-label' })
  nextYearsLabel = 'Later years'

  /**
   * Accessible name for the control that pages back.
   *
   * A property because a calendar rendering its own month names from `locale`
   * would otherwise still announce its controls in English. `attribute:`
   * spelled out, since Lit lowercases a camelCase name rather than dash-casing
   * it.
   */
  @words
  @property({ attribute: 'previous-label' })
  previousLabel = 'Previous month'

  /**
   * Accessible name for the control that moves back a year, in the months.
   */
  @words
  @property({ attribute: 'previous-year-label' })
  previousYearLabel = 'Previous year'

  /**
   * Accessible name for the control that moves back a page, in the years.
   */
  @words
  @property({ attribute: 'previous-years-label' })
  previousYearsLabel = 'Earlier years'

  /**
   * The validation message for a range that ends before it starts. `{start}`
   * is replaced with the start, written as a date in `locale`.
   */
  @words
  @property({ attribute: 'range-order-message' })
  rangeOrderMessage = 'Choose an end on or after {start}.'

  /**
   * The validation message for a date after `max`. `{max}` is replaced with
   * `max`, written as a date in `locale`.
   */
  @words
  @property({ attribute: 'range-overflow-message' })
  rangeOverflowMessage = 'Choose a date on or before {max}.'

  /**
   * The date the grid's tab stop is on.
   *
   * Absent until the grid is used.
   */
  @state()
  private focused = ''

  /** The selected dates, in order. */
  private get selected(): string[] {
    return list(this.value)
  }

  /** The days of the weekend, `0` for Sunday: the locale's, or Saturday and Sunday where none is named. */
  private get weekend(): number[] {
    return handedLocale(this) === '' ? [0, 6] : weekendOf(this.language)
  }

  /** The day the week starts on: `firstDayOfWeek`, or the locale's. */
  private get weekStart(): number {
    if (this.firstDayOfWeek !== undefined && Number.isFinite(this.firstDayOfWeek)) {
      return ((Math.floor(this.firstDayOfWeek) % 7) + 7) % 7
    }
    /* Sunday where nothing names a locale, as it always was. */
    return handedLocale(this) === '' ? 0 : weekStartOf(this.language)
  }

  /**
   * Whether the last date the reader moved to is this picker's own doing.
   *
   * A value that moves from outside, typed into Date Input or set by a script,
   * takes the tab stop to the selected day, as the APG date picker does. A
   * value this grid chose leaves it where the reader pressed, which in a range
   * is the end they just picked.
   */
  private choosing = false

  /** The range's ends, when there are two and the mode asks for them. */
  private get range(): [string, string] | null {
    const dates = this.selected
    if (this.mode !== 'range' || dates.length < 2) {
      return null
    }
    const [first, second] = [dates[0] as string, dates[1] as string]
    return first <= second ? [first, second] : [second, first]
  }

  /**
   * The day a reader points at or moves to while a range holds one end, which
   * the grid draws the range to before it is chosen.
   */
  @state()
  private previewed = ''

  /** Whether a range holds its first end and waits for the second. */
  private get pending(): boolean {
    return this.mode === 'range' && this.selected.length === 1
  }

  /**
   * The range the grid draws: the chosen one, or, while one end waits for
   * the other, the run to the day under the pointer or the focus.
   */
  private get drawnRange(): { ends: [string, string]; preview: boolean } | null {
    const range = this.range
    if (range) {
      return { ends: range, preview: false }
    }
    const end = this.previewed || this.focused
    const start = this.selected[0]
    if (
      !this.pending ||
      start === undefined ||
      end === '' ||
      end === start ||
      asDate(end) === null
    ) {
      return null
    }
    return { ends: start <= end ? [start, end] : [end, start], preview: true }
  }

  /** Draws a waiting range to the day the pointer is on. */
  private preview(iso: string): void {
    if (this.pending && iso !== this.previewed) {
      this.previewed = iso
    }
  }

  private readonly handleGridLeave = (): void => {
    this.previewed = ''
  }

  private isSelected(iso: string): boolean {
    const range = this.range
    if (range) {
      return iso >= range[0] && iso <= range[1]
    }
    return this.selected.includes(iso)
  }

  /**
   * When the first month on show begins, as a time, for a tier above that
   * moves between two months: it changes only as the calendar pages.
   */
  protected get shownTime(): number {
    return this.shown.getTime()
  }

  /** The month being shown, resolved from `month`, then `value`, then today. */
  private get shown(): Date {
    const explicit = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(this.monthState ?? this.defaultMonth)
    if (explicit) {
      const first = firstOf(Number(explicit[1]), Number(explicit[2]) - 1)
      return this.system.start(explicit[3] ? addDays(first, Number(explicit[3]) - 1) : first)
    }
    return this.derivedMonth
  }

  /**
   * The months the calendar pages through: its own under a `calendar` with
   * months of its own, and the Gregorian months otherwise.
   */
  private get system(): MonthSystem {
    return monthSystem(this.calendar)
  }

  /**
   * The first month on show when the reader last chose a date, kept until the
   * value moves from outside or the calendar opens again.
   *
   * With nothing declaring a month, the view follows the value, so with two
   * months a press in the second made it the first and moved every day out from
   * under the pointer.
   */
  @state()
  private held: Date | undefined = undefined

  /** Whether a date is in one of the months shown. */
  private shows(date: Date): boolean {
    const end = this.system.start(this.system.add(this.shown, this.monthCount))
    return date >= this.shown && date < end
  }

  /**
   * The month to open on when nothing has declared one.
   *
   * Split out from `shown` so `month` can report what is on display without the
   * two calling each other: `month` reading `shown` and `shown` reading `month`
   * is a stack overflow.
   */
  private get derivedMonth(): Date {
    /* Today as the reader's calendar has it, not as UTC does: at 8 PM on
       October 31 in Los Angeles it is November in UTC, and a calendar with no
       value opened on a month with no today in it. */
    if (this.held) {
      return this.held
    }
    const from = asDate(this.selected[0] ?? '') ?? asDate(todayIn(this.timeZone)) ?? new Date()
    return this.system.start(from)
  }

  /**
   * The date the tab stop sits on, which is where the arrows move from.
   *
   * It has to be a date in a month on show, the second as well as the first
   * where there are two, so the month is compared with its year. Comparing the
   * month alone puts the stop on the same date a year away, which is rendered
   * nowhere, and the grid is left with no tab stop at all and no way into it
   * from the keyboard.
   *
   * Each candidate is tested in turn rather than the first one winning
   * outright. Where the last date focused is in some other month, the selected
   * date still holds the stop, then today, as the APG date picker and React
   * Aria's calendar put it, and only with none of them in view does it fall
   * to the first of the month. Measured before today was a candidate: a
   * calendar with no value opened on October 5 with its stop on "Thursday,
   * October 1".
   *
   * Today counts only where it can be chosen, and the fallback is the first
   * day on show that can, so a reader tabbing in lands on a date they can
   * pick. Measured before: with `min="2026-03-03"`, the stop sat on "Sunday,
   * March 1, 2026", unavailable. A month with nothing to choose keeps its
   * first day, so the grid still has a way in.
   */
  private get anchor(): Date {
    const shown = this.shown
    const today = asDate(todayIn(this.timeZone))
    for (const candidate of [
      asDate(this.focused),
      asDate(this.selected[0] ?? ''),
      today && !this.barred(today) ? today : null,
    ]) {
      if (candidate && this.shows(candidate)) {
        return candidate
      }
    }
    for (let day = shown; this.shows(day); day = addDays(day, 1)) {
      if (!this.barred(day)) {
        return day
      }
    }
    return shown
  }

  /** Six weeks of dates, so a grid does not change height between months. */
  private weeksOf(month: Date): Date[][] {
    const offset = (month.getUTCDay() - this.weekStart + 7) % 7
    const start = addDays(month, -offset)
    return Array.from({ length: 6 }, (_, week) =>
      Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)),
    )
  }

  /**
   * Whether a date is barred, by bound, by weekday, or by name.
   *
   * `barred`, not `disabled`: `HelixFormElement.disabled` is a boolean about the
   * whole control, and a method and a flag cannot share a name. "Disabled" on a
   * control means one thing everywhere else in the library, so the method is the
   * one that moves.
   */
  private barred(date: Date): boolean {
    const iso = fromDate(date)
    if (this.min !== '' && iso < this.min) {
      return true
    }
    if (this.max !== '' && iso > this.max) {
      return true
    }
    return barredBy(date, this) !== null
  }

  /** Pulls a date inside `min` and `max`, so the keys stop at the bounds. */
  private clamp(date: Date): Date {
    const iso = fromDate(date)
    const min = asDate(this.min)
    const max = asDate(this.max)
    if (min && iso < this.min) {
      return min
    }
    if (max && iso > this.max) {
      return max
    }
    return date
  }

  /** Whether the month before the first one shown is wholly before `min`. */
  private get atStart(): boolean {
    /* The last day before the first month shown is before `min`, which is
       the month before wholly before it in any calendar. */
    return asDate(this.min) !== null && fromDate(addDays(this.shown, -1)) < this.min
  }

  /** Whether the month after the last one shown is wholly after `max`. */
  private get atEnd(): boolean {
    return (
      asDate(this.max) !== null &&
      fromDate(this.system.start(this.system.add(this.shown, this.monthCount))) > this.max
    )
  }

  /**
   * Shows the month before or after the months shown, unless it is wholly
   * outside `min` or `max`.
   *
   * **Previous and Next say that end with `aria-disabled` and stay
   * focusable**, as Lightbox's controls do at the ends of a set. `disabled`
   * dropped focus to the page's body the moment a reader paged into the last
   * month.
   */
  private pageMonth(direction: -1 | 1): void {
    if (direction < 0 ? this.atStart : this.atEnd) {
      return
    }
    this.show(this.system.add(this.shown, direction))
  }

  /**
   * Moves the view, asking first and saying so once it has moved.
   *
   * `helix-before-navigate` and not `helix-before-change`: paging chooses
   * nothing, and a consumer driving the view has to hear that it moved without
   * being told the answer did. Refusing the event is how they take the
   * decision, and nothing moves. `helix-navigate` follows with the month now on
   * show.
   */
  private show(date: Date): void {
    if (this.isDisabled) {
      return
    }
    const next = this.system.key(date)
    if (next === this.month) {
      return
    }
    requestChange({
      apply: (month) => {
        const previous = this.month
        this.browsed = true
        this.monthState = month
        this.requestUpdate('month', previous)
        this.dispatchEvent(new HelixNavigateEvent({ value: month }))
      },
      event: (month) => new HelixBeforeNavigateEvent({ value: month }),
      host: this,
      next,
    })
  }

  private moveTo(wanted: Date): void {
    const date = this.clamp(wanted)
    this.focused = fromDate(date)
    this.previewed = ''
    /* A date already on show moves the stop alone. Past the last month, the
       view moves on until that month is the last, as it does one at a time. */
    if (!this.shows(date)) {
      this.show(date < this.shown ? date : this.system.add(date, 1 - this.monthCount))
    }
    this.updateComplete.then(() => {
      /* Date Input calls this as its panel opens, before the panel is placed. */
      this.renderRoot
        .querySelector<HTMLElement>('[part~="cell"][tabindex="0"]')
        ?.focus({ preventScroll: true })
    })
  }

  /**
   * Adds a date to the selection, as the mode allows.
   *
   * `range` starts over once it holds two, so a third click begins a new range
   * rather than extending or replacing an end at random. `multiple` toggles, so
   * clicking a chosen date takes it out.
   */
  private select(date: Date): void {
    /* Refused at the source rather than at each cell, so every path in is
       covered by one check. `isDisabled`, so a disabled fieldset counts. */
    if (this.isDisabled) {
      return
    }
    if (this.barred(date)) {
      return
    }
    const iso = fromDate(date)
    const held = this.selected

    let next: string[]
    if (this.mode === 'range') {
      next = held.length === 1 ? [...held, iso].sort() : [iso]
    } else if (this.mode === 'multiple') {
      next = held.includes(iso) ? held.filter((entry) => entry !== iso) : [...held, iso].sort()
    } else {
      next = [iso]
    }

    /* Focus moves whatever happens, because the reader pressed there and the
       roving tab stop is about where they are rather than about what is
       chosen. The selection is the part that can be refused. */
    this.focused = iso
    this.previewed = ''

    /* Announced before it is written, so a listener calling `preventDefault()`
       refuses a date that has not been chosen yet. `requestChange` is the one
       path every stateful change in the library goes through. */
    this.choosing = true
    this.held = this.shown
    this.requestValue(next.join(','))
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (this.view !== 'day') {
      this.handlePeriodKeydown(event)
      return
    }
    if (!KEYS.has(event.key) || this.isDisabled) {
      return
    }
    /* Grid keys, from the grid.
     *
     * The listener is on the host, which holds the previous and next buttons as
     * well, so without this check Enter and Space pressed on one of those read
     * as "choose the focused day" and are then `preventDefault()`ed: the
     * button's own activation is canceled and the month never moves. */
    const path = event.composedPath()
    const grids = [...this.renderRoot.querySelectorAll('[part~="grid"]')]
    if (!grids.some((grid) => path.includes(grid))) {
      return
    }
    const from = this.anchor
    /* A day along the week, which runs from the right on a right-to-left page:
       the left arrow there is tomorrow, the day it points at. */
    const along = inlineStep(this, event.key)

    if (event.key === 'Enter' || event.key === ' ') {
      if (!event.repeat) {
        this.select(from)
      }
    } else if (along !== 0) {
      this.moveTo(addDays(from, along))
    } else if (event.key === 'ArrowUp') {
      this.moveTo(addDays(from, -7))
    } else if (event.key === 'ArrowDown') {
      this.moveTo(addDays(from, 7))
    } else if (event.key === 'Home') {
      this.moveTo(addDays(from, -((from.getUTCDay() - this.weekStart + 7) % 7)))
    } else if (event.key === 'End') {
      this.moveTo(addDays(from, 6 - ((from.getUTCDay() - this.weekStart + 7) % 7)))
    } else {
      /* Shift pages by a year, to the month of the same name: twelve months
         in the Gregorian calendar, and in a Hebrew leap year thirteen. */
      const step = event.key === 'PageUp' ? -1 : 1
      this.moveTo(event.shiftKey ? this.system.addYears(from, step) : this.system.add(from, step))
    }

    event.preventDefault()
  }

  /**
   * The year the months view shows, and the year the years view is on.
   *
   * Its own state rather than `month`, because looking through the months of
   * another year chooses nothing and moves nothing on show: the month changes,
   * and `helix-before-navigate` is sent, only once a month is chosen.
   */
  @state()
  private pageYear: number | undefined = undefined

  /**
   * Where the tab stop is among the months, as their index, or among the
   * years, as the year.
   */
  @state()
  private periodFocus: number | undefined = undefined

  /** The year on show in the months and the years. */
  private get periodYear(): number {
    return this.pageYear ?? this.system.parts(this.shown).year
  }

  /** The index or the year the tab stop sits on in the months or the years. */
  private get periodStop(): number {
    if (this.view === 'year') {
      return this.periodFocus ?? this.periodYear
    }
    /* Kept inside the year on show, which in a calendar with leap months may
       be a month shorter than the year the stop came from. */
    const index = this.periodFocus ?? this.system.parts(this.shown).month - 1
    return Math.min(index, this.system.months(this.periodYear) - 1)
  }

  /** Whether a month, as its first day, lies wholly outside `min` and `max`. */
  private monthOut(first: Date): boolean {
    return monthOut(first, this.min, this.max, this.system)
  }

  /** Whether a year lies wholly outside `min` and `max`. */
  private yearOut(year: number): boolean {
    return yearOut(year, this.min, this.max, this.system)
  }

  /** Changes the view, and takes focus to its tab stop once it has drawn. */
  private zoom(view: CalendarView): void {
    this.view = view
    void this.updateComplete.then(() => this.focus())
  }

  /**
   * The heading's press: from the days to the months, and from the months to
   * the years where `max-view` allows.
   */
  private readonly handleHeading = (): void => {
    if (this.isDisabled) {
      return
    }
    if (this.view === 'day') {
      const { month, year } = this.system.parts(this.shown)
      this.pageYear = year
      this.periodFocus = month - 1
      this.zoom('month')
    } else if (this.view === 'month' && this.maxView === 'year') {
      this.periodFocus = this.periodYear
      this.zoom('year')
    }
  }

  /**
   * Takes a month or a year: a year shows its months, and a month shows its
   * days, moving the calendar there with `helix-before-navigate` first.
   */
  private choosePeriod(at: number): void {
    if (this.isDisabled) {
      return
    }
    if (this.view === 'year') {
      if (this.yearOut(at)) {
        return
      }
      this.pageYear = at
      /* The month in view, in the year chosen, as React Aria keeps it: a reader
         moving from August 2026 to 2030 is looking for August. Where `min` or
         `max` leaves that month out, the nearest month the year has. */
      const month = this.system.parts(this.shown).month - 1
      const open = Array.from({ length: this.system.months(at) }, (_, index) => index).filter(
        (index) => !this.monthOut(this.system.from(at, index + 1, 1)),
      )
      this.periodFocus = open.includes(month)
        ? month
        : ([...open].sort((left, right) => Math.abs(left - month) - Math.abs(right - month))[0] ??
          month)
      this.zoom('month')
      return
    }
    const first = this.system.from(this.periodYear, at + 1, 1)
    if (this.monthOut(first)) {
      return
    }
    this.show(first)
    /* A refused move leaves the months up, the month on show being where it
       was; the reader is still choosing. */
    if (this.month !== this.system.key(first)) {
      return
    }
    this.pageYear = undefined
    this.periodFocus = undefined
    this.focused = ''
    this.zoom('day')
  }

  /**
   * Whether the year, or the page of years, before or after the one shown lies
   * wholly outside `min` and `max`.
   */
  private lastPage(direction: number): boolean {
    const years = this.view === 'year'
    const page = years ? yearPageOf(this.periodYear) : this.periodYear
    return this.yearOut(direction < 0 ? page - 1 : years ? page + YEARS_SHOWN : page + 1)
  }

  /** Moves the months a year, or the years a page, unless it is the last. */
  private turnPage(direction: number): void {
    if (this.lastPage(direction)) {
      return
    }
    const by = this.view === 'year' ? YEARS_SHOWN : 1
    this.pageYear = this.periodYear + direction * by
    if (this.view === 'year') {
      this.periodFocus = this.periodStop + direction * by
    }
  }

  /**
   * The keys in the months and the years: the arrows, Home, End and the page
   * keys move, Enter and Space choose, and Escape goes back to the days.
   *
   * Escape is stopped here, so a Date Input around this calendar keeps its
   * panel open: a reader backing out of the years has not asked to leave.
   */
  private handlePeriodKeydown(event: KeyboardEvent): void {
    if (this.isDisabled) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.pageYear = undefined
      this.periodFocus = undefined
      this.zoom('day')
      return
    }
    const grid = this.partNamed('periods')
    if (!grid || !event.composedPath().includes(grid)) {
      return
    }
    const stop = this.periodStop
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) {
        this.choosePeriod(stop)
      }
      return
    }
    const moved = periodKey(
      this.view === 'year' ? 'year' : 'month',
      stop,
      this.periodYear,
      event.key,
      inlineStep(this, event.key),
      (year) => this.system.months(year),
    )
    if (moved === null) {
      return
    }
    event.preventDefault()
    this.periodFocus = moved.focus
    this.pageYear = moved.pageYear
    void this.updateComplete.then(() => this.focus())
  }

  /**
   * Moves focus to the grid's tab stop: the selected day, or the day last
   * moved to, or the first of the month.
   *
   * Date Input calls this when its trigger opens the calendar, which is where
   * the APG date picker dialog puts focus. The host is not focusable, so a
   * plain `focus()` on it did nothing and focus stayed on the trigger.
   */
  override focus(options?: FocusOptions): void {
    /* After a render that is on its way, such as the one `showChosen` asks
       for, so focus lands on the stop that render draws. */
    if (this.isUpdatePending) {
      void this.updateComplete.then(() => this.focus(options))
      return
    }
    this.renderRoot
      ?.querySelector<HTMLElement>('[part~="cell"][tabindex="0"], [part~="period"][tabindex="0"]')
      ?.focus(options)
  }

  /**
   * Shows the days again, on the month of the chosen date, with the tab stop
   * on that date, forgetting the month and the day the reader browsed to.
   *
   * Date Input calls it each time its panel opens, which is where the APG
   * date picker dialog puts focus. Measured before this: from August 4, two
   * presses of Page Down, Escape, and Down again opened on October 4.
   * A `month` you set stays until the reader pages away from it.
   */
  showChosen(): void {
    this.focused = ''
    this.held = undefined
    this.pageYear = undefined
    this.periodFocus = undefined
    this.view = 'day'
    if (this.browsed) {
      this.browsed = false
      const previous = this.month
      this.monthState = undefined
      this.requestUpdate('month', previous)
    }
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('keydown', this.handleKeydown)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('keydown', this.handleKeydown)
  }

  /**
   * The validation message for a date before `min`. `{min}` is replaced with
   * `min`, written as a date in `locale`.
   */
  @words
  @property({ attribute: 'range-underflow-message' })
  rangeUnderflowMessage = 'Choose a date on or after {min}.'

  /** Refuses every change while read-only. See `readOnly`. */
  override requestValue(next: string): boolean {
    if (this.readOnly) {
      return false
    }
    return super.requestValue(next)
  }

  /**
   * Blocks changes to the dates. The value is still submitted with the form.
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
   * Stops the form from submitting while no date is chosen.
   */
  @property({ reflect: true, type: Boolean })
  required = false

  /**
   * What a screen reader hears about the chosen dates: the grid's
   * description, said again whenever the dates change. `{kind}` is `date`,
   * `start` while a range holds one end, `range`, or `dates` for `multiple`.
   * `{start}` and `{end}` are dates written in `locale`, and `{count}` is how
   * many dates are chosen.
   */
  @words
  @property({ attribute: 'selection-label' })
  selectionLabel =
    '{kind, select, date {Selected date: {start}} start {Range starts {start}. Choose the day it ends.} range {Selected range: {start} to {end}} other {{count, plural, one {# date selected} other {# dates selected}}}}'

  /**
   * `selectionLabel` for the dates chosen now, or nothing while there are none.
   *
   * React Aria's calendars describe the grid by the chosen date or range and
   * announce it when it changes. Measured before this: a range of seven days
   * was seven cells with `aria-selected` in a grid that said nothing of a
   * range, and choosing its end was heard as one more selected cell.
   */
  private get selectionWords(): string {
    const dates = this.selected.map((one) => asDate(one))
    const first = dates[0]
    if (!first || dates.some((one) => one === null)) {
      return ''
    }
    const { long } = this.formats
    const range = this.range
    const kind = range
      ? 'range'
      : this.pending
        ? 'start'
        : this.mode === 'multiple'
          ? 'dates'
          : 'date'
    return formatWords(this, 'selectionLabel', {
      count: dates.length,
      end: range ? long.format(asDate(range[1]) as Date) : '',
      kind,
      start: long.format(range ? (asDate(range[0]) as Date) : first),
    })
  }

  /**
   * How far apart the selectable dates are, in days.
   *
   * `<input type="date" step>`'s own unit, counted from `min` where there is
   * one and from 1 January 1970 where there is not, which is the platform's own
   * base. A booking calendar that only takes Mondays is `step="7"` with a `min`
   * on a Monday, which `disable-dates` cannot express: it takes a list, and a
   * year of Mondays is not a list anybody writes.
   *
   * One is every date and needs no rule, which is why anything below one is
   * treated as one rather than as an error: a step of zero would block every
   * date including the one already chosen.
   */
  @property({ converter: numberConverter('step', 1, 'days') })
  step = 1

  /**
   * The validation message for a date that `step` skips.
   */
  @words
  @property({ attribute: 'step-mismatch-message' })
  stepMismatchMessage = 'Choose one of the dates the calendar offers.'

  /**
   * The time zone today is read in, such as `America/New_York`, as React
   * Aria's `today(timeZone)` reads it. Empty is the reader's own.
   *
   * Dates are plain `YYYY-MM-DD` and carry no zone, so this moves only today:
   * the day marked `aria-current` and `day-today`, and the month a picker
   * with no value opens on. A desk in Tokyo booking for an office in New York
   * sets `America/New_York`, and today is the office's.
   */
  @property({ attribute: 'time-zone' })
  timeZone = ''

  /**
   * The validation message for a date that `disable-dates` or `disable-days`
   * bars.
   */
  @words
  @property({ attribute: 'unavailable-message' })
  unavailableMessage = 'Choose a date that is available.'

  /**
   * The validation message for a required date picker with no date chosen.
   */
  @words
  @property({ attribute: 'value-missing-message' })
  valueMissingMessage = 'Choose a date.'

  /**
   * What the calendar shows: the days of a month, the months of a year, or a
   * page of years. `day` unless `max-view` lets a reader step back.
   *
   * Not reflected, being state. Set it to open on the months or the years.
   */
  @property()
  view: CalendarView = 'day'

  /**
   * The name of the heading where it shows a page of years, with `{heading}`
   * filled in as the year on show.
   */
  @words
  @property({ attribute: 'year-view-label' })
  yearViewLabel = '{heading}. Choose a year'

  /** A date written for a message, in `locale`. */
  private spoken(iso: string): string {
    const date = asDate(iso)
    return date ? this.formats.long.format(date) : iso
  }

  /**
   * What is wrong with a date the calendar can read, as a validity flag and a
   * message, or nothing.
   *
   * Measured before this: a value before `min`, after `max`, or on a barred
   * day reported valid and was submitted, where a native date input reports
   * the bound it is past.
   */
  private fault(iso: string): [keyof ValidityStateFlags, string] | undefined {
    if (this.min !== '' && iso < this.min) {
      return [
        'rangeUnderflow',
        formatWords(this, 'rangeUnderflowMessage', { min: this.spoken(this.min) }),
      ]
    }
    if (this.max !== '' && iso > this.max) {
      return [
        'rangeOverflow',
        formatWords(this, 'rangeOverflowMessage', { max: this.spoken(this.max) }),
      ]
    }
    const date = asDate(iso)
    const why = date ? barredBy(date, this) : null
    if (why === null) {
      return undefined
    }
    return why === 'listed'
      ? ['badInput', this.unavailableMessage]
      : ['stepMismatch', this.stepMismatchMessage]
  }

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
      internalsOf(this).setValidity(problem[0], problem[1], this.partNamed('grid') ?? undefined)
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
    /* **A value the calendar cannot read is bad input.** The grid draws only
       what it can parse, so `value="not-a-date"` would otherwise select
       nothing, report `:valid` and hand the string to the form.

       `asDate` rather than the shape alone, which is the half `DateInput`'s own
       regex still misses: `2026-02-30` matches `YYYY-MM-DD` and is not a day,
       and `valueAsDate` reads the parts back after constructing to say so. */
    const held = this.selected
    if (held.length > 0 && held.some((one) => asDate(one) === null)) {
      return [
        { badInput: true },
        formatWords(this, 'badInputMessage', {
          example: this.spoken(EXAMPLE),
          mode: this.mode ?? 'single',
        }),
      ]
    }
    for (const one of held) {
      const fault = this.fault(one)
      if (fault) {
        return [{ [fault[0]]: true }, fault[1]]
      }
    }
    /* A range the calendar picks is in order, the two days sorted as they are
       chosen, so only a value set from outside can end before it starts: Date
       Input reports the same pair the same way. */
    const [start, end] = held
    if (this.mode === 'range' && start !== undefined && end !== undefined && end < start) {
      return [
        { rangeUnderflow: true },
        formatWords(this, 'rangeOrderMessage', { start: this.spoken(start) }),
      ]
    }
    return undefined
  }

  /** A missing date waits for the reader; a refused one is marked at once. */
  protected override get failure(): PickerFailure | undefined {
    const problem = this.problem
    if (!problem) {
      return undefined
    }
    return problem[0].valueMissing ? 'missing' : 'refused'
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* A value moved from outside takes the tab stop to the selected day. See
       `choosing`. Measured before this: after a date was typed into Date
       Input, Tab into the grid landed on the day picked before. */
    if (changed.has('value') && !this.choosing) {
      this.focused = ''
      this.held = undefined
    }
    this.choosing = false
    /* A page's `<label for>` names the group where the page wrote no
       `label`, which is how a native control takes one. The platform gives
       the host its labels, and the host is the group a reader is on. The
       attribute and not the words, which may be the ones registered for the
       page's language. */
    const outside = this.hasAttribute('label') ? [] : labelsOf(this)
    hostAria(internalsOf(this), {
      label: this.label || this.fallbackLabel,
      labelledBy: outside,
      role: 'group',
    })
    /* Announced as off, not merely inert. Removing it from the accessibility
       tree would take the dates with it; this says the control exists and
       cannot be used, which is the same call `HelixFormElement` documents. */
    /* `isDisabled` and not `disabled`, which is the whole reason the getter
       exists: a calendar inside a disabled fieldset is disabled and its own
       property says nothing about it. Writing `disabled` here also overwrote
       the answer `HelixFormElement.willUpdate` had just computed. */
    internalsOf(this).ariaDisabled = this.isDisabled ? 'true' : null
    this.toggleState('blank', this.value === '')
    this.toggleState('range-pending', this.pending)
    this.toggleState('month-view', this.view === 'month')
    this.toggleState('year-view', this.view === 'year')
    this.report()
  }

  /**
   * Reports validity after render, because the bubble needs somewhere to point.
   *
   * `updated` and not `willUpdate`: the anchor is a rendered part, and on the
   * first pass through `willUpdate` there is no grid yet, so the browser would
   * put the message in the corner of the viewport rather than on the calendar.
   */
  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.reportRequired()
  }

  /**
   * Reports the dates to the form, one entry each.
   *
   * `FormData` rather than the comma-joined string the property holds, because
   * `mode="multiple"` is genuinely several answers and a server reading
   * `dates=2026-08-04,2026-08-06` has to know to split it on a convention this
   * library invented. One entry per date is what every other multi-valued
   * control on the platform sends, and `range` sends its two the same way, in
   * order, so start and end arrive as the pair they already are.
   *
   * **Nothing at all without a `name`, and that is the mechanism rather than a
   * detail.** It is what lets a calendar sit inside something that owns the
   * form value, which is how `Date Input` holds one. `reportValues` keeps the
   * guard, for every control that sends several answers: a plain string is
   * skipped by the form when its control has no name, but a `FormData` carries
   * its own names and its entries are appended whatever the element is called,
   * so an unnamed calendar would submit empty-named dates.
   */
  private report(): void {
    if (this.isDisabled) {
      internalsOf(this).setFormValue(null)
      return
    }
    reportValues(internalsOf(this), this.name, this.selected)
  }

  /**
   * How many months are shown, clamped once.
   *
   * One getter for both readers. Clamping at the call site while the last month
   * is identified from the raw `months` renders nothing for a zero, a negative
   * or a non-numeric value, and takes the forward control with it, since
   * `index === this.months - 1` is never true for `NaN`.
   */
  private get monthCount(): number {
    return Math.max(1, Math.floor(this.months) || 1)
  }

  /**
   * The three date formatters, built once per locale rather than per render.
   *
   * `Intl.DateTimeFormat` costs about a quarter of a millisecond to construct
   * and these depend on nothing but `locale` and `calendar`, so building them
   * inside the per-month render is three constructions for every month on
   * show, on every update: a two-month calendar rebuilds six each time an
   * arrow key moves the anchor.
   *
   * Keyed on the locale with its calendar, so a change to either is picked
   * up, which a plain lazy field would not do.
   */
  private cachedFormats:
    | {
        full: Intl.DateTimeFormat
        heading: Intl.DateTimeFormat
        locale: string
        long: Intl.DateTimeFormat
        monthName: Intl.DateTimeFormat
        monthYear: Intl.DateTimeFormat
        weekday: Intl.DateTimeFormat
        weekdayName: Intl.DateTimeFormat
        year: Intl.DateTimeFormat
      }
    | undefined

  private get formats(): {
    full: Intl.DateTimeFormat
    heading: Intl.DateTimeFormat
    long: Intl.DateTimeFormat
    monthName: Intl.DateTimeFormat
    monthYear: Intl.DateTimeFormat
    weekday: Intl.DateTimeFormat
    weekdayName: Intl.DateTimeFormat
    year: Intl.DateTimeFormat
  } {
    const language = calendarLocale(this.language, this.calendar)
    if (this.cachedFormats?.locale === language) {
      return this.cachedFormats
    }
    /* In UTC, as every date here is. */
    const utc = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
      new Intl.DateTimeFormat(language || undefined, { ...options, timeZone: 'UTC' })
    const built = {
      full: utc({ dateStyle: 'full' }),
      heading: utc({ month: 'long', year: 'numeric' }),
      locale: language,
      long: utc({ dateStyle: 'long' }),
      monthName: utc({ month: 'short' }),
      monthYear: utc({ month: 'short', year: 'numeric' }),
      weekday: columnHeads(utc),
      weekdayName: utc({ weekday: 'long' }),
      year: utc({ year: 'numeric' }),
    }
    this.cachedFormats = built
    return built
  }

  /**
   * The caret saying which way the month moves, behind a seam.
   *
   * Slot fallback, so a consumer replaces it by slotting; and a method, so the
   * tier above replaces it by overriding. Those answer different people, which
   * is the same pairing `Select` records on its indicator.
   *
   * **One of each is rendered at most**, whatever `months` is set to: the
   * controls are drawn on the first month and the last rather than once per
   * month, so a duplicate `<slot name="previous-icon">` cannot arise. A second
   * slot of the same name is assigned nothing, which would have left one of two
   * calendars with no mark and no error.
   */
  protected renderPreviousMark(): TemplateResult {
    return html`<slot name="previous-icon">
      <svg part="previous-mark" data-mirror fill="currentColor" viewBox=${caretLeft.viewBox} aria-hidden="true">
        ${unsafeSVG(caretLeft.content)}
      </svg>
    </slot>`
  }

  protected renderNextMark(): TemplateResult {
    return html`<slot name="next-icon">
      <svg part="next-mark" data-mirror fill="currentColor" viewBox=${caretRight.viewBox} aria-hidden="true">
        ${unsafeSVG(caretRight.content)}
      </svg>
    </slot>`
  }

  private renderMonth(month: Date, index: number): TemplateResult {
    const { full, heading: named, weekday, weekdayName } = this.formats
    /* The month's name, which is the heading and the grid's name both. */
    const heading = named.format(month)
    const weeks = this.weeksOf(month)
    const anchor = fromDate(this.anchor)
    /* Today, marked with `aria-current="date"` in the accessibility tree and as
       `day-today` on the day, so a consumer can add a mark from CSS. Computed
       once per month rather than per cell. */
    const today = todayIn(this.timeZone)
    const drawn = this.drawnRange
    const range = drawn?.ends ?? null
    const preview = drawn?.preview === true
    const weekend = this.weekend

    // One set of controls across the whole run: back on the first month,
    // forward on the last. A pair per month would offer six ways to make the
    // same move and leave the reader to work out which.
    const first = index === 0
    const last = index === this.monthCount - 1

    return html`<div part="month">
      <div part="header">
        ${
          first
            ? html`<button
                part="previous"
                type="button"
                aria-label=${this.previousLabel}
                aria-disabled=${this.atStart ? 'true' : nothing}
                ?disabled=${this.isDisabled}
                @click=${() => this.pageMonth(-1)}
              >
                ${this.renderPreviousMark()}
              </button>`
            : nothing
        }
        ${
          /* A live region, so the month a reader pages to is said. Measured
             before this: Next month changed the grid in silence, where the APG
             date picker announces the new month. */
          ''
        }
        <span part="heading" aria-live="polite"
          >${this.renderHeadingText(heading, 'monthViewLabel')}</span
        >
        ${
          last
            ? html`<button
                part="next"
                type="button"
                aria-label=${this.nextLabel}
                aria-disabled=${this.atEnd ? 'true' : nothing}
                ?disabled=${this.isDisabled}
                @click=${() => this.pageMonth(1)}
              >
                ${this.renderNextMark()}
              </button>`
            : nothing
        }
      </div>
      <div
        part="grid"
        role="grid"
        aria-label=${heading}
        aria-describedby=${this.selectionWords === '' ? nothing : 'selection'}
        aria-multiselectable=${this.mode === undefined ? nothing : 'true'}
        aria-readonly=${this.readOnly ? 'true' : nothing}
        data-unset=${this.value === '' ? '' : nothing}
        @pointerleave=${this.handleGridLeave}
      >
        <div part="week" role="row">
          ${weeks[0]?.map(
            (date) =>
              html`<span part="weekday" role="columnheader" aria-label=${weekdayName.format(date)}
                >${weekday.format(date)}</span
              >`,
          )}
        </div>
        ${weeks.map(
          (week) => html`<div part="week" role="row">
            ${week.map((date) => {
              const iso = fromDate(date)
              const disabled = this.barred(date)
              const selected = this.isSelected(iso)
              /* A day from a neighboring month is filler, so the grid is a
                 rectangle, and nothing else. It takes no click and shows no
                 selection: at `months="2"` the same date is a trailing cell in
                 one grid and a real cell in the next, so marking both puts one
                 answer on the page twice and runs the range band through two
                 rows. The band stops at the last day the grid owns and picks up
                 in the next, which is where those dates actually are. */
              const outside = !this.system.same(date, month)
              const start = !outside && range !== null && iso === range[0]
              const end = !outside && range !== null && iso === range[1]
              const middle = !outside && range !== null && iso > range[0] && iso < range[1]
              // The cell is the column track and the day is the shape centered
              // in it. A range paints the track, so it runs continuously
              // between days and stops at the ends of a row on its own.
              //
              // Each state is written twice, as an attribute and as a second
              // part name on the box it is drawn on: the attribute for this
              // tier's own sheet and the accessibility tree, the name for a
              // stylesheet outside, which cannot follow `::part()` with one.
              // `day-selected` is the solid mark, so a day between a range's
              // ends is not one: its cell carries the band instead.
              /* A filler day is said to be unavailable, which it is: it takes
                 no click. Exposed as an ordinary cell, a screen reader in
                 browse mode offered it and nothing happened. */
              return html`<span
                part="cell${start ? ' cell-range-start' : ''}${middle ? ' cell-range-middle' : ''}${end ? ' cell-range-end' : ''}"
                role="gridcell"
                aria-disabled=${disabled || outside ? 'true' : nothing}
                aria-label=${full.format(date)}
                aria-current=${iso === today ? 'date' : nothing}
                aria-selected=${!outside && selected ? 'true' : nothing}
                data-outside=${outside ? '' : nothing}
                data-range-end=${end ? '' : nothing}
                data-range-middle=${middle ? '' : nothing}
                data-range-preview=${preview && (start || middle || end) ? '' : nothing}
                data-range-start=${start ? '' : nothing}
                data-today=${iso === today ? '' : nothing}
                data-weekend=${weekend.includes(date.getUTCDay()) ? '' : nothing}
                tabindex=${!outside && iso === anchor && !this.isDisabled ? '0' : '-1'}
                @click=${outside ? nothing : () => this.select(date)}
                @pointerenter=${outside ? nothing : () => this.preview(iso)}
                ><span
                  part="day${!outside && selected && !middle ? ' day-selected' : ''}${iso === today ? ' day-today' : ''}${outside ? ' day-outside' : ''}${disabled ? ' day-disabled' : ''}${weekend.includes(date.getUTCDay()) ? ' day-weekend' : ''}"
                  >${this.renderDay(date, outside)}</span
                ></span
              >`
            })}
          </div>`,
        )}
      </div>
    </div>`
  }

  /**
   * What a day shows: its number, or what `day-content` returns for it.
   *
   * A seam, so a tier above can draw a day its own way, and filler days from a
   * neighboring month keep their number, being only there to square the grid.
   */
  protected renderDay(date: Date, outside: boolean): unknown {
    return this.dayContent && !outside ? this.dayContent(fromDate(date)) : this.system.day(date)
  }

  /**
   * The heading's words, as a button that steps back to the months or the
   * years where `max-view` allows, and as text everywhere else.
   */
  private renderHeadingText(
    text: string,
    label: 'monthViewLabel' | 'yearViewLabel',
  ): TemplateResult | string {
    const steps =
      this.maxView !== undefined &&
      (this.view === 'day' || (this.view === 'month' && this.maxView === 'year'))
    if (!steps) {
      return text
    }
    return html`<button
      part="heading-button"
      type="button"
      aria-label=${formatWords(this, label, { heading: text })}
      ?disabled=${this.isDisabled}
      @click=${this.handleHeading}
    >${text}</button>`
  }

  /**
   * The months of a year, or a page of years, in rows of three, with the
   * controls that turn the page.
   *
   * A grid of its own, `periods`, so a stylesheet tells it from the days, and
   * one tab stop in it, the month or year the keys are on.
   */
  private renderPeriods(): TemplateResult {
    const { monthName, monthYear, year: yearName } = this.formats
    const years = this.view === 'year'
    const page = years ? yearPageOf(this.periodYear) : this.periodYear
    const heading = years
      ? `${yearName.format(this.system.from(page, 1, 1))} – ${yearName.format(this.system.from(page + YEARS_SHOWN - 1, 1, 1))}`
      : yearName.format(this.system.from(page, 1, 1))
    const stop = this.periodStop
    const cells = periodCells({
      max: this.max,
      min: this.min,
      page: this.periodYear,
      shown: this.shown,
      system: this.system,
      today: todayIn(this.timeZone),
      view: years ? 'year' : 'month',
    }).map(({ at, chosen, current, first, out }) => {
      const words = years ? yearName.format(first) : monthName.format(first)
      return html`<span
        part="period${chosen ? ' period-selected' : ''}${current ? ' period-current' : ''}${out ? ' period-disabled' : ''}"
        role="gridcell"
        aria-current=${current ? 'date' : nothing}
        aria-disabled=${out ? 'true' : nothing}
        aria-label=${years ? words : monthYear.format(first)}
        aria-selected=${chosen ? 'true' : nothing}
        tabindex=${at === stop && !this.isDisabled ? '0' : '-1'}
        @click=${() => this.choosePeriod(at)}
        >${words}</span
      >`
    })
    /* Rows of three: four, or five for a year of thirteen months. */
    const rows = Array.from({ length: Math.ceil(cells.length / 3) }, (_, row) => row * 3).map(
      (from) => html`<div part="period-row" role="row">${cells.slice(from, from + 3)}</div>`,
    )
    return html`<div part="month">
      <div part="header">
        <button
          part="previous"
          type="button"
          aria-label=${years ? this.previousYearsLabel : this.previousYearLabel}
          aria-disabled=${this.lastPage(-1) ? 'true' : nothing}
          ?disabled=${this.isDisabled}
          @click=${() => this.turnPage(-1)}
        >
          ${this.renderPreviousMark()}
        </button>
        <span part="heading" aria-live="polite"
          >${this.renderHeadingText(heading, 'yearViewLabel')}</span
        >
        <button
          part="next"
          type="button"
          aria-label=${years ? this.nextYearsLabel : this.nextYearLabel}
          aria-disabled=${this.lastPage(1) ? 'true' : nothing}
          ?disabled=${this.isDisabled}
          @click=${() => this.turnPage(1)}
        >
          ${this.renderNextMark()}
        </button>
      </div>
      <div part="periods" role="grid" aria-label=${heading}>${rows}</div>
    </div>`
  }

  protected override render(): TemplateResult {
    if (this.view !== 'day') {
      return html`<slot name="header"></slot>
        <div part="months" style="--date-picker-column-count: 1">${this.renderPeriods()}</div>
        <slot name="footer"></slot>${this.renderPickerFeedback()}`
    }
    const shown = this.shown
    const count = this.monthCount
    /* The column count, written out for the tier above.
       Data rather than styling, the same arrangement Slider uses for its
       fraction: only this element knows how many months there are, and a
       stylesheet cannot count children into a `repeat()`. Capped at two, and a
       consumer wanting more sets `--date-picker-columns`. */
    /* The header and footer slots are bare, so with nothing in them they draw
       no box and the calendar lays out as it did. */
    return html`<slot name="header"></slot>
      <div part="months" style="--date-picker-column-count: ${Math.min(count, 2)}">
        ${Array.from({ length: count }, (_, index) =>
          this.renderMonth(this.system.add(shown, index), index),
        )}
      </div>
      <span part="selection" id="selection" data-spoken aria-live="polite"
        >${this.selectionWords}</span
      >
      <slot name="footer"></slot>${this.renderPickerFeedback()}`
  }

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
    'helix-headless-date-picker': HelixHeadlessDatePicker
  }
}
