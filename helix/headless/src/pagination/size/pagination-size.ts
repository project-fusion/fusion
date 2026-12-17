import {
  customElement,
  formatNumbers,
  HelixBeforeChangeEvent,
  HelixFormElement,
  hostWords,
  internalsOf,
  numberConverter,
  requestChange,
  words,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'
import { html } from 'lit/static-html.js'
/* Relative, so this registers the base pair and the styled file's identical
   imports register the styled pair. `tier` picks which the template asks for. */
import '../../option/index.js'
import '../../select/index.js'

/**
 * @summary A control for choosing how many items each page shows.
 *
 * @description
 * A separate element that you place beside `Pagination`, like
 * `Pagination.Summary`, so you choose the direction and order of your footer.
 *
 * It uses `Select`, so it matches a table's filter dropdowns in the same
 * footer, both open and closed. The caret is `Select`'s, so it follows
 * `currentColor`, and the label is a real `<label for>` pointing at the
 * trigger's id.
 *
 * A `<label for>` pointing at this element, or its own `aria-label` or
 * `aria-labelledby`, names the select in place of `label`, so a reader hears
 * the page's words for it, and the select draws no label of its own beside
 * the page's.
 *
 * The label sits on the same row as the select. `Select`'s host is a column,
 * and an outer-tree rule overrides a `:host` rule, so the row layout needs no
 * property on `Select` and nothing added to your markup.
 *
 * An empty `sizes` renders nothing and does not fall back to the built-in list.
 * `Pagination` does the same with a single page, and both report it through
 * `ElementInternals.states`.
 *
 * `value` is the current size, and `default-value` is the size from the markup.
 * Changing it dispatches `helix-before-change`, and then `input` and `change`
 * once the size has moved, as a native `<select>` sends them together.
 * Re-querying and returning to page one is up to you, because only you know
 * whether the current position should be kept.
 *
 * It takes part in a form. Give it a `name` and the size in force is submitted
 * under that name, so a `GET` form carries it in the address beside the page.
 * A form reset returns it to `default-value`, and `disabled`, or a disabled
 * `<fieldset>` around it, turns the select off.
 *
 * @since 0.1.0
 * @status stable
 * @aliases Page size, Rows per page
 * @documentation https://fusion.dev/design/components/pagination
 *
 * @event {Event} change - Fired after the size changes.
 * @event {HelixBeforeChangeEvent} helix-before-change - Fired before the size changes, and cancelable. Canceling it is the only way to stop a size change.
 * @event {Event} input - Fired after the size changes, with `change`.
 *
 * @csspart control - The select.
 * @csspart control-backdrop - The box that covers the page behind the list when it opens as a sheet. Not shown, since this select opens as a popover.
 * @csspart control-feedback - The message that says what is wrong with the value.
 * @csspart control-grip - The bar at the top of the list when it opens as a sheet. Not shown, since this select opens as a popover.
 * @csspart control-hint - Help under the trigger.
 * @csspart control-indicator - The caret that shows the control opens.
 * @csspart control-label - The label beside the number.
 * @csspart control-listbox - The list inside the panel.
 * @csspart control-listbox-empty - The text shown when the filter hides every option.
 * @csspart control-listbox-error - The inner list's `error` part, shown while its `error-text` is set.
 * @csspart control-listbox-feedback - The inner list's message that says what is wrong with the value.
 * @csspart control-listbox-filter-icon - The icon beside the filter field.
 * @csspart control-listbox-filter-mark - The default icon beside the filter field, shown when none is slotted.
 * @csspart control-listbox-hint - Help under the list.
 * @csspart control-listbox-items - The list of options.
 * @csspart control-listbox-label - The label above the list.
 * @csspart control-listbox-live - The inner list's `live` part, the region screen readers announce its empty and loading text from.
 * @csspart control-listbox-loading - The text shown while the options load.
 * @csspart control-listbox-search - The region that holds the filter field.
 * @csspart control-listbox-search-field - The filter field.
 * @csspart control-listbox-voice - The dictation button in the filter field.
 * @csspart control-listbox-voice-level - The meter that draws the microphone's level in place of its glyph while the field listens, where the tier defines Voice Level.
 * @csspart control-listbox-voice-level-canvas - The canvas the dictation meter draws on.
 * @csspart control-listbox-voice-listening - The dictation button while it listens.
 * @csspart control-listbox-voice-status - What a screen reader hears as dictation starts and stops.
 * @csspart control-listbox-voice-where - Where the voice is sent while an engine sends it off the device: a cloud and the sentence that names the company.
 * @csspart control-live - The select's `live` part, the region a screen reader hears a choice made on the closed trigger from.
 * @csspart control-surface - The floating panel.
 * @csspart control-trigger - The closed control, which shows the chosen size.
 * @csspart control-value - The chosen size inside the trigger.
 * @csspart option - One size on offer.
 * @csspart option-description - The caption under the number, when there is one.
 * @csspart option-item - The row.
 * @csspart option-item-active - The row the keyboard is on.
 * @csspart option-item-selected - The row of the chosen size.
 * @csspart option-label - The number.
 * @csspart option-text - The number and the caption, as one column.
 *
 * @cssstate empty - While there are no sizes to offer.
 */
@customElement('helix-headless-pagination-size')
export class HelixHeadlessPaginationSize extends HelixFormElement {
  /**
   * The key this part's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-pagination-size': { fallbackLabel: 'Pro Seite' } })`.
   */
  static words = 'helix-pagination-size'

  /**
   * The size to start on when `value` is not set.
   */
  @property({ attribute: 'default-value', converter: numberConverter('default-value', 0) })
  defaultValue = 0

  /** The name the element gives itself where `label` is empty. */
  @words
  @property({ attribute: 'fallback-label' })
  fallbackLabel = 'Per page'

  /**
   * The label beside the control.
   *
   * Empty by default, which leaves the name to `fallbackLabel`.
   */
  @property()
  label = ''

  /**
   * The locale the words and the numbers are in, as a BCP 47 tag such as
   * `de`. Empty reads the nearest `lang`, then the browser's language.
   */
  @property()
  locale = ''

  /**
   * The sizes offered, comma separated.
   *
   * A string rather than an array, so the whole control is expressible in
   * markup and survives a server render. Anything that is not a positive number
   * is dropped rather than rendered as an option that cannot mean anything.
   */
  @property()
  sizes = '10,25,50,100'

  /**
   * The current page size.
   *
   * Reading gives the real one; writing declares it the consumer's, and
   * `default-value` seeds one this element owns. Same accessor pair as
   * `Pagination.page` and the calendar's `month`.
   */
  @property({ converter: numberConverter('value', undefined) })
  get value(): number {
    return this.valueState ?? this.defaultValue
  }

  set value(next: number) {
    const previous = this.value
    this.valueState = next
    this.requestUpdate('value', previous)
  }

  /** The size, whoever set it, and `undefined` until somebody has. */
  private valueState: number | undefined = undefined

  /** Held across every component asking for the same locale. */
  private get numbers(): (value: number) => string {
    return formatNumbers(wordsLocale(this))
  }

  /** The sizes, parsed once, with anything that is not a size dropped. */
  private get options(): number[] {
    return this.sizes
      .split(',')
      .map((one) => Number.parseInt(one.trim(), 10))
      .filter((one) => Number.isFinite(one) && one > 0)
  }

  /** The one in force, which is the first offered where nothing named one. */
  private get current(): number {
    const options = this.options
    return options.includes(this.value) ? this.value : (options[0] ?? 0)
  }

  private readonly handleChange = (event: Event): void => {
    /* Stopped, then re-announced under this element's own name. `Select`'s
       `helix-before-change` bubbles and is composed, so left alone it would cross this
       shadow boundary and be retargeted to look like this element's: a consumer
       would get two events per change, one of them carrying `Select`'s idea of
       what a name and a value are. */
    event.stopPropagation()
    const next = Number.parseInt((event as CustomEvent<{ value: string }>).detail?.value ?? '', 10)
    if (!Number.isFinite(next) || next === this.current) {
      return
    }
    requestChange({
      apply: (size) => {
        const previous = this.value
        this.valueState = size
        this.requestUpdate('value', previous)
        /* The notification, in the shape `HelixFormElement` gives every value
           control: `input` composed, as the platform's is, and `change` not. */
        this.announceInput()
        this.announceChange()
      },
      event: (size) => new HelixBeforeChangeEvent({ value: String(size) }),
      host: this,
      next,
    })
    /* Put back where the consumer refused it or owns it, because the control has
       already moved: a select changes itself and then tells you, which is the
       one case `requestChange` cannot announce ahead of. Lit skips a
       property binding whose value has not changed, so a refusal leaves the
       select holding the reader's choice and nothing else would put it back.
       Deferred, so the read happens after the render a successful change asked
       for rather than racing it. */
    this.updateComplete.then(() => {
      const control = this.renderRoot?.querySelector<HTMLElement & { value: string }>(
        '[part="control"]',
      )
      if (control && control.value !== String(this.current)) {
        control.value = String(this.current)
      }
    })
  }

  /**
   * The select's own `input` and `change`, stopped so this element is the one
   * voice for a size. `input` is composed, so left alone it crossed this
   * shadow boundary and arrived looking like this element's, with no `change`
   * after it, and a refused size still sent it.
   */
  private readonly stopNative = (event: Event): void => {
    event.stopPropagation()
  }

  /** Returns to the size the markup declared, as a native `<select>` does on a reset. */
  override formResetCallback(): void {
    super.formResetCallback()
    const previous = this.value
    this.valueState = undefined
    this.requestUpdate('value', previous)
  }

  /** Takes back the size a browser restores with the form, or the declared one. */
  formStateRestoreCallback(state: string | File | FormData | null): void {
    const size = typeof state === 'string' ? Number.parseInt(state, 10) : Number.NaN
    const previous = this.value
    this.valueState = Number.isFinite(size) && size > 0 ? size : undefined
    this.requestUpdate('value', previous)
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    /* Through `toggleState`, like `Pagination`'s: an engine without
       `CustomStateSet` gets an empty select rather than no element. */
    this.toggleState('empty', this.options.length === 0)
    /* The size in force, which is what the select shows, and nothing where no
       size is offered. */
    const current = this.current
    internalsOf(this).setFormValue(current > 0 ? String(current) : null)
  }

  /**
   * The control itself, which is the whole of this part, behind a seam the styled tier can move.
   *
   * A method rather than a fragment inline, so a tier above can render its own,
   * wrap this one, pass it a property the base does not know about, or leave it
   * out, without reimplementing the whole template to do any of them.
   *
   * **The tags are interpolated, so each tier renders its own.** Writing
   * `<helix-select>` out would make this tier compose an element it does not
   * ship and cannot test against, there being no `helix-select` here. `tier`
   * resolves the name instead, and the styled subclass changes it in one line.
   */
  protected renderSelect(): TemplateResult {
    const select = this.tag('select')
    const option = this.tag('option')
    /* The page's name for this element, which the select's own trigger cannot
       reach from inside this shadow root. A server has no labels to read. */
    const named = this.isConnected ? hostWords(this) : ''
    return html`<${select}
      part="control"
      exportparts="backdrop: control-backdrop, feedback: control-feedback, grip: control-grip, hint: control-hint, indicator: control-indicator,
        label: control-label, listbox: control-listbox, listbox-empty: control-listbox-empty,
        listbox-error: control-listbox-error, listbox-feedback: control-listbox-feedback, listbox-filter-icon: control-listbox-filter-icon,
        listbox-filter-mark: control-listbox-filter-mark, listbox-hint: control-listbox-hint,
        listbox-items: control-listbox-items, listbox-label: control-listbox-label,
        listbox-live: control-listbox-live, listbox-loading: control-listbox-loading, listbox-search: control-listbox-search,
        listbox-search-field: control-listbox-search-field, listbox-voice: control-listbox-voice,
        listbox-voice-level: control-listbox-voice-level, listbox-voice-level-canvas: control-listbox-voice-level-canvas, listbox-voice-listening: control-listbox-voice-listening, listbox-voice-status: control-listbox-voice-status, listbox-voice-where: control-listbox-voice-where, live: control-live, surface: control-surface,
        trigger: control-trigger, value: control-value"
      label=${named ? '' : this.label || this.fallbackLabel}
      aria-label=${named || nothing}
      ?disabled=${this.isDisabled}
      .value=${String(this.current)}
      @helix-before-change=${this.handleChange}
      @input=${this.stopNative}
      @change=${this.stopNative}
    >
      ${this.options.map(
        (size) =>
          html`<${option}
            part="option"
            exportparts="description: option-description, item: option-item,
              item-active: option-item-active, item-selected: option-item-selected,
              label: option-label, text: option-text"
            value=${String(size)}
            >${this.numbers(size)}</${option}
          >`,
      )}
    </${select}>`
  }

  protected override render(): TemplateResult | typeof nothing {
    if (this.options.length === 0) {
      return nothing
    }
    /* `Select` renders the label and gives the trigger the id it points at, so
       the association is the platform's and is already covered by that
       component's own specs. Nothing here reconstructs it. */
    return html`${this.renderSelect()}`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-pagination-size': HelixHeadlessPaginationSize
  }
}
