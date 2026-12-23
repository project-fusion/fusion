/**
 * Input types with no text to move a caret through and no value an arrow moves.
 *
 * Everything else claims the arrows for itself: a caret in a text field, a
 * spinner on `number`, a value on `range`, a group on `radio`.
 */
const CARETLESS = new Set(['button', 'checkbox', 'color', 'file', 'image', 'reset', 'submit'])

/**
 * Whether a key was pressed in something that types: a text field, an editable
 * element, or a select. Its keys are its own, whatever holds it.
 *
 * `composedPath()[0]` rather than `event.target`, which is retargeted to the
 * control's host at the shadow boundary and cannot tell a text field inside a
 * component from the component itself.
 */
const inField = (event: Event): boolean => {
  const inner = event.composedPath()[0]
  if (!(inner instanceof HTMLElement)) {
    return false
  }
  if (inner.isContentEditable || inner.localName === 'textarea' || inner.localName === 'select') {
    return true
  }
  return inner.localName === 'input' && !CARETLESS.has((inner as HTMLInputElement).type)
}

/**
 * Whether a press was already the business of whatever it landed on.
 *
 * **For a container that binds keys over content it did not write**: a toolbar,
 * a viewer, a drilldown. Some of what they hold uses the same keys for itself,
 * and moving the container regardless makes an input inside it uneditable:
 * ArrowRight moves somewhere else, and `preventDefault` means the caret never
 * moves at all.
 *
 * `defaultPrevented` first, because a control that has already answered the
 * press has said so in the way the platform provides, and a foreign control
 * this package has never heard of has no other way to say it.
 */
export const keyClaimed = (event: KeyboardEvent): boolean =>
  event.defaultPrevented || inField(event)

/**
 * Whether a key pressed in a row belongs to what the page put in the row.
 *
 * **For a set whose rows take keys and hold a page's content**: a Tree's items,
 * a Tag Group's tags. Every key in a field is the field's. Enter and Space on
 * any other control, such as a button, press that control. The arrows from a
 * button still move through the set, and Enter on a link is the row's, which
 * follows the link itself.
 *
 * Reads where the key was pressed and not `defaultPrevented`, since a set's own
 * keyboard controller prevents an arrow before the set reads it.
 */
export const rowKeyClaimed = (event: KeyboardEvent, row: HTMLElement): boolean => {
  if (inField(event)) {
    return true
  }
  const inner = event.composedPath()[0]
  return (
    (event.key === 'Enter' || event.key === ' ') &&
    inner instanceof HTMLElement &&
    inner !== row &&
    inner.getRootNode() !== row.shadowRoot &&
    !inner.closest('a[href]')
  )
}
