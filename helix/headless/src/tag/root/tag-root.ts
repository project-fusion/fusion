import {
  customElement,
  drawDismiss,
  drawDismissGlyph,
  formatWords,
  HelixElement,
  hostAria,
  internalsOf,
  MixinDismissible,
  slottedWords,
  WordsDirectionController,
  words,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

/**
 * @summary A short label that adds metadata to content.
 *
 * @description
 * A label that people can optionally remove. `dismissible` is the difference
 * from a badge: a badge shows a state that people cannot change, and a tag
 * names something they can remove.
 *
 * The remove button sends `helix-dismiss`. A listener can cancel `helix-dismiss`, and `dismiss()` then returns `false`.
 * When the handler removes a tag whose remove button has focus, focus moves to
 * the next tag's remove button, or to the previous one's after the last tag.
 *
 * The remove button is named for its tag, such as "Remove Apple", so a list of
 * buttons says which tag each one removes. Write `{label}` in `dismiss-label`
 * to put the tag's words somewhere else, such as `dismiss-label="{label}
 * entfernen"`.
 *
 * `href` makes the label a link, and `disabled` takes the tag out of reach: its
 * link and its remove button stop answering.
 *
 * **In a `Tag.Group` a tag is a row of a grid.** The group gives it its role,
 * its place in the one tab stop and, where the group selects, whether it is
 * selected. Its remove button leaves the tab order there, Delete and Backspace
 * doing its job from the row.
 *
 * **Styling a tag by what is happening to it.** `:state(selectable)` while its
 * group selects, `:state(selected)` while it is selected,
 * `:state(focus-visible)` while its cell shows keyboard focus,
 * `[disabled]` while it is out of reach, and the host's own `:hover` and
 * `:active` under the pointer, as React Aria's `data-hovered` and
 * `data-pressed` are.
 *
 * @since 0.1.0
 * @status stable
 * @category markers
 * @aliases Chip, Pill, Label
 * @use A word that classifies content, such as a topic or a plan.
 * @instead badge - A count pinned to another element.
 * @instead button - A word that performs an action.
 * @instead status - The state of one thing, such as published or failed.
 * @anatomy label
 * @practice {group} Remove a dismissed tag in your listener. - The tag does not remove itself, because your code owns the list it is in.
 * @practice {whole-label} Set `flex: none` on a tag that must keep its whole label. - In a narrow row a tag gives way and ends in an ellipsis, even beside text that could wrap.
 * @documentation https://fusion.dev/design/components/tag
 *
 * @slot - The tag's label.
 * @slot dismiss-icon - Replaces the glyph on the remove button.
 * @slot start - The category the label belongs to, shown before it in a heavier weight, or an icon.
 *
 * @event {HelixDismissEvent} helix-dismiss - The remove button was pressed. The tag does not remove itself, so remove it in response. Cancelable.
 *
 * @csspart cell - The grid cell around everything the tag shows, rendered only in a `Tag.Group`, where it takes focus.
 * @csspart dismiss - The button that removes the tag.
 * @csspart dismiss-mark - The icon on the remove button.
 * @csspart label - The label, which the styled tag trims to its capitals and baseline so the letters sit at the middle in any font.
 * @csspart link - The link around the label, under `href`.
 * @csspart start - The category before the label.
 *
 * @cssstate focus-visible - The tag's cell has keyboard focus that the browser shows, in a `Tag.Group`.
 * @cssstate selectable - The tag can be selected, in a `Tag.Group` that selects.
 * @cssstate selected - The tag is selected in a `Tag.Group` that selects.
 */
@customElement('helix-headless-tag')
export class HelixHeadlessTag extends MixinDismissible(HelixElement) {
  /** Keeps `dir="auto"` off a slot another slot is passed into, which crashes Chrome 160. */
  protected readonly wordsDirection = new WordsDirectionController(this)

  /**
   * The key this family's words are registered under, its styled tag:
   * `registerWords('de', { 'helix-tag': { dismissLabel: '{label} entfernen' } })`.
   */
  static words = 'helix-tag'

  /**
   * Takes the tag out of reach: its link and its remove button stop
   * answering, and in a `Tag.Group` the arrow keys pass over it and it cannot
   * be selected or removed.
   */
  @property({ reflect: true, type: Boolean })
  disabled = false

  /**
   * The remove button's name, read by screen readers, with `{label}` for the
   * tag's own words.
   *
   * "Remove" rather than the mixin's "Dismiss": a tag is taken out of a set,
   * which is a different act from closing a message. One sentence with the
   * tag's words in it, so a translation puts them where its language does.
   */
  @words
  @property({ attribute: 'dismiss-label' })
  override dismissLabel = 'Remove {label}'

  /**
   * @internal Whether the remove button is a tab stop of its own, outside a `Tag.Group`.
   *
   * A field that holds tags as its tokens, such as a `multiple` Combobox,
   * writes `false`: the field's text is its one tab stop, and the arrow keys
   * move from the text to the tags. No attribute: it is coordination between
   * elements, as `focusable` is.
   */
  @property({ attribute: false })
  dismissTabStop = true

  /**
   * @internal Whether the tag holds its group's tab stop.
   *
   * Written by `Tag.Group` on every tag it holds, and unset outside one, which
   * is how a tag knows it is a row. No attribute: it is coordination between
   * elements, the same shape `Toggle.focusable` has.
   */
  @property({ attribute: false })
  focusable?: boolean

  /**
   * Makes the label a link to this address.
   */
  @property()
  href = ''

  /**
   * Whether the tag is selected, in a `Tag.Group` that selects.
   *
   * Written by the group from its own `value`, and unset where nothing can be
   * selected, which is what keeps `aria-selected` off a set that does not
   * select. Public because it is the tag's own state as well, which a page
   * reads to draw or count what is chosen.
   */
  @property({ attribute: false })
  selected?: boolean | undefined

  /**
   * What the tag stands for in its group's `value`.
   *
   * Absent is the tag's own words, its category first.
   */
  @property()
  value = ''

  /** The tag's words, its category first, or none where the children are not known yet. */
  get words(): string {
    return this.childrenKnown ? slottedWords(this, ['start', '']) : ''
  }

  /** Whether a `Tag.Group` holds this tag, which makes it a row. */
  private get grouped(): boolean {
    return this.focusable !== undefined
  }

  /**
   * Moves focus to the tag: its cell in a group, and otherwise its link or
   * its remove button, whichever it has.
   */
  focusItem(): void {
    this.renderRoot
      .querySelector<HTMLElement>(
        this.grouped ? '[part~="cell"]' : '[part~="link"], [part~="dismiss"]',
      )
      ?.focus()
  }

  /* A removed row hands focus to the next row in a group, where the remove
     buttons are out of the tab order. */
  protected override get returnFocusTo(): HTMLElement | null {
    if (this.disabled) {
      return null
    }
    return this.grouped
      ? this.renderRoot.querySelector<HTMLElement>('[part~="cell"]')
      : super.returnFocusTo
  }

  /* What the group gives the tag, said through `ElementInternals` so nothing is
     written onto a host the consumer rendered. In `willUpdate`, which a server
     calls too, so a served tag says what a hydrated one says.

     **A row is named by its words alone.** Named from its content, a row of a
     tag called Open was "Open Remove Open", its remove button's name read
     after its own; the button is still in the row, and says its name when a
     reader reaches it. */
  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed)
    hostAria(internalsOf(this), {
      label: this.grouped ? this.words : '',
      role: this.grouped ? 'row' : '',
    })
    internalsOf(this).ariaSelected = this.selected === undefined ? null : String(this.selected)
    internalsOf(this).ariaDisabled = this.disabled ? 'true' : null
    this.toggleState('selectable', this.selected !== undefined)
    this.toggleState('selected', this.selected === true)
  }

  /**
   * The remove button's name: `dismissLabel` with the tag's own words.
   *
   * **Named for its tag**, because a set of tags each named "Remove" is a list
   * of buttons that says nothing about which tag each one takes away. The
   * words are the tag's slotted text, its category first, and `{label}` in
   * `dismissLabel` says where they go. Without it they follow the verb, unless
   * the label already holds them, which is what a page naming each button by
   * hand wrote.
   *
   * Read from the children, so empty on a server and while hydrating, where
   * the name is the verb alone until the update after.
   */
  private get removeName(): string {
    const { dismissLabel, words } = this
    if (dismissLabel.includes('{label}')) {
      return formatWords(this, 'dismissLabel', { label: words }).trim()
    }
    /* A page's own verb with no `{label}`: the words follow it. */
    return words === '' || dismissLabel.includes(words) ? dismissLabel : `${dismissLabel} ${words}`
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    /* On the root, so the template the server spec reads is unchanged: a
       `slotchange` bubbles to it from either slot, and new words rename the
       button. */
    this.renderRoot.addEventListener('slotchange', () => this.requestUpdate())
    this.finishHydration()
  }

  /**
   * Says whether the cell shows keyboard focus, as `:focus-visible` does, so a
   * sheet outside can draw the ring on the tag by the host.
   */
  private readonly handleCellFocus = (event: FocusEvent): void => {
    const cell = event.currentTarget as HTMLElement
    let shown = false
    try {
      shown = event.type === 'focus' && cell.matches(':focus-visible')
    } catch {
      /* An engine that cannot parse `:focus-visible` shows no ring. */
    }
    this.toggleState('focus-visible', shown)
  }

  protected override render(): TemplateResult {
    const content = html`<slot name="start" part="start"></slot>${this.renderLabel()}${
      this.dismissible ? this.renderDismiss() : nothing
    }`
    /* A cell only in a group, so a tag on its own renders exactly what it did:
       a grid row needs a cell to hold what it shows, and a lone tag is no row.

       **A disabled cell takes no focus**, so it is not exposed as focusable:
       the arrow keys pass over it. It keeps the tab stop only where every tag
       is disabled and the group gives it the stop. */
    const stop = this.focusable ? '0' : this.disabled ? nothing : '-1'
    return this.grouped
      ? html`<span
          aria-label=${this.words || nothing}
          part="cell"
          role="gridcell"
          tabindex=${stop}
          @focus=${this.handleCellFocus}
          @blur=${this.handleCellFocus}
          >${content}</span
        >`
      : content
  }

  /** The label, inside a link under `href`, behind a seam a tier can move. */
  protected renderLabel(): TemplateResult {
    if (this.href === '') {
      return html`<slot part="label" dir="auto"></slot>`
    }
    /* A disabled link loses its address, which is what takes it out of the
       tab order and stops a press going anywhere; in a group the row holds the
       stop and Enter follows the link. */
    return html`<a
      aria-disabled=${this.disabled ? 'true' : nothing}
      href=${this.disabled ? nothing : this.href}
      part="link"
      tabindex=${this.grouped ? '-1' : nothing}
      ><slot part="label" dir="auto"></slot
    ></a>`
  }

  /** The remove button, behind a seam a tier can move. */
  protected renderDismiss(): TemplateResult {
    return drawDismiss({
      disabled: this.disabled,
      label: this.removeName,
      mark: html`<slot name="dismiss-icon">${drawDismissGlyph()}</slot>`,
      onDismiss: () => this.dismiss(),
      tabindex: this.grouped || !this.dismissTabStop ? '-1' : undefined,
    })
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-tag': HelixHeadlessTag
  }
}
