/**
 * Puts focus in a field's text on a press beside it, as a press on a native
 * field's padding does. Bind it to the `mousedown` of the field's own box.
 *
 * Without it a field drawn narrower than its box, as a field sized to its
 * value is, took no focus from most of its box. A press on something inside
 * the box, such as a button, is left alone, and so is every press where there
 * is no control to focus, which is what a disabled field passes.
 */
export const pressField = (event: MouseEvent, control: HTMLElement | null | undefined): void => {
  if (!control || event.composedPath()[0] !== event.currentTarget) {
    return
  }
  event.preventDefault()
  control.focus()
}
