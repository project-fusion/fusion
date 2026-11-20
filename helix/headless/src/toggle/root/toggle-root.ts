import {
  AriaForwardController,
  customElement,
  HelixBeforeCheckEvent,
  HelixElement,
  HostClickController,
  internalsOf,
  ListedController,
  MixinSelectableItem,
  toggled,
} from '@fusion.dev/helix-core'
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

/**
 * @summary One option in a toggle group, or a toggle button on its own.
 *
 * @description
 * Renders a `<button role="radio">` for use as a form control. In a group with
 * `selection-mode="multiple"` it is a `<button>` that says whether it is
 * pressed with `aria-pressed`.
 *
 * **On its own, outside a `Toggle.Group`, it is a toggle button**, as React
 * Aria's `ToggleButton`: a `<button>` with `aria-pressed`. A press, Enter, or
 * Space sends `helix-before-check` with the state it turns to in
 * `detail.checked`, which you can cancel, then flips `selected` and sends
 * `change`. Checkbox and Switch send the same `helix-before-check`. Write
 * `selected` in the markup to start it pressed.
 *
 * In a group, a press chooses the item, and it sends `helix-before-select`, which
 * you can cancel.
 *
 * Do not use it for navigation. For navigation, use links marked with
 * `aria-current` and styled by the `data-navigation-item` recipe in the base
 * layer. The recipe has the same look, and links are not announced as choices.
 *
 * @since 0.1.0
 * @status stable
 * @category actions
 * @aliases Segment, NavItem, Option
 * @use A compact choice of view or mode, such as list or grid, that shows at once.
 * @instead radio - Options that each need a sentence.
 * @instead switch - One setting, on or off.
 * @instead navigation - Links to other pages, with the current one marked.
 * @anatomy group
 * @anatomy item
 * @anatomy label
 * @practice Set `bleed` on a `marker="segmented"` group that starts a line on the content keyline. - The thumb then hangs 12px before the keyline as a selected row's fill does, and the first label lands on it.
 * @practice {even} Set `layout="even"` on two to four choices whose words differ in length. - Every choice is then as wide as the widest, so none looks like the main one.
 * @documentation https://fusion.dev/design/components/toggle
 *
 * @slot - The item's label.
 * @slot end - Content after the label, such as a count or a shortcut.
 * @slot start - Content before the label, such as an icon.
 *
 * @event {Event} change - Fired after a toggle button on its own is pressed or released.
 * @event {HelixBeforeCheckEvent} helix-before-check - Fired before a toggle button on its own is pressed or released, with the state it turns to in `detail.checked`. Cancelable: call `preventDefault()` to keep its state.
 * @event {HelixBeforeSelectEvent} helix-before-select - Fired when the item is chosen in its group. Cancelable: call `preventDefault()` to keep the current choice.
 *
 * @csspart item - The button: a radio in a group where one is chosen, and a button with `aria-pressed` on its own or in a group where several can be.
 * @csspart label - The words, between the `start` and `end` slots.
 *
 * @cssstate icon-only - The toggle holds only an icon, in `start` or the label slot, and no words.
 * @cssstate pressed - The item is pressed, on its own or in a group where several can be.
 * @cssstate selected - The item is chosen.
 *
 * @interactive button
 */
@customElement('helix-headless-toggle')
export class HelixHeadlessToggle extends MixinSelectableItem(HelixElement) {
  /** On the page's list of controls, where a command palette and a shortcut overlay find it. */
  protected readonly listed = new ListedController(
    this,
    'press',
    () => internalsOf(this)?.ariaKeyShortcuts,
  )

  /**
   * Carries a host `aria-label` to the button inside, which is what a reader
   * lands on. An icon-only toggle named that way read as "radio button" and
   * nothing else, with its name on a generic around it.
   */
  protected readonly aria = new AriaForwardController(this, {
    label: true,
    own: ['aria-pressed'],
    target: () => this.partNamed('item'),
    unnamed: 'toggle',
  })

  /** A click on the element itself, `click()` included, chooses it, as on `Radio`. */
  protected readonly clicks = new HostClickController(this, () => this.partNamed('item'))

  /**
   * Whether the markup declares the item chosen. A form reset returns to it.
   *
   * `<option selected>` reflects to `defaultSelected` and `option.selected` is
   * live state that does not reflect, and those are two different facts. This
   * element has one `selected` doing both jobs, so the declaration is the
   * attribute and the state is the property.
   *
   * **The attribute, read when it is asked for, and never a snapshot taken in
   * the constructor.** A field initializer runs there, and an element the HTML
   * parser created has none of its attributes yet at that moment: measured on
   * this element, on `Option` and on `Radio`, `<helix-headless-toggle
   * value="light" selected>` reported `defaultSelected` as `false` both from
   * parsed markup and from `createElement` followed by `setAttribute`, which is
   * every way a consumer writes one. The snapshot could only ever be true for
   * an element already in the document when `customElements.define` ran.
   *
   * Nothing overwrites it either, which is what makes reading it late correct
   * rather than merely later: `selected` does not reflect, for the reason
   * `willUpdate` records, so the group's writes never reach the attribute and
   * what it says is what the markup said.
   *
   * **The deeper half is not this.** State reflecting under the declaration's
   * name is the fault `TreeItem` avoids by mirroring to `data-selected`.
   * Splitting them means moving what every stylesheet selects on, which is a
   * change of its own rather than a property being added.
   */
  get defaultSelected(): boolean {
    return this.hasAttribute('selected')
  }

  set defaultSelected(next: boolean) {
    this.toggleAttribute('selected', next)
  }

  /**
   * @internal Whether the item holds the group's tab stop. Unset, no group holds the
   * item, and it is a toggle button with a tab stop of its own.
   *
   * Written by the group on every item: `true` for the chosen item, or for the
   * first item that can be chosen while there is no selection to carry the
   * stop, and `false` for every item, the chosen one too, while a toolbar the
   * group sits in holds the stop. No attribute: it is coordination between
   * elements, and `tabindex` on a host the consumer rendered is the change a
   * React consumer's hydration reports and does not patch up.
   */
  @property({ attribute: false })
  focusable?: boolean

  /**
   * Whether the item is pressed, in a group where several can be, and
   * `undefined` in a group where one is chosen.
   *
   * Written by the group, like `selected`, so no attribute. Public because it
   * is the item's own state as well, which a page reads to know what is on.
   */
  @property({ attribute: false })
  pressed?: boolean | undefined

  /**
   * Whether no `Toggle.Group` holds the item, which makes it a toggle button
   * of its own. A group writes `focusable` on every item it holds. A server,
   * and the render that hydrates its markup, cannot tell, and draw the item a
   * group holds.
   */
  private get alone(): boolean {
    return this.focusable === undefined && this.childrenKnown
  }

  /**
   * Chooses the item in its group, or, on its own, flips `selected` once
   * `helix-before-check` stands and sends `change`.
   */
  override select(): boolean {
    if (!this.alone) {
      return super.select()
    }
    const next = toggled({
      checked: this.selected,
      disabled: this.disabled,
      mixed: false,
      readOnly: false,
    })
    if (next === null) {
      return false
    }
    const request = new HelixBeforeCheckEvent({ checked: next.checked })
    this.dispatchEvent(request)
    if (request.defaultPrevented) {
      return false
    }
    this.selected = next.checked
    this.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('pressed', this.alone ? this.selected : this.pressed === true)
  }

  /**
   * Asks for the render that follows a hydration, so the stop stops being every
   * choice's.
   *
   * `tabindex` reads `childrenKnown` and a hydrating render is one where that is
   * false, which is what keeps the hydrating render the server's. Nothing else
   * is sure to ask: a write from the group that leaves `focusable` as it was
   * re-renders nothing.
   */
  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
    /* Once on the root, which every slot's `slotchange` bubbles to, rather
       than a binding on each slot, which would change the markup a server
       ships. */
    this.renderRoot.addEventListener('slotchange', this.markIconOnly)
    this.markIconOnly()
  }

  /**
   * Says on the host whether the toggle holds only an icon, so a sheet can draw
   * it square, as an Icon Button is: a segment sized to a label it does not
   * have read as a wide pill around one glyph.
   *
   * **Read from the toggle's own children, not from a slot's text.** An icon in
   * `start` or in the label slot, and nothing else that draws: no words, and no
   * `end`, which holds a count. Whitespace between tags is not a word. Asked
   * again whenever a slot's content changes.
   */
  private markIconOnly = (): void => {
    let icons = 0
    let other = false
    for (const node of this.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        if ((node.textContent ?? '').trim() !== '') {
          other = true
        }
        continue
      }
      if (!(node instanceof Element)) {
        continue
      }
      const slot = node.getAttribute('slot')
      const icon = node.localName.endsWith('-icon') || node.localName === 'svg'
      if (slot === 'end' || !icon) {
        other = true
      } else {
        icons++
      }
    }
    this.toggleState('icon-only', icons > 0 && !other)
  }

  /**
   * Presses the toggle, as `click()` does a native button: passed to the control
   * inside, so the one click a listener hears is the control's, after it has
   * moved. See `HostClickController`.
   */
  override click(): void {
    if (!this.clicks.click()) {
      super.click()
    }
  }

  protected override render(): TemplateResult {
    /* **A render the group has not reached holds the stop open.** `selected`
       and `focusable` are both the group's word and the group reads its
       children to say either, so on a server neither is true of anything and a
       bare `'-1'` served a set the keyboard could not enter at all: the fault
       `focusable` exists to prevent, arriving through the one render
       `focusable` cannot be written in. Untold, every item is a stop, which is
       what a document with no script does anyway, there being no arrow keys to
       move a single stop with until one arrives. `childrenKnown` is the test
       `FilterInput.Chip` uses in the same words, a server and the render that
       has to be its, so a browser draws what it drew before. `Radio.Root`
       carries the same line for the same reason. */
    const alone = this.alone
    const radio = !alone && this.pressed === undefined
    const pressed = alone ? this.selected : this.pressed
    return html`<button
      part="item"
      type="button"
      role=${radio ? 'radio' : nothing}
      aria-checked=${radio ? String(this.selected) : nothing}
      aria-pressed=${radio || pressed === undefined ? nothing : String(pressed)}
      ?disabled=${this.disabled}
      tabindex=${alone || (this.focusable ?? this.selected) || !this.childrenKnown ? '0' : '-1'}
      @click=${() => this.select()}
    ><slot name="start"></slot><span part="label"><slot></slot></span><slot name="end"></slot></button>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'helix-headless-toggle': HelixHeadlessToggle
  }
}
