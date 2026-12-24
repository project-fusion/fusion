/** How often a page with a preview is asked whether they have all drawn, in milliseconds. */
const LOOK = 500

/**
 * A preview whose frame has drawn nothing yet. The element takes the mark off
 * where a frame never says that it drew, so no preview keeps it for good.
 */
const WAITING = 'helix-sandbox-preview:state(blank)'

/** The mark on the space of a preview that `NearScreen` has not started yet. */
export const HELD = 'data-preview-held'

/** Whether a preview is still to draw. None is, for a browser that cannot say. */
const waiting = (held: boolean): boolean => {
  if (held && document.querySelector(`[${HELD}]`)) {
    return true
  }
  try {
    return document.querySelector(WAITING) !== null
  } catch {
    return false
  }
}

/**
 * Runs `task` once every preview in the page has drawn, at once where it holds
 * none, and answers with what calls it off. It asks after the previews' own
 * elements are in, since the mark is theirs.
 *
 * With `held`, it waits for the previews that `NearScreen` holds as well: the
 * rest of Helix, downloaded beside them, made the last one later.
 */
export const whenPreviewsDrawn = (task: () => void, held = false): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = (): void => {
    if (waiting(held)) {
      timer = setTimeout(look, LOOK)
    } else {
      task()
    }
  }
  if (document.querySelector('helix-sandbox-preview')) {
    /* An element that has just been defined takes its mark as it first draws. */
    timer = setTimeout(look, LOOK)
  } else {
    task()
  }
  return () => clearTimeout(timer)
}
