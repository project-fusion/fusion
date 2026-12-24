import {
  customElement,
  focusTarget,
  HelixElement,
  internalsOf,
  numberConverter,
  wordsLocale,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { badgeBlank, badgeCapped, badgeText, badgeWords } from '../count.js'

/**
 * @summary A count or a dot pinned to the corner of another element.
 *
 * @description
 * Badge wraps the element it decorates and pins an indicator to its corner, so
 * the wrapped element keeps its place in the layout.
 *
 * What the indicator shows depends on `value`:
 *
 * - A `value` of zero shows no indicator.
 * - No `value` shows a dot.
 * - Any other value shows the value. Above `max`, the indicator shows `{max}+`,
 *   so its width stays the same as the count grows.
 *
 * `format-options` writes a count with `Intl.NumberFormat`, in `locale`:
 * `format-options='{"notation":"compact"}'` shows 1,200 as `1.2K`. Absent, the
 * count is shown as it was given.
 *
 * A count is announced from its own text, and `label` replaces that with a
 * fuller name, such as `4 unread`. A dot needs a `label`. Without one, the dot
 * is a colored circle that screen readers do not announce.
 *
 * **A badge wrapped around a control describes it.** The control is the first
 * element in the badge that takes focus, and its description is the badge's
 * words, so focusing `<helix-badge value="8" label="{count} unread"><button>Inbox
 * </button></helix-badge>` announces "Inbox, button, 8 unread", current as the
 * count changes. A control that already has a description keeps its own. The
 * count is also a status of its own, read when it changes.
 *
 * **An icon goes inside the mark** through the `icon` slot, before the count,
 * as Web Awesome's badge takes one at its start. With no `value` the icon is
 * the whole mark, such as a check on an avatar, drawn where the dot would be.
 * The icon is hidden from screen readers: the count and `label` are what the
 * mark says.
 *
 * @since 0.1.0
 * @status stable
 * @category markers
 * @aliases Count, Indicator, Pip
 * @use A count on an icon, a tab, or a button, or a dot that marks something new.
 * @instead tag - A word that describes the content.
 * @instead stat - A number that is the content itself.
 * @instead status - A dot and a word for the state of one thing.
 * @anatomy indicator
 * @practice {inline} Put the badge inside a control, with `placement="inline"`, to read its count in the control's name. - The button is then "Inbox 8 unread", and the badge keeps the name current with no label of yours to update.
 * @practice {dot} Set `label` on a dot, such as Unread messages. - A dot has no text, so a screen reader says nothing about it without one.
 * @documentation https://fusion.dev/design/components/badge
 *
 * @slot - The element being decorated.
 * @slot icon - An icon inside the mark, before the count, or the whole mark when there is no value. Hidden from screen readers.
 *
 * @csspart icon - The slot the icon arrives through, inside the indicator. A slot draws no box, so it passes inherited properties, such as color, to the icon.
 * @csspart indicator - The count, or the dot when there is no value. Carries `data-dot` when there is no value, `data-single` when the count is one character, and `data-blank` when the value is zero.
 *
 * @cssstate blank - The value is zero, so there is no mark.
 * @cssstate capped - The count is past `max`, so the mark shows `{max}+`.
 * @cssstate dot - There is no value and no icon, so the mark is a dot.
 * @cssstate has-icon - Something is slotted into `icon`, so it is drawn inside the mark.
 */
@customElement('helix-headless-badge')
export class HelixHeadlessBadge extends HelixElement {
  /**
   * `Intl.NumberFormat` options a count is written with, such as
   * `{"notation":"compact"}` for `1.2K`, written as JSON in the attribute.
   *
   * Absent, a count is shown as it was given. Text that is not a number is
   * shown as it is either way.
   */
  @property({ attribute: 'format-options', type: Object })
  formatOptions?: Intl.NumberFormatOptions

  /**
   * The badge's name, read by screen readers.
   *
   * Required for a dot, which has no text to read. `{count}` is replaced with
   * what the badge shows, so `label="{count} unread"` reads "8 unread" and
   * stays current as `value` changes, with no label of yours to keep in step.
   * A language with plural forms writes them, `{count, plural, one {{count}
   * nieprzeczytana} few {{count} nieprzeczytane} other {{count}
   * nieprzeczytanych}}`, picked by the count in `locale`.
   */
  @property()
  label = ''

  /**
   * The locale a count is written in under `format-options`, and whose plural
   * rules `label` picks a form by, such as `de`.
   *
   * Absent reads the nearest `lang`, then the runtime's own.
   */
  @property()
  locale = ''

  /**
   * The largest number the badge shows.
   *
   * Past it the indicator reads `{max}+`.
   */
  @property({ converter: numberConverter('max', undefined) })
  max?: number

  /**
   * The count or short text to show.
   *
   * Absent shows a dot, zero shows nothing.
   *
   * **A string, and a number is taken anyway.** What this shows is usually a
   * count, so `value={unread}` is the first thing a React consumer writes, and
   * a property assignment does not go through the attribute converter that
   * would have made it a string. Read raw it went straight into
   * `this.value.trim()`, which threw inside `render` and left the mark showing
   * whatever it had last: measured, a badge set to the number 2 stayed an 8px
   * dot with no digit in it, and the console carried
   * `TypeError: this.value.trim is not a function`. A component whose whole job
   * is showing a count must not lose the count for being handed one.
   */
  @property()
  value: number | string = ''

  /** Whether something is slotted into `icon`, read from the children. */
  @state()
  private hasIcon = false

  /** Reads whether an icon is slotted, from the children where they can be known. */
  private readonly readIcon = (): void => {
    this.hasIcon = this.knownChildren.some((child) => child.slot === 'icon')
  }

  /** The value as text, whatever it was set to. */
  private get given(): string {
    return String(this.value ?? '')
  }

  /** Whether the value counts nothing, in which case there is no mark. */
  private get blank(): boolean {
    return badgeBlank(this.given)
  }

  /** Whether the count is past `max`, which the mark shows as `{max}+`. */
  private get capped(): boolean {
    return badgeCapped(this.given, this.max)
  }

  /** What the indicator reads, once the cap has been applied. */
  private get text(): string {
    return badgeText(this.given, this.max, wordsLocale(this), this.formatOptions)
  }

  /** What a reader hears for the mark, or nothing for a blank or unnamed one. */
  private get words(): string {
    return badgeWords(this.text, this.label, this.blank, wordsLocale(this))
  }

  /** The control the badge describes, while it describes one. */
  private described: HTMLElement | undefined

  /**
   * The first element the badge wraps that takes focus: one with a tab stop,
   * or a component that hands its focus on.
   */
  private wrapped(): HTMLElement | undefined {
    const found = this.renderRoot
      .querySelector<HTMLSlotElement>('slot:not([name])')
      ?.assignedElements({ flatten: true })
      .find(
        (element): element is HTMLElement =>
          element instanceof HTMLElement &&
          (element.tabIndex >= 0 || element.shadowRoot?.delegatesFocus === true),
      )
    /* **A component that hands its focus on is described at the control it
       hands it to**, such as the button inside `helix-button`: its host is a
       generic nobody lands on. A reference from inside its shadow root out to
       this badge is one the platform keeps. Core's `focusTarget`, which
       Tooltip reads too, follows a nested component down. */
    return found && (focusTarget(found) as HTMLElement)
  }

  /* A wrapped component renders its control after this badge's first look,
     and a definition may arrive later still, so the badge looks again once
     the frame after it has rendered. */
  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    requestAnimationFrame(() => this.describe())
  }

  /**
   * Points the wrapped control's description at the badge, which carries its
   * words as its own label, or takes the pointer back.
   *
   * **The badge itself and not the count**, because a reference from the
   * control into the badge's shadow root is one the platform drops, and the
   * badge is in the control's own tree. A control the page described is left
   * alone.
   */
  private describe(): void {
    const words = this.words
    const control = words === '' ? undefined : this.wrapped()
    if (this.described && this.described !== control) {
      this.undescribe()
    }
    if (!control || !('ariaDescribedByElements' in control)) {
      return
    }
    const own = control.getAttribute('aria-describedby') || control.ariaDescribedByElements?.length
    if (control !== this.described && own) {
      return
    }
    internalsOf(this).ariaLabel = words
    control.ariaDescribedByElements = [this]
    this.described = control
  }

  private undescribe(): void {
    if (this.described?.ariaDescribedByElements?.includes(this)) {
      this.described.ariaDescribedByElements = null
    }
    this.described = undefined
    internalsOf(this).ariaLabel = null
  }

  private readonly handleSlotchange = (): void => {
    this.describe()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.undescribe()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.hasUpdated) {
      this.describe()
    }
  }

  /* What the mark shows, as states a page styles without reading the value:
     `willUpdate`, which a server calls too. */
  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    if (!this.hasUpdated) {
      this.readIcon()
    }
    this.toggleState('capped', this.capped)
    this.toggleState('dot', this.given.trim() === '' && !this.hasIcon)
    this.toggleState('blank', this.blank)
    this.toggleState('has-icon', this.hasIcon)
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    this.describe()
  }

  protected override render(): TemplateResult {
    const blank = this.blank
    const text = this.text
    /* A mark with text is content and is announced; a dot is decoration and is
       not.
     *
     * It must not ask for a `label` as well, or a badge showing a count and no
     * label is `aria-hidden` and the number it exists to show reaches nobody
     * using a screen reader. The number is its own name where none is given,
     * which is why `aria-label` is conditional on the label rather than on this:
     * a `4` announces as "4" from the text, and `label="4 unread"` says the
     * better thing.
     *
     * A dot with no label still says nothing, which is the deliberate half: a
     * dot means "something here" and cannot say what, so naming it is the
     * consumer's to do and silence is better than "badge".
     *
     * **The count names the region even with no label**, the text it already
     * shows. Chromium leaves a status region's own text out of an ancestor's
     * name and reads its `aria-label`, so this is what puts "Alerts 3" on a
     * button holding the badge, measured. */
    const announced = !blank && (text !== '' || this.label !== '')

    // The indicator holds the icon's slot and the text, and no whitespace,
    // which is why the tags close the way they do.
    //
    // **A status from the start, whatever it shows.** It gained the role only
    // once there was something to say, so the first count arrived in a region
    // appearing with it and a screen reader could miss it. A blank mark keeps
    // its text to fade out with, hidden, so clearing a count says nothing, and
    // a dot with no label is an empty region, which says nothing either.
    //
    // It stays mounted when there is nothing to show, so the styled tier can
    // transition it out rather than having it vanish between frames. Both
    // markers are on the shadow content, not the host, so they cost no
    // attribute a consumer's server markup would have to match.
    //
    // `single` is what lets a one-character mark be a circle. Whether the text
    // fits inside the square is a fact about the string, and CSS cannot count
    // characters.
    //
    // **Every marker is read off the value alone**, and the icon's slot is in
    // the mark whether or not it holds an icon, because a server cannot see
    // the icon: a marker that turned on it would draw one mark served and
    // another once hydrated. `data-dot` is a mark with no value, which the
    // styled tier sizes to fit an icon where one is slotted.
    return html`<slot @slotchange=${this.handleSlotchange}></slot>
      <span
        part="indicator"
        data-blank=${blank ? '' : nothing}
        data-dot=${this.given.trim() === '' ? '' : nothing}
        data-single=${text.length <= 1 ? '' : nothing}
        role="status"
        aria-label=${announced ? this.words : nothing}
        ><slot
          aria-hidden="true"
          name="icon"
          part="icon"
          @slotchange=${this.readIcon}
        ></slot>${blank ? html`<span aria-hidden="true">${text}</span>` : text}</span
      >`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-badge': HelixHeadlessBadge
  }
}
