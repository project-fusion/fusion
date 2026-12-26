import { deepActiveElement } from '../focusable-elements/focusable-elements.js'
import { onWebKit } from '../platform/platform.js'
import { tabStopsAround } from '../tab-stops/tab-stops.js'

/**
 * What Safari's Tab passes over until a reader turns on "Press Tab to highlight
 * each item on a webpage": every control but text fields, menus, and what a page
 * gave a `tabindex`.
 */
const PASSED_OVER =
  'a, area, button, summary, input:is([type="button"], [type="checkbox"], [type="color"], [type="file"], [type="image"], [type="radio"], [type="range"], [type="reset"], [type="submit"])'

/** A field with parts of its own that Tab goes through. */
const PARTED =
  'input:is([type="date"], [type="datetime-local"], [type="month"], [type="time"], [type="week"])'

/**
 * Keeps a `Tab` press inside `surface`: at either end it wraps to the other,
 * and everywhere else the browser moves focus as it does on any page.
 *
 * **In Safari, Tab may have no stop left before the end.** By default it
 * passes over buttons, links and switches, so from the last text field of a
 * dialog it left for the page. Which of the two a reader has set cannot be
 * read, so where every stop left is one Safari may pass over, focus moves to
 * the next here: where Tab goes in Safari with the setting on, and in every
 * other browser.
 */
export const containTab = (event: KeyboardEvent, surface: HTMLElement): void => {
  const active = deepActiveElement()
  const around = active && !event.defaultPrevented && tabStopsAround(surface, active)
  if (event.key !== 'Tab' || !around) {
    return
  }
  const others = (stops: HTMLElement[]): HTMLElement[] =>
    stops.filter((one) => one !== surface && one !== active)
  const back = others(around.before).reverse()
  const ahead = others([...around.inside, ...around.after])
  const left = event.shiftKey ? back : ahead
  if (left.length === 0) {
    event.preventDefault()
    /* With nothing else to go to, focus stays where it is. */
    ;(event.shiftKey ? ahead : back).at(-1)?.focus()
  } else if (
    onWebKit() &&
    !active.matches(PARTED) &&
    left.every((one) => one.matches(PASSED_OVER))
  ) {
    event.preventDefault()
    left[0]?.focus()
  }
}
