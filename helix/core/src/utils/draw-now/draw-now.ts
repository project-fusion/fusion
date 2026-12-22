/** The part of a Lit element `drawNow` reads. */
interface Drawn {
  hydrating?: boolean
  isUpdatePending?: boolean
  performUpdate?: () => void
}

/**
 * Runs an element's pending update now, where it has one.
 *
 * **For a host that measures the elements it has just drawn.** An element
 * renders a microtask after its host, so until then a new row stands at no
 * height. A box scrolled near its end is then shorter than its offset for a
 * moment, the browser pulls the offset back, and the rows growing to their
 * height do not return it: in Chromium, on December 22, 2026, a scroll of 8
 * pixels up from the end of a windowed `Log` moved it 409.
 *
 * An element hydrating a server's markup is left to Lit's own schedule.
 */
export const drawNow = (element: Element | null): void => {
  const drawn = element as (Element & Drawn) | null
  if (drawn?.isUpdatePending === true && drawn.hydrating !== true) {
    drawn.performUpdate?.()
  }
}
