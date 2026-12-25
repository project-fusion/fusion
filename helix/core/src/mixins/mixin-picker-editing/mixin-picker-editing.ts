import { property, state } from 'lit/decorators.js'
import type { HelixFormElement } from '../../helix-form-element/helix-form-element.js'
import { composing } from '../../utils/composing/composing.js'
import type { MixinControllerOpenInterface } from '../mixin-controller-open/mixin-controller-open.js'
import type { MixinControllerValueInterface } from '../mixin-controller-value/mixin-controller-value.js'
import type { MixinFieldInterface } from '../mixin-field/mixin-field.js'
import type { MixinPickerFieldInterface } from '../mixin-picker-field/mixin-picker-field.js'

// biome-ignore lint/suspicious/noExplicitAny: mixin constructors are variadic by nature
type Constructor<T> = new (...args: any[]) => T

/** What this is applied over: a picker field, which `MixinPickerField` makes. */
type EditingBase = HelixFormElement &
  MixinControllerOpenInterface &
  MixinControllerValueInterface &
  MixinFieldInterface &
  MixinPickerFieldInterface

/**
 * The public surface `MixinPickerEditing` adds.
 *
 * Declared separately because TypeScript cannot emit declarations for an
 * anonymous class that has private members (TS4094). Casting the mixin's return
 * to this interface keeps the internals private and the build working.
 */
export declare class MixinPickerEditingInterface {
  /**
   * What is being typed but not yet held, for a field in `multiple` only. A
   * form reset empties it.
   */
  protected draft: string

  /**
   * Whether the caret is in the field, which is when it holds the value.
   */
  protected editing: boolean

  /**
   * Whether the reader has typed since the field last took an answer, which is
   * while it says nothing of what is wrong. A family sets it on each `input`.
   */
  protected typing: boolean

  /** The caret has left, so the field renders again. */
  protected readonly handleBlur: () => void

  /**
   * A press that focuses the field opens the picker, and only from outside the
   * element. Focus that arrives by Tab or from a script opens nothing.
   */
  protected readonly handleFocus: (event: FocusEvent) => void

  /**
   * Whether the value is locked. A read-only control still submits its value.
   */
  readOnly: boolean

  /**
   * Requests a new value. While `readOnly` is set, nothing changes and it
   * returns `false`.
   */
  requestValue(next: string): boolean

  /**
   * Requests the panel open or closed. While `readOnly` is set, it does not
   * open, and it returns `false`.
   */
  requestOpen(next: boolean): boolean
}

/** The keys that move the caret or edit the text, besides a printable character. */
const caretKeys = new Set(['ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'End', 'Home'])

/**
 * Grafts the typing half of a picker field: a press into it opens the picker,
 * it holds the value while the caret is in it, and it refuses while read-only.
 *
 * **Over `MixinPickerField` and not part of it, because Color Input takes the
 * one and not the other.** Date Input and Time Input show a rendering while
 * nobody is in the field, `4 August 2026` and `2:30 PM`, and the value itself
 * while somebody is, because `Intl` formats and does not parse and a document
 * being edited must not be a rendering of something else. That split needs to
 * know when the caret is in the field, which is `editing`; and a reader who
 * presses into such a field is choosing, so the press opens the picker. A color
 * has neither: `#ff0000` is what is typed and what is shown, and a reader who
 * has the hex pastes it and never opens anything.
 *
 * **Tab into the field opens nothing.** It did, and a reader moving through a
 * form with a screen reader heard a dialog appear at every date and every
 * time they passed. React Aria's DatePicker opens on its button alone and the
 * APG date picker combobox opens on its button or Down; here the trigger and
 * ArrowDown open it from the keyboard, and a press into the text opens it for
 * a pointer, which is where the reader has already shown what they came for. `readOnly` comes along here for
 * the two that take this mixin; Color Input declares its own, the same
 * property refusing the same two requests.
 */
export const MixinPickerEditing = <T extends Constructor<EditingBase>>(Base: T) => {
  // JSDoc is duplicated from MixinPickerEditingInterface deliberately. The
  // interface is what TypeScript consumers see; this class is what the manifest
  // analyzer reads when resolving inherited members into dependent packages.
  class PickerEditingElement extends Base {
    /**
     * Whether the value is locked. A read-only control still submits its value.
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
     * Whether the caret is in the field, which is when it holds the value.
     */
    @state()
    protected editing = false

    /**
     * What is being typed but not yet held, for a field in `multiple` only.
     *
     * One answer and a range are typed into the value directly, because each is
     * a whole answer the moment it is complete. A set is added to, so the field
     * needs somewhere to hold an answer before it joins, and somewhere to leave
     * a half-typed one.
     */
    @state()
    protected draft = ''

    /**
     * Whether the reader has typed since the field last took an answer.
     *
     * **A date or a time is wrong until its last character**, so a field that
     * had been answered once turned red at the first key of a new answer:
     * `2:30 PM` was refused all the way through, and taken as the reader left
     * it. The message waits for the `change` that ends the typing, for the
     * caret to leave, or for a submit.
     */
    @state()
    protected typing = false

    protected override midEdit(): boolean {
      return this.typing
    }

    private readonly handleSettled = (event: Event): void => {
      if (event.type === 'change' || !this.checkingValidity) {
        this.typing = false
      }
    }

    /** Empties the text still being typed along with the value. */
    override formResetCallback(): void {
      super.formResetCallback()
      this.draft = ''
      this.typing = false
    }

    /**
     * Requests a new value. While `readOnly` is set, nothing changes and it
     * returns `false`.
     */
    override requestValue(next: string): boolean {
      if (this.readOnly) {
        return false
      }
      return super.requestValue(next)
    }

    /**
     * Requests the panel open or closed. While `readOnly` is set, it does not
     * open, and it returns `false`.
     *
     * A read-only field opened its picker on focus and on its trigger, and
     * then refused every pick in it, so the panel offered choices that went
     * nowhere. A native read-only `<input type="date">` opens nothing.
     */
    override requestOpen(next: boolean): boolean {
      if (next && this.readOnly) {
        return false
      }
      return super.requestOpen(next)
    }

    /** The caret has left, so the field renders again. */
    protected readonly handleBlur = (): void => {
      this.editing = false
      this.typing = false
    }

    /**
     * Whether a press on the text is under way, which is the one arrival that
     * opens the picker.
     *
     * Set on `pointerdown`, which a browser sends before the focus it causes,
     * and cleared on the `click` that ends the press: a touch moves focus after
     * `pointerup`, so `pointerup` would clear it too soon. A press that scrolls
     * instead is canceled, and focus takes the flag either way.
     */
    private pressing = false

    private readonly handlePress = (event: Event): void => {
      this.pressing = event.type === 'pointerdown' && event.composedPath()[0] === this.control
    }

    /**
     * The first key that moves the caret or edits, while the focused field
     * shows its rendering, puts the value in the field before the key acts.
     *
     * Picking hands focus back to a field that shows `August 5, 2026`, which is
     * what the reader chose. `Intl` formats and does not parse, so a key that
     * edited the rendering wrote text no date could be read from. The caret
     * keeps its place at the start, at the end, or around the whole text, and
     * goes to the end otherwise.
     */
    private readonly handleEditKey = (event: KeyboardEvent): void => {
      const control = this.control
      if (
        this.editing ||
        this.readOnly ||
        this.isDisabled ||
        !control ||
        event.composedPath()[0] !== control ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        composing(event) ||
        (event.key.length !== 1 && !caretKeys.has(event.key))
      ) {
        return
      }
      const shown = control.value.length
      const start = control.selectionStart ?? shown
      const end = control.selectionEnd ?? shown
      this.editing = true
      const text = this.display
      if (text === control.value) {
        return
      }
      control.value = text
      if (start === 0 && end === shown) {
        control.setSelectionRange(0, text.length)
      } else {
        const at = end === 0 ? 0 : text.length
        control.setSelectionRange(at, at)
      }
    }

    override connectedCallback(): void {
      super.connectedCallback()
      this.addEventListener('pointerdown', this.handlePress)
      this.addEventListener('pointercancel', this.handlePress)
      this.addEventListener('click', this.handlePress)
      this.addEventListener('keydown', this.handleEditKey)
      this.addEventListener('change', this.handleSettled)
      this.addEventListener('invalid', this.handleSettled)
    }

    override disconnectedCallback(): void {
      super.disconnectedCallback()
      this.removeEventListener('pointerdown', this.handlePress)
      this.removeEventListener('pointercancel', this.handlePress)
      this.removeEventListener('click', this.handlePress)
      this.removeEventListener('keydown', this.handleEditKey)
      this.removeEventListener('change', this.handleSettled)
      this.removeEventListener('invalid', this.handleSettled)
    }

    /**
     * A press that focuses the field opens the picker.
     *
     * A reader who presses into this control is choosing, and making them find
     * the trigger afterwards is a second action for something they have already
     * asked for. Typing still works with it up, because the picker follows the
     * field rather than the other way round. Focus by Tab or by `focus()` opens
     * nothing: see the mixin's note.
     *
     * **Only where focus arrived from outside this element**, which is the whole
     * of the difficulty: picking shuts the panel and puts the caret back in the
     * field, so an unguarded version reopens the picker the reader just
     * answered. `relatedTarget` is where focus came from, so a hand-off from the
     * picker or the trigger is left alone and only a genuine arrival opens
     * anything. `returning` covers the hand-off `relatedTarget` cannot see, and
     * `MixinPickerField` says why.
     *
     * On the input rather than on the field, too. Focus does not bubble, so a
     * listener there covers the text and not the trigger, which is what keeps
     * pressing the trigger from opening the panel on focus and then shutting it
     * again on the click.
     */
    protected readonly handleFocus = (event: FocusEvent): void => {
      /* Not while the caret is being handed back. Picking returns focus to the
         field, and treating that as editing puts the field into the shape it
         takes for typing: a reader picks 4 August 2026 from the calendar and the
         field answers `2026-08-04`. Focus is a good enough signal for editing
         everywhere except the one moment this element moved the focus itself,
         and it already knows when that is. */
      this.editing = !this.returning
      const pressed = this.pressing
      this.pressing = false
      const from = event.relatedTarget
      const inside = from instanceof Node && Boolean(this.renderRoot?.contains?.(from))
      if (!pressed && !this.returning) {
        this.selectOnArrival()
      }
      if (!pressed || this.open || this.isDisabled || this.returning || inside) {
        return
      }
      this.requestOpen(true)
    }

    /**
     * Selects the text a reader tabbed into, once the field shows it for
     * editing, as Tab into a native `<input>` holding text selects all of it,
     * from either side. Not when this element hands the caret back itself.
     *
     * **After the update**, because focus is what turns editing on, and the
     * text the field then writes put the caret at its end. Measured in
     * Chromium before this: Tab into a Time Input holding `14:30` left the
     * selection at 5 to 5, and typing `9am` gave `14:309am`. A press keeps
     * its caret where the pointer put it.
     */
    private selectOnArrival(): void {
      void this.updateComplete.then(() => {
        const control = this.control
        const root = this.renderRoot as ShadowRoot | undefined
        if (control && root?.activeElement === control) {
          control.select()
        }
      })
    }
  }

  /* Through `unknown`, for the reason `MixinField` gives: the protected members
     here and on the declared interface are two declarations of the same names,
     which TypeScript treats as incompatible. */
  return PickerEditingElement as unknown as Constructor<MixinPickerEditingInterface> & T
}
