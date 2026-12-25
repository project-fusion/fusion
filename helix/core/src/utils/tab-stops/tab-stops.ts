/** An editable region with no `tabindex`, a stop whose `tabIndex` browsers give as -1. */
const EDITABLE = '[contenteditable]:not([contenteditable="false"], [tabindex])'

/** Whether Tab stops at the element, by its own kind and `tabindex`. */
const isStop = (element: HTMLElement): boolean =>
  element.matches(EDITABLE) ||
  /* A link in editable text is text. */
  (element.tabIndex >= 0 && !(element.localName === 'a' && element.isContentEditable))

/**
 * Every element in `root` that Tab stops at, in the order Tab reaches them,
 * through shadow roots and slots.
 *
 * Through them because a panel's controls are inside the component it holds,
 * and often a button's inside that, so a light-DOM query such as
 * `focusableElements` finds none of them. Walked in the composed tree's order:
 * a host's shadow root in place of its children, and a slot's assigned
 * elements in place of its fallback. A host that delegates its focus is
 * passed through to what it delegates to, and anything `hidden`, `inert`,
 * disabled or without a box is left out.
 *
 * `FocusScopeController` keeps Tab inside a dialog with it, and
 * `MixinPickerField` inside a picker's panel with it, reading the
 * first and last of these as the ends of the dialog.
 */
export const tabStops = (root: Element): HTMLElement[] => {
  const found: HTMLElement[] = []
  const visit = (node: Element): void => {
    const element = node as HTMLElement
    if (element.hidden || element.inert) {
      return
    }
    /* Tab passes over all of a component whose host is out of the order, as a
       grid's controls are until their cell is entered. */
    if (element.shadowRoot && element.hasAttribute('tabindex') && element.tabIndex < 0) {
      return
    }
    if (
      isStop(element) &&
      !element.shadowRoot?.delegatesFocus &&
      !(element as HTMLButtonElement).disabled &&
      element.getClientRects().length > 0
    ) {
      found.push(element)
    }
    const assigned = node instanceof HTMLSlotElement ? node.assignedElements() : []
    const children = assigned.length > 0 ? assigned : [...(node.shadowRoot ?? node).children]
    for (const child of children) {
      visit(child)
    }
  }
  visit(root)
  return found
}
