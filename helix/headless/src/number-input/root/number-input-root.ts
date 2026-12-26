import {
  AriaForwardController,
  appleTouch,
  composing,
  customElement,
  decimals,
  formatNumber,
  formatWords,
  numberAsValue as fromNumber,
  HelixFormElement,
  holdCaret,
  internalsOf,
  MixinControllerValue,
  MixinField,
  numberConverter,
  parseNumber,
  restoreValue,
  slotFilled,
  submitImplicitly,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { minus, plus } from '@fusion.dev/helix-icons'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { formatGrain, strideOf } from '../grain.js'

/**
 * How far a pointer travels for one step of the value, in pixels.
 *
 * Four, measured against the alternatives rather than picked: at one the value
 * runs away from the pointer and a field with `step="1"` crosses a hundred in
 * the width of a word, and at ten a reader has to cross the viewport to reach
 * a useful number. Four is roughly a character's width at the sizes this is set
 * in, so a step reads as "about one glyph of travel".
 */
const SCRUB_PITCH = 4

/**
 * And the same step over four times the travel, which is what fine means here.
 *
 * Fine lengthens the distance rather than shrinking the increment. A drag that
 * produced values between the steps would be the one input in the library that
 * can reach a number its own arrow keys cannot, and `step` would stop being the
 * grid the control is on.
 */
const SCRUB_FINE = 16

/** The format a field with no `format-options` writes its number in: the locale's plain decimal. */
const PLAIN_FORMAT: Intl.NumberFormatOptions = {}

/** `step` as written: `any`, or a number, as a native number field reads it. */
const stepConverter = {
  fromAttribute: (text: string | null): number | 'any' | undefined => {
    if (text === null) {
      return undefined
    }
    return text.trim().toLowerCase() === 'any' ? 'any' : Number(text)
  },
  toAttribute: (step: number | 'any' | undefined): string | undefined =>
    step === undefined ? undefined : String(step),
}

/** Which phone a browser runs on, for the keypads it has: an iPhone, Android, or neither. */
const phoneOf = (platform: { userAgent?: string } | undefined): 'android' | 'iphone' | '' => {
  const agent = platform?.userAgent ?? ''
  return /iPhone|iPod/u.test(agent) ? 'iphone' : /android/iu.test(agent) ? 'android' : ''
}

/** A number with every digit kept and no grouping, as a field is typed in. */
const exact = (
  number: number,
  locale: string,
  style: Intl.NumberFormatOptions['style'] = 'decimal',
): string => formatNumber(number, locale, { maximumFractionDigits: 20, style, useGrouping: false })

/** A fraction as its percentage, without the digits binary floating point adds: 0.07 is 7. */
const hundredfold = (fraction: number): number => Number((fraction * 100).toPrecision(15))

/** A number as `Number()` writes one back: a sign, digits and one decimal point. */
const PLAIN = /^-?(\d+(\.\d*)?|\.\d+)$/

/**
 * How long a stepper button is held before it steps again, and how often it
 * steps after that, in milliseconds: React Aria's NumberField's 400 and 60.
 */
const REPEAT_DELAY = 400
const REPEAT_EVERY = 60

/**
 * @summary A field for a number, typed or changed with step buttons.
 *
 * @description
 * A separate family from `Input`'s `type="number"`. It renders two buttons,
 * binds four keys `Input` does not, and handles clamping and stepping.
 *
 * The field is `type="text"` with an `inputmode` for a number. Tested in a real
 * browser, `type="number"` fails in three ways:
 * - Typing `12e` gives a `.value` of `""`, so the element cannot see what you
 *   typed. A `type="text"` field keeps `"12e"`.
 * - The mouse wheel over a focused field changes the value, for example from 5
 *   to 4, when you only meant to scroll the page.
 * - `selectionStart` is `null`, so the caret cannot be managed.
 *
 * `inputmode` keeps a numeric keypad on phones, chosen as React Aria's
 * NumberField chooses it: a keypad with a minus key where the number can be
 * negative, and one with a decimal separator where the format shows a
 * fraction. An iPhone has no keypad with a minus key, so a field that can be
 * negative takes the full keyboard there.
 *
 * `format-options` shows the number with `Intl.NumberFormat` in `locale`, as a
 * currency, a percent or a unit, while the field is not being edited. Focus
 * shows the number itself, and a typed `$1,200` is read back with the same
 * options.
 *
 * A percent is edited as a percentage, as in React Aria's NumberField: focus
 * shows `25`, and a typed `30` or `30%` is 30%, so `0.3` is three tenths of
 * one percent. `value` and the form hold the fraction, 0.3 for 30%.
 *
 * The locale's group separators are read in every field, so `1,234` is a
 * number in `en-US`.
 *
 * The field and its two buttons sit in a `role="group"` named by the label,
 * and the field carries `role-label`, "number field" in English, as its
 * `aria-roledescription`, as React Aria's NumberField does. On iOS and iPadOS the field is a plain text
 * field, with no `role="spinbutton"`, which VoiceOver reads as a slider you
 * cannot type in, and no role description, so VoiceOver says the field is
 * required. React Aria's NumberField does the same.
 *
 * Validity follows the platform's rules: `min`, `max`, and `step` are checked
 * and reported through the host's own `setValidity`, under the platform's flag
 * names.
 *
 * Stepping is separate from typing, so a number is not corrected while you type
 * it. While you type, the form holds the number the text reads as, so a field
 * showing `$2,500.50` gives the form 2500.5, and text that is not a number
 * gives it nothing, as a native number field does.
 *
 * Holding a stepper button down steps once, then again after 400 milliseconds,
 * then every 60 milliseconds until you let go, as React Aria's NumberField does.
 *
 * **Keyboard.** The field is one tab stop, and the stepper buttons are not in
 * the tab order.
 *
 * | Key | What it does |
 * |---|---|
 * | Up, Down | Steps the value up or down by `step`. |
 * | Page Up, Page Down | Steps by `large-step` steps, ten by default. |
 * | Home, End | Goes to `min` or `max`, where there is one. Without one, moves the caret. |
 * | Enter | Commits the typed number and submits the form, as a native field does. |
 *
 * The field has `role="spinbutton"` with `aria-valuenow`, `aria-valuemin`,
 * `aria-valuemax`, and the formatted text in `aria-valuetext`.
 *
 * @since 0.1.0
 * @status stable
 * @category forms
 * @aliases NumberField, Stepper, InputNumber
 * @use A number you type or nudge with step buttons, such as a quantity.
 * @instead slider - A value picked from a range by eye.
 * @instead steps - Progress through stages.
 * @anatomy label
 * @anatomy decrement
 * @anatomy control
 * @anatomy increment
 * @practice {formatted} Set `value` as a plain number, such as `1200` for $1,200.00, whatever `format-options` shows. - The format is only what the field shows while it is not being edited, and the form receives the plain number.
 * @practice {steps} Set `step` to the smallest change you accept. - A number typed between two steps moves to the nearest one when you leave the field.
 * @documentation https://fusion.dev/design/components/number-input
 *
 * @slot decrement-icon - Replaces the icon on the step down button.
 * @slot end - Content after the number, such as a unit.
 * @slot feedback - The message that says what is wrong, for content richer than a string. It shows while there is a message.
 * @slot hint - Help under the control, for content richer than the `hint` text.
 * @slot increment-icon - Replaces the icon on the step up button.
 * @slot label - The label, for content richer than the `label` text.
 * @slot start - Content before the number, such as a unit or an icon.
 *
 * @event {Event} change - The user finished changing the value. Relayed from the native field.
 * @event {HelixBeforeChangeEvent} helix-before-change - The value is about to change. Cancelable: cancel it to keep the current value.
 * @event {Event} input - The value changed.
 *
 * @csspart control - The input that holds the number.
 * @csspart decrement - The button that steps the value down.
 * @csspart decrement-mark - The icon on the step down button.
 * @csspart feedback - The message that says what is wrong.
 * @csspart field - The box that holds the whole control, a `role="group"` around the field and its buttons.
 * @csspart hint - Help text under the field, shown while there is no feedback.
 * @csspart increment - The button that steps the value up.
 * @csspart increment-mark - The icon on the step up button.
 * @csspart label - The label above the field. It is also the grip you drag when `scrub` is set.
 *
 * @cssstate at-max - The number is at `max`, so it cannot step up, as React Aria's NumberField says with `canIncrement`.
 * @cssstate at-min - The number is at `min`, so it cannot step down.
 * @cssstate has-end - Something is slotted into `end`, such as a unit.
 * @cssstate has-start - Something is slotted into `start`, such as a currency sign.
 * @cssstate invalid - The control has an error to show, from the browser's validation or from your `feedback`.
 * @cssstate scrubbing - The label is being dragged to change the value, under `scrub`, as Zag's scrubber says while it is held.
 */
@customElement('helix-headless-number-input')
export class HelixHeadlessNumberInput extends MixinControllerValue(MixinField(HelixFormElement)) {
  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-number-input': { incrementLabel: 'Erhöhen' } })`.
   */
  static words = 'helix-number-input'

  /* A consumer's `aria-describedby` names ids in their own tree and the control
     is in this shadow root, so the reference has to be carried down as an
     element rather than copied as an id. See `AriaForwardController`: measured
     in Chrome's own tree, the host held the description and the control the
     reader is actually on was exposed without it. */
  protected readonly aria = new AriaForwardController(this, {
    target: () => this.partNamed('control'),
  })

  /** Typed or dragged, so every edit is announced. See `announcesInput`. */
  protected override readonly announcesInput = true

  /**
   * What the browser may autofill, as an HTML `autocomplete` token, such as
   * `postal-code`. `off` by default, since a number field's form history is
   * every number ever typed into a field of the same name.
   *
   * **A default, never a fixed value.** Set a token and the browser fills it,
   * so a postal code or a card's expiry month can still be filled in for a
   * reader. Set it empty to leave the attribute off.
   */
  @property()
  autocomplete = 'off'

  /**
   * The message the browser shows when the field holds something that is not a
   * number.
   *
   * **Every sentence a control raises in the browser's bubble is a property**,
   * named for the validity flag it reports, so a form in another language
   * speaks it: `feedback` replaces the message under the field and does not
   * reach the bubble. Unset is the sentence registered for the page's
   * language, then the English.
   */
  @words
  @property({ attribute: 'bad-input-message' })
  badInputMessage = 'Please enter a number.'

  /**
   * The name of the step down button, read by screen readers. The field's
   * label follows it, so a reader hears "Decrease Quantity", as React Aria
   * names its steppers.
   */
  @words
  @property({ attribute: 'decrement-label' })
  decrementLabel = 'Decrease'

  /**
   * `Intl.NumberFormat` options the number is shown with while the field is
   * not being edited: a currency, a percent, a unit, or a number of decimals.
   * Written as JSON in the attribute.
   *
   * ```html
   * <helix-number-input format-options='{"style":"currency","currency":"EUR"}'></helix-number-input>
   * ```
   */
  @property({ attribute: 'format-options', type: Object })
  formatOptions?: Intl.NumberFormatOptions

  /**
   * The name of the step up button, read by screen readers. The field's
   * label follows it, so a reader hears "Increase Quantity", as React Aria
   * names its steppers.
   */
  @words
  @property({ attribute: 'increment-label' })
  incrementLabel = 'Increase'

  /**
   * How many steps `PageUp` and `PageDown` move.
   *
   * Ten steps, which is the convention every spinner on the platform follows,
   * and a property because ten of a step of `0.01` is a hundredth and rarely
   * what a reader wants from a whole key.
   */
  @property({ attribute: 'large-step', converter: numberConverter('large-step', undefined) })
  largeStep?: number

  /**
   * The locale a typed number is read in, such as `de-DE`. Empty reads it in
   * the browser's language.
   *
   * Where the locale writes a decimal comma, `1,5` is read as one and a half,
   * which is what the decimal keypad on a phone in that locale types. A dot is
   * read as a decimal point in every locale.
   */
  @property()
  locale = ''

  /**
   * The largest value allowed.
   *
   * Absent has no ceiling.
   */
  @property({ converter: numberConverter('max', undefined) })
  max?: number

  /**
   * The smallest value allowed.
   *
   * Absent has no floor.
   */
  @property({ converter: numberConverter('min', undefined) })
  min?: number

  /**
   * Shown while the field is empty.
   *
   * Not a label: it goes when typing starts.
   */
  @property()
  placeholder = ''

  /**
   * The message the browser shows when the number is above `max`, with `{max}`
   * filled in, written in the locale.
   */
  @words
  @property({ attribute: 'range-overflow-message' })
  rangeOverflowMessage = 'Value must be {max} or less.'

  /**
   * The message the browser shows when the number is below `min`, with `{min}`
   * filled in, written in the locale.
   */
  @words
  @property({ attribute: 'range-underflow-message' })
  rangeUnderflowMessage = 'Value must be {min} or more.'

  /**
   * Prevents editing. The value is still submitted with the form.
   */
  @property({ attribute: 'readonly', reflect: true, type: Boolean })
  readOnly = false

  /**
   * The words screen readers announce for the field's role, set as its
   * `aria-roledescription`. Translate it with the rest of your text, or empty
   * it to leave the role as `spinbutton`.
   *
   * Never written on iOS and iPadOS, where a role description stops VoiceOver
   * saying that the field is required.
   */
  @words
  @property({ attribute: 'role-label' })
  roleLabel = 'number field'

  /**
   * Makes the label a grip that changes the value when it is dragged.
   *
   * The label is what is dragged, so this adds no chrome at all. Still opt-in,
   * because it changes what a press on the label does and a reader who drags
   * across a word expecting to select it should get that everywhere it has not
   * been asked for. Where it earns its place is a value a reader tunes rather
   * than states: a duration, a weight, a count they are looking for rather than
   * one they already know.
   */
  @property({ reflect: true, type: Boolean })
  scrub = false

  /**
   * How far one step moves. A value off the step grid, counted from `min`, is
   * invalid, as it is in a native number field.
   *
   * Unset, a step moves by one, or by one percent under a percent format, and
   * a typed number is rounded to the smallest amount the format shows, as
   * React Aria's NumberField does: a field showing dollars keeps the cents
   * typed into it, and one with no `format-options` keeps three decimal
   * places. `any` puts the number on no grid, as it does in a native number
   * field: a step moves by one, and any number in range is valid.
   */
  @property({ converter: stepConverter })
  step?: number | 'any'

  /**
   * The message the browser shows when the number is off the step grid, with
   * `{below}` and `{above}` filled in with the nearest valid values, written in
   * the locale.
   */
  @words
  @property({ attribute: 'step-mismatch-message' })
  stepMismatchMessage =
    'Please enter a valid value. The two nearest valid values are {below} and {above}.'

  /**
   * What a screen reader says for the value, with `{value}` filled in, such as
   * `{value} kilograms`.
   *
   * A unit slotted into `end` is drawn beside the number and is not part of
   * what the spinbutton announces, so it goes here too. Empty announces the
   * number alone.
   */
  @property({ attribute: 'value-text' })
  valueText = ''

  /**
   * Whether the mouse wheel steps the number while the field has focus, as
   * React Aria's NumberField does unless told not to. Off, the wheel scrolls
   * the page, which is what a reader passing over a form expects.
   */
  @property({ type: Boolean })
  wheel = false

  /** Whether the field has focus, so it shows the number itself and not its format. */
  @state()
  private editing = false

  /** Whether the field shows a percentage, and so is typed as one. */
  private get percent(): boolean {
    return this.formatOptions?.style === 'percent'
  }

  /**
   * A percentage as it was typed, and the value it gave. The value is the
   * fraction, so the text on its way there, such as `12.`, is kept beside it
   * for as long as the value is the one it gave.
   */
  private draft: { text: string; value: string } | undefined

  /**
   * What the field shows: the value as written while it is edited, a percent
   * a hundred times over, and with `format-options` once it is not.
   */
  private get shown(): string {
    const parsed = this.numeric
    if (parsed === null || !this.formatOptions || (this.editing && !this.percent)) {
      return this.value
    }
    if (!this.editing) {
      return formatNumber(parsed, this.locale, this.formatOptions)
    }
    return this.draft?.value === this.value
      ? this.draft.text
      : exact(hundredfold(parsed), this.locale)
  }

  /**
   * The value typed text gives: the text itself, or in a percent field the
   * fraction it means, since `value` holds a percent as its fraction.
   */
  private typed(text: string): string {
    const parsed = this.percent
      ? parseNumber(text, this.locale, this.formatOptions, { typed: true })
      : null
    return parsed === null ? text : exact(parsed, 'en-US')
  }

  /** Steps on the wheel, where asked, while the field has focus. */
  private readonly handleWheel = (event: WheelEvent): void => {
    if (!this.wheel || !this.editing || event.deltaY === 0) {
      return
    }
    event.preventDefault()
    if (event.deltaY < 0) {
      this.stepUp()
    } else {
      this.stepDown()
    }
  }

  private readonly handleFocus = (): void => {
    this.editing = true
  }

  /**
   * Whether this is an iPhone or an iPad, read once on the client. A server
   * has no navigator and renders the spinbutton.
   */
  private readonly touchApple = appleTouch(typeof navigator === 'undefined' ? undefined : navigator)

  /** The phone the field is on, read once on the client, for the keypad it offers. */
  private readonly phone = phoneOf(typeof navigator === 'undefined' ? undefined : navigator)

  /**
   * The keypad a phone shows, as React Aria's NumberField chooses it.
   * `numeric` on Android has a minus key and a decimal separator, and
   * `decimal` has no minus key. On an iPhone neither has a minus key, so a
   * number that can be negative takes the full keyboard. Measured before
   * this: `decimal` with `min="-10"`, so a phone could not type the minus.
   */
  private get keypad(): 'decimal' | 'numeric' | 'text' {
    const negative = this.min === undefined || this.min < 0
    /* A percent is typed a hundred times over, so a whole one has no fraction. */
    const grid = this.percent ? hundredfold(this.grid) : this.grid
    const fraction = grid === 0 || !Number.isInteger(grid)
    if (this.phone === 'iphone') {
      return negative ? 'text' : fraction ? 'decimal' : 'numeric'
    }
    if (this.phone === 'android') {
      return negative ? 'numeric' : fraction ? 'decimal' : 'numeric'
    }
    return 'numeric'
  }

  private get control(): HTMLInputElement | null {
    return this.partNamed<HTMLInputElement>('control')
  }

  /** The value as a number, or `null` where the field holds nothing usable. */
  private get numeric(): number | null {
    const text = this.value.trim()
    if (text === '') {
      return null
    }
    /* Read in the locale with the options it is shown with, so a typed
       `$1,200` is 1200 and `1,5` in a locale with a decimal comma is one and a
       half. A point is a decimal point in every locale, unless the locale's
       decimal comma is there too. */
    return parseNumber(text, this.locale, this.formatOptions)
  }

  /** The grain last read off the format, with the locale and options it was read for. */
  private grainOf?: [string, Intl.NumberFormatOptions, number]

  /** The step as a number, or zero where it is unset or `any`. */
  private get stepSize(): number {
    return typeof this.step === 'number' ? Math.abs(this.step) || 0 : 0
  }

  /** How far one press moves: `step`, or the stride the format implies. */
  private get stride(): number {
    return this.stepSize || strideOf(this.formatOptions)
  }

  /**
   * The grid a typed number is rounded to: `step` where it is set, nothing
   * where it is `any`, and otherwise the smallest amount the format shows.
   * Measured before this: with no step and no format, `2,75` typed in German
   * became 3 on blur.
   */
  private get grid(): number {
    const step = this.stepSize
    if (step || this.step === 'any') {
      return step
    }
    const options = this.formatOptions ?? PLAIN_FORMAT
    const [locale, read, grain] = this.grainOf ?? []
    if (locale === this.locale && read === options && grain !== undefined) {
      return grain
    }
    const fresh = formatGrain(this.locale, options)
    this.grainOf = [this.locale, options, fresh]
    return fresh
  }

  /**
   * A number as a message writes it: in the locale the words are in, every
   * digit kept and no grouping, which in English is the number as it was
   * always written. A percent is written as one, since that is what is typed.
   */
  private written(number: number): string {
    return exact(number, wordsLocale(this), this.percent ? 'percent' : 'decimal')
  }

  /** Whether `value` is on the step grid, counted from `min`. */
  private onStep(value: number): boolean {
    const step = this.grid
    if (!step) {
      return true
    }
    const anchor = this.min ?? 0
    const steps = (value - anchor) / step
    // To the precision the grid is written in, so 0.1 + 0.2 is on a 0.1 grid.
    return Math.abs(steps - Math.round(steps)) < 1e-9
  }

  /**
   * A value pulled into range and onto the step grid.
   *
   * The grid is anchored at `min` where there is one, so `min="1" step="2"`
   * gives 1, 3, 5 rather than 0, 2, 4. Rounded to the step's own precision,
   * because stepping 0.1 in binary floating point otherwise produces
   * `0.30000000000000004` and puts it in the field.
   */
  private clamp(value: number): number {
    const step = this.grid
    const anchor = this.min ?? 0
    const stepped = step ? anchor + Math.round((value - anchor) / step) * step : value
    const floored = this.min === undefined ? stepped : Math.max(this.min, stepped)
    const capped = this.max === undefined ? floored : Math.min(this.max, floored)
    /* Decimal places from the step and the anchor together: a step of 0.5 from
       an anchor of 0.25 lands on 0.75, which needs two rather than the one the
       step alone would give. */
    const places = Math.max(decimals(step), decimals(anchor))
    return step ? Number(capped.toFixed(places)) : capped
  }

  /**
   * Moves by whole steps, from where the reader is.
   *
   * From `min` when the field is empty, so the first press of an arrow lands
   * somewhere meaningful rather than on zero: an empty field with `min="1"`
   * stepping to 0 would be out of range before the reader had typed anything.
   */
  private nudge(steps: number): void {
    if (this.isDisabled || this.readOnly) {
      return
    }
    const step = this.stride
    const from = this.numeric ?? this.min ?? 0
    const next = this.clamp(this.numeric === null ? from : from + steps * step)
    this.land(String(next))
  }

  /**
   * A value the reader moved to in one gesture, applied and committed.
   *
   * **A step is finished when it lands, so it commits.** The field sends
   * `change` on blur for what the reader typed, and a step is written by
   * script, so the browser never sends one for it: three presses of the plus
   * and a move elsewhere reached a form listening on `change` as nothing at
   * all. A native number field commits on every step, and so does this, for
   * the arrows, the buttons, and `Home` and `End`. Only when the value moved: a
   * refused step, or one pinned at a bound, finished nothing.
   */
  private land(next: string): void {
    const before = this.value
    const applied = this.requestValue(next)
    const control = this.control
    if (control) {
      restoreValue(control, this.shown)
    }
    if (applied && this.value !== before) {
      this.announceChange()
    }
  }

  /**
   * Steps the value up by `step`, `count` times, as the native method and
   * `Input.stepUp` do. `true` takes `largeStep` steps, as `PageUp` does.
   */
  stepUp(count: number | boolean = 1): void {
    this.nudge(this.stepsOf(count))
  }

  /**
   * Steps the value down by `step`, `count` times. `true` takes `largeStep`
   * steps, as `PageDown` does.
   *
   * The same path a press of the down arrow takes, so a consumer driving this
   * from their own control gets the clamping and the announcement rather than
   * having to repeat both.
   */
  stepDown(count: number | boolean = 1): void {
    this.nudge(-this.stepsOf(count))
  }

  /** How many steps a `stepUp` argument asks for: a count, or `largeStep` for `true`. */
  private stepsOf(count: number | boolean): number {
    if (typeof count === 'boolean') {
      return count ? (this.largeStep ?? 10) : 1
    }
    return Number.isFinite(count) ? Math.trunc(count) : 1
  }

  /** The timer of a held stepper button. */
  private repeat: ReturnType<typeof setTimeout> | undefined

  /** Whether a pointer press stepped already, so the click that ends it does not step again. */
  private pressStepped = false

  /**
   * A stepper button pressed with a pointer steps at once, and again while it
   * is held.
   *
   * Captured, so letting go outside the button still ends the hold. A click
   * with no press before it, from a screen reader or a script, steps once in
   * `handleStepperClick`.
   */
  private readonly handleStepperDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return
    }
    const button = event.currentTarget as HTMLButtonElement
    const up = button.getAttribute('part') === 'increment'
    /* A mouse press puts focus in the field, so the arrows step next, as
       React Aria's NumberField does. A touch leaves focus where it is, so a
       phone does not raise its keyboard. Measured before this: focus moved
       to the button, and Up then did nothing. */
    if (event.pointerType === 'mouse' && this.control && !this.control.matches(':focus')) {
      this.control.focus({ preventScroll: true })
    }
    clearTimeout(this.repeat)
    this.pressStepped = true
    button.setPointerCapture?.(event.pointerId)
    const step = (): void => {
      const before = this.value
      if (up) {
        this.stepUp()
      } else {
        this.stepDown()
      }
      // A step that moved nothing is a bound, and holding on past it does nothing.
      this.repeat = this.value === before ? undefined : setTimeout(step, REPEAT_EVERY)
    }
    step()
    if (this.repeat !== undefined) {
      clearTimeout(this.repeat)
      this.repeat = setTimeout(step, REPEAT_DELAY)
    }
  }

  /** Keeps a pressed stepper from taking focus from the field. */
  private readonly handleStepperMouseDown = (event: MouseEvent): void => {
    event.preventDefault()
  }

  /**
   * Ends a hold. The click that follows a release arrives in the same task,
   * so the press is forgotten after it.
   */
  private readonly stopRepeat = (): void => {
    clearTimeout(this.repeat)
    this.repeat = undefined
    if (this.pressStepped) {
      setTimeout(() => {
        this.pressStepped = false
      })
    }
  }

  private readonly handleStepperClick = (event: MouseEvent): void => {
    if (this.pressStepped) {
      this.pressStepped = false
      return
    }
    if ((event.currentTarget as HTMLElement).getAttribute('part') === 'increment') {
      this.stepUp()
    } else {
      this.stepDown()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.stopRepeat()
  }

  /**
   * The label is the surface, which is where the convention already is.
   *
   * Not a grip of its own at the leading edge, which is the obvious answer and
   * is a second control in a field that already has three. Every tool that does
   * this well drags the *name* of the value: the label is present on every
   * field, costs no chrome, and a reader who wants to know what they are
   * dragging is already looking at it.
   *
   * Overridden rather than handled on the host, because the handlers have to
   * sit on the element that takes the capture. The markup is the mixin's, said
   * again here, which is the duplication #76 exists to remove.
   *
   * A label with nothing in it is still nothing. `scrub` on a field whose label
   * is empty leaves no surface, which is honest: there is nowhere to put the
   * gesture and inventing somewhere is how the grip happened.
   */
  protected override renderLabel(): TemplateResult | typeof nothing {
    if (!this.scrub || !this.labeled) {
      return super.renderLabel()
    }
    const hidden = this.label === '' ? this.getAttribute('aria-label') : null
    return html`<label
      part="label"
      for=${this.controlId}
      id=${this.labelId}
      ?data-hidden=${hidden !== null}
      @pointercancel=${this.handleScrubEnd}
      @pointerdown=${this.handleScrubDown}
      @pointermove=${this.handleScrubMove}
      @pointerup=${this.handleScrubEnd}
      ><slot name="label">${this.label || hidden}</slot></label
    >`
  }

  /** Where the pointer went down, and what the value was there. */
  private scrubFrom = 0
  private scrubValue = 0
  /** The value when the press began, which is what a release is compared to. */
  private scrubStart = ''

  /**
   * Press, and the value follows the pointer.
   *
   * Captured, so a drag that leaves the grip keeps going: a reader tuning a
   * number moves further than a 20 pixel handle and the gesture ending because
   * they overshot it would be the control refusing the very thing it offered.
   * `preventDefault` because a press inside a field otherwise starts a text
   * selection, which drags a blue wash across the label at the same time.
   */
  private readonly handleScrubDown = (event: PointerEvent): void => {
    if (this.isDisabled || this.readOnly) {
      return
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    this.scrubFrom = event.clientX
    this.scrubValue = this.numeric ?? this.min ?? 0
    this.scrubStart = this.value
    this.toggleState('scrubbing', true)
    event.preventDefault()
  }

  /**
   * Read from where the press began, never from the last frame.
   *
   * Accumulating a delta per move drifts: every rounding to a step throws away
   * the remainder, and a slow drag across a hundred events throws it away a
   * hundred times, so the value and the pointer disagree by more the longer
   * anyone holds. From the origin the arithmetic is the same on every frame and
   * the value can only be where the pointer says it is.
   */
  private readonly handleScrubMove = (event: PointerEvent): void => {
    const grip = event.currentTarget as HTMLElement
    if (!grip.hasPointerCapture(event.pointerId)) {
      return
    }
    const step = this.stride
    const unit = event.shiftKey ? (this.largeStep ?? 10) * step : step
    const pitch = event.altKey ? SCRUB_FINE : SCRUB_PITCH
    const steps = Math.round((event.clientX - this.scrubFrom) / pitch)
    const next = String(this.clamp(this.scrubValue + steps * unit))
    /* Compared before it is sent. A drag produces a move event per frame and
       most of them land on the step the value is already on, and announcing
       those would be `Input` firing sixty times a second saying nothing
       changed. */
    if (next === this.value) {
      return
    }
    this.requestValue(next)
    const control = this.control
    if (control) {
      restoreValue(control, this.shown)
    }
  }

  /**
   * Let go, and the capture goes with it, and the drag commits.
   *
   * The same reason a step does: every frame of the drag was written by script,
   * so the browser sends no `change` for any of it, and a drag that moved the
   * value is finished when the pointer lets go.
   */
  private readonly handleScrubEnd = (event: PointerEvent): void => {
    const grip = event.currentTarget as HTMLElement
    if (!grip.hasPointerCapture(event.pointerId)) {
      return
    }
    grip.releasePointerCapture(event.pointerId)
    this.toggleState('scrubbing', false)
    if (this.value !== this.scrubStart) {
      this.announceChange()
    }
  }

  /**
   * Every keystroke, cancelable, and put back where it is refused.
   *
   * Not clamped here. A reader typing "12" is at "1" for one keystroke, and a
   * field with `min="10"` that corrected them at that moment could never be
   * typed into at all. Range is settled on blur, on a step, and at submit.
   */
  private readonly handleInput = (event: Event): void => {
    // Stopped for the reason `Input.handleInput` gives: the inner control's own
    // `input` is composed and would reach a consumer beside this element's.
    event.stopPropagation()
    this.enterCommit = undefined
    const control = event.target as HTMLInputElement
    const text = control.value
    const value = this.typed(text)
    this.draft = { text, value }
    this.requestValue(value)
    restoreValue(control, this.shown)
  }

  /**
   * Leaving the field is where a half-typed number becomes a number.
   *
   * Blank is left blank, because an empty optional field is a legitimate answer
   * and filling it with `min` would put a number in a form the reader never
   * gave.
   *
   * **And text that is not a number is left alone.** Clearing it means typing
   * `2.7e` and tabbing away empties the field: the reader looks back and their
   * entry is gone with nothing saying why, and the likeliest cause is a fat
   * finger on a number they had almost finished. Nothing is lost by keeping it,
   * because `sync` has already marked it `badInput`, so the field shows as wrong
   * and the form refuses to submit. Destroying the evidence of a mistake is not
   * the same as preventing one.
   */
  private readonly handleBlur = (): void => {
    this.editing = false
    /* A value the reader did not type, written by a script or seeded off the
       grid, is settled here too, and a settled value is a committed one. */
    if (this.settle()) {
      this.announceChange()
    }
  }

  /**
   * Pulls a typed number into range and onto the step grid, and returns
   * whether that moved the value.
   *
   * A read-only field is left alone: the reader changed nothing, so passing
   * through it with Tab must not rewrite a value the page put there.
   */
  private settle(): boolean {
    if (this.isDisabled || this.readOnly) {
      return false
    }
    const control = this.control
    const parsed = this.numeric
    if (!control || parsed === null) {
      return false
    }
    const before = this.value
    this.draft = undefined
    this.requestValue(String(this.clamp(parsed)))
    restoreValue(control, this.shown)
    return this.value !== before
  }

  /**
   * Relayed, because `change` does not cross a shadow boundary on its own.
   *
   * **Settled first.** The field's `change` arrives before its `blur`, so
   * relaying it as it came announced the number as typed, 150 in a field whose
   * `max` is 100, and the clamp that followed sent `input` alone: a consumer
   * saving on `change` kept 150 while the form submitted 100.
   */
  private readonly handleChange = (event: Event): void => {
    event.stopPropagation()
    this.settle()
    /* Enter announced this value already, and the field's own `change` follows
       the same keypress. */
    const announced = this.enterCommit === this.value
    this.enterCommit = undefined
    if (!announced) {
      this.announceChange()
    }
  }

  /** The value Enter settled and announced, until the field's `change` or the next keystroke. */
  private enterCommit: string | undefined

  /**
   * The four keys a spinner answers, which `Input` does not bind.
   *
   * `Home` and `End` only where there is a bound to go to: without one they are
   * the text field's own keys and moving the caret to the start of the number is
   * what a reader pressing them meant.
   */
  private readonly handleKeydown = (event: KeyboardEvent): void => {
    /* An input method takes the arrows to move through its candidates. */
    if (composing(event)) {
      return
    }
    if (event.key === 'ArrowUp') {
      this.stepUp()
    } else if (event.key === 'ArrowDown') {
      this.stepDown()
    } else if (event.key === 'PageUp') {
      this.stepUp(true)
    } else if (event.key === 'PageDown') {
      this.stepDown(true)
      /* Guarded the way `nudge` is. A read-only field still receives keydown,
         so an unguarded Home on one with a `min` silently rewrites the value
         that the arrows beside it correctly refuse to touch. */
    } else if (
      event.key === 'Home' &&
      this.min !== undefined &&
      !this.isDisabled &&
      !this.readOnly
    ) {
      this.land(String(this.min))
    } else if (
      event.key === 'End' &&
      this.max !== undefined &&
      !this.isDisabled &&
      !this.readOnly
    ) {
      this.land(String(this.max))
    } else {
      return
    }
    // Or the arrows scroll the page and Home jumps to the top of it.
    event.preventDefault()
  }

  /**
   * What the form holds for the field: the number the text reads as.
   *
   * The text as written where it is already a plain number, so a value of
   * `0.50` is sent as written. A number written in the locale or the format,
   * `$2,500.50` or `1.234,5`, is sent as the number, 2500.5 or 1234.5, so a
   * form read while the field still has focus gets what a submit would. Text
   * that is not a number is sent as empty, as a native number field sends it.
   * The text itself is the state the browser restores.
   */
  private submitted(parsed: number | null): string {
    const text = this.value.trim()
    if (parsed === null) {
      return ''
    }
    return PLAIN.test(text) ? text : String(parsed)
  }

  /**
   * Reports the value and a verdict on it.
   *
   * Computed here rather than copied off the field, which is the one place this
   * differs from `Input`: the field is text, so the browser has no opinion about
   * whether it is a number in range. The flags are the platform's own names, so
   * a consumer reading `validity.rangeOverflow` finds what they expect and the
   * message is what a native spinner would have said.
   */
  private sync(): void {
    const control = this.control
    const parsed = this.numeric
    internalsOf(this).setFormValue(this.submitted(parsed), this.value)
    if (!control) {
      return
    }
    /* Not while read-only, which the platform exempts from validation: the
       reader cannot fill it, so the form could never be sent. */
    if (this.readOnly) {
      internalsOf(this).setValidity({})
    } else if (this.required && this.value.trim() === '') {
      internalsOf(this).setValidity(
        { valueMissing: true },
        this.valueMissingMessage || 'Please fill out this field.',
        control,
      )
    } else if (this.value.trim() !== '' && parsed === null) {
      internalsOf(this).setValidity({ badInput: true }, this.badInputMessage, control)
    } else if (parsed !== null && this.min !== undefined && parsed < this.min) {
      internalsOf(this).setValidity(
        { rangeUnderflow: true },
        formatWords(this, 'rangeUnderflowMessage', { min: this.written(this.min) }),
        control,
      )
    } else if (parsed !== null && this.max !== undefined && parsed > this.max) {
      internalsOf(this).setValidity(
        { rangeOverflow: true },
        formatWords(this, 'rangeOverflowMessage', { max: this.written(this.max) }),
        control,
      )
    } else if (parsed !== null && !this.onStep(parsed)) {
      const step = this.grid
      const anchor = this.min ?? 0
      const below = this.clamp(anchor + Math.floor((parsed - anchor) / step) * step)
      const above = this.clamp(anchor + Math.ceil((parsed - anchor) / step) * step)
      internalsOf(this).setValidity(
        { stepMismatch: true },
        formatWords(this, 'stepMismatchMessage', {
          above: this.written(above),
          below: this.written(below),
        }),
        control,
      )
    } else {
      internalsOf(this).setValidity({}, '', control)
    }
    // Straight after, because validity moved without any property moving.
    this.refreshFeedback()
  }

  /**
   * Puts the cursor in the field.
   *
   * **No `delegatesFocus`**, because the platform's delegate is the first
   * focusable element, which is the Decrease stepper: a label pressed for the
   * field landed on it, and the arrows then did nothing.
   */
  override focus(options?: FocusOptions): void {
    this.control?.focus(options)
  }

  /** Selects the number, so typing replaces it. */
  select(): void {
    this.control?.select()
  }

  /**
   * The caret, held across a value the consumer wrote rather than the reader.
   *
   * Set in `willUpdate` and spent in `updated`, because Lit's `.value` binding
   * lands between the two and takes the selection with it. See `holdCaret`.
   */
  private releaseCaret: (() => void) | undefined

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* Never before the first update, which is the one the server does: there is
       no render root to query there, and `querySelector` is not merely empty on
       Lit's element shim, it is undefined. There is also no caret to keep before
       anything has rendered. */
    if (!this.hasUpdated) {
      return
    }
    const control = this.control
    if (!control || this.shadowRoot?.activeElement !== control) {
      return
    }
    /* Focus writes the number over its format. Chromium has selected the text
       by then, as Tab does in any field, and would lose it: `1250` typed over
       $1,200.00 gave 12001250. WebKit selects it afterwards. A click puts its
       caret where it lands after this, so only the whole text is held. */
    if (
      changed.has('editing') &&
      control.value !== '' &&
      control.selectionStart === 0 &&
      control.selectionEnd === control.value.length
    ) {
      this.releaseCaret = () => control.select()
    } else if (changed.has('value')) {
      this.releaseCaret = holdCaret(control)
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    /* On the first render too, where an engine sends no `slotchange` for
       what was slotted before the shadow root was drawn. */
    if (!this.endsRead) {
      this.endsRead = true
      this.readEnds()
    }
    this.releaseCaret?.()
    this.releaseCaret = undefined
    this.sync()
    const parsed = this.numeric
    this.toggleState('at-min', parsed !== null && this.min !== undefined && parsed <= this.min)
    this.toggleState('at-max', parsed !== null && this.max !== undefined && parsed >= this.max)
  }

  /**
   * Enter submits the form, as it does in a native text field.
   *
   * On `keypress`, where the platform runs its own implicit submission, so a
   * consumer who prevents the `keydown` for Enter stops this too.
   *
   * **Settled first**, as blur settles it. The typed text is read as a number,
   * `change` announces it, and the form value is written before the form is
   * submitted, so a field showing `$2,500.50` submits 2500.5.
   */
  private readonly handleKeypress = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || event.repeat || event.defaultPrevented) {
      return
    }
    if (this.settle()) {
      this.sync()
      this.enterCommit = this.value
      this.announceChange()
    }
    submitImplicitly(this.form)
  }

  /** @internal A single line of text counts against implicit submission. */
  protected override get blocksImplicitSubmission(): boolean {
    return true
  }

  /**
   * The step down button's icon, as the `decrement-icon` slot's fallback, so an
   * icon of your own replaces it by being slotted, and a tier above by
   * overriding this.
   */
  protected renderDecrementIcon(): TemplateResult {
    return html`<slot name="decrement-icon" aria-hidden="true"
      ><svg part="decrement-mark" fill="currentColor" viewBox=${minus.viewBox} aria-hidden="true">
        ${unsafeSVG(minus.content)}
      </svg></slot
    >`
  }

  /** The step up button's icon, behind the same seam as `renderDecrementIcon`. */
  protected renderIncrementIcon(): TemplateResult {
    return html`<slot name="increment-icon" aria-hidden="true"
      ><svg part="increment-mark" fill="currentColor" viewBox=${plus.viewBox} aria-hidden="true">
        ${unsafeSVG(plus.content)}
      </svg></slot
    >`
  }

  /** Whether the ends have been read once since the first render. */
  private endsRead = false

  /** Says which ends hold something, one call apiece so each pairs with its `@cssstate`. */
  private readonly readEnds = (): void => {
    const filled = (name: string): boolean =>
      slotFilled(this.renderRoot?.querySelector<HTMLSlotElement>(`slot[name="${name}"]`))
    this.toggleState('has-start', filled('start'))
    this.toggleState('has-end', filled('end'))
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
    const parsed = this.numeric
    const atMin = parsed !== null && this.min !== undefined && parsed <= this.min
    const atMax = parsed !== null && this.max !== undefined && parsed >= this.max
    return html`${this.renderLabel()}
      <div part="field" role="group" aria-labelledby=${this.labeled ? this.labelId : nothing} @mousedown=${this.handleFieldPress}>
        <button
          part="decrement"
          id="decrement"
          type="button"
          aria-label=${this.decrementLabel}
          aria-labelledby=${this.labeled ? `decrement ${this.labelId}` : nothing}
          tabindex="-1"
          ?disabled=${this.isDisabled || this.readOnly || atMin}
          @click=${this.handleStepperClick}
          @lostpointercapture=${this.stopRepeat}
          @mousedown=${this.handleStepperMouseDown}
          @pointercancel=${this.stopRepeat}
          @pointerdown=${this.handleStepperDown}
          @pointerup=${this.stopRepeat}
        >
          ${this.renderDecrementIcon()}
        </button>
        <slot name="start" @slotchange=${this.readEnds}></slot>
        ${
          /* `role="spinbutton"` with the range on it, which is what tells a
             screen reader this is a number in a range rather than a line of
             text. The three `aria-value*` attributes are what the native
             `type=number` would have carried, and they have to be written here
             because the field is text. */
          ''
        }
        <input
          part="control"
          id=${this.controlId}
          .value=${this.shown}
          type="text"
          role=${this.touchApple ? nothing : 'spinbutton'}
          aria-roledescription=${this.touchApple || this.roleLabel === '' ? nothing : this.roleLabel}
          inputmode=${this.keypad}
          autocomplete=${this.autocomplete || nothing}
          name=${this.name || nothing}
          placeholder=${this.placeholder || nothing}
          aria-describedby=${this.describedBy ?? nothing}
          aria-invalid=${this.invalidity ?? nothing}
          aria-valuemin=${this.min ?? nothing}
          aria-valuemax=${this.max ?? nothing}
          aria-valuenow=${parsed ?? nothing}
          aria-valuetext=${
            parsed === null
              ? nothing
              : this.valueText
                ? formatWords(this, 'valueText', {
                    value: this.formatOptions
                      ? formatNumber(parsed, this.locale, this.formatOptions)
                      : this.value,
                  })
                : this.formatOptions
                  ? formatNumber(parsed, this.locale, this.formatOptions)
                  : nothing
          }
          ?disabled=${this.isDisabled}
          ?readonly=${this.readOnly}
          ?required=${this.required}
          @blur=${this.handleBlur}
          @change=${this.handleChange}
          @focus=${this.handleFocus}
          @input=${this.handleInput}
          @keydown=${this.handleKeydown}
          @keypress=${this.handleKeypress}
          @wheel=${this.handleWheel}
        />
        <slot name="end" @slotchange=${this.readEnds}></slot>
        <button
          part="increment"
          id="increment"
          type="button"
          aria-label=${this.incrementLabel}
          aria-labelledby=${this.labeled ? `increment ${this.labelId}` : nothing}
          tabindex="-1"
          ?disabled=${this.isDisabled || this.readOnly || atMax}
          @click=${this.handleStepperClick}
          @lostpointercapture=${this.stopRepeat}
          @mousedown=${this.handleStepperMouseDown}
          @pointercancel=${this.stopRepeat}
          @pointerdown=${this.handleStepperDown}
          @pointerup=${this.stopRepeat}
        >
          ${this.renderIncrementIcon()}
        </button>
      </div>
      ${this.renderHint()}${this.renderFeedback()}`
  }
  /**
   * The value as a number, or `NaN` while the control is empty or does not
   * hold a number.
   *
   * Read in the locale and the format, as the form reads it, so `1,5` typed
   * in a locale with a decimal comma is 1.5 here while the form holds 1.5.
   * `NaN` and not zero, which is the trap the platform already avoids: `Number('')`
   * is zero, so an empty control would report a number it does not hold and a
   * form would submit it.
   */
  get valueAsNumber(): number {
    return this.numeric ?? Number.NaN
  }

  set valueAsNumber(count: number) {
    this.value = fromNumber(count)
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-number-input': HelixHeadlessNumberInput
  }
}
