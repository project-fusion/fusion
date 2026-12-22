import { coversPress } from '../scroll-lock/scroll-lock.js'

/**
 * Tells a press on a modal `<dialog>`'s backdrop from one that only ended
 * there.
 *
 * **Both ends of the press have to be on the backdrop.** A press that begins on
 * one element and ends on another sends its `click` to the nearest element that
 * holds both. For a reader who selects text in a panel and lets go outside it,
 * that is the `<dialog>`, at a point outside its box, which reads as a press on
 * the backdrop and closed a form that was being filled in.
 *
 * **The target alone is not enough either.** The backdrop's presses are the
 * dialog's own, and so is a press in the panel's padding, so the point is
 * compared with the panel's box.
 *
 * Give it to the `<dialog>` as its `pointerdown` listener, and ask `ended` of
 * each `click`. It listens in the capture phase, so what the panel holds cannot
 * keep a press from it. A click with no press before it, as assistive
 * technology sends, is judged on its own.
 */
export class BackdropPress {
  readonly capture = true
  readonly passive = true

  private readonly panel: () => HTMLElement | null

  /** Whether the press under way began on the backdrop, or undefined with none. */
  private began: boolean | undefined

  constructor(panel: () => HTMLElement | null) {
    this.panel = panel
  }

  /** Whether an event is on the backdrop, and not on a toast kept above it. */
  private on(event: MouseEvent): boolean {
    const panel = this.panel()
    if (!panel || event.target !== panel || coversPress(event)) {
      return false
    }
    const box = panel.getBoundingClientRect()
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
  }

  /** Notes where a press began. */
  handleEvent(event: PointerEvent): void {
    this.began = this.on(event)
  }

  /** Whether a `click` ends a press that was on the backdrop throughout. */
  ended(event: MouseEvent): boolean {
    const began = this.began ?? true
    this.began = undefined
    return began && this.on(event)
  }
}
