/** How often a page with a preview is asked whether they have all drawn, in milliseconds. */
const LOOK = 500

/**
 * A preview whose frame has drawn nothing yet. The element takes the mark off
 * where a frame never says that it drew, so no preview keeps it for good.
 */
const WAITING = 'helix-sandbox-preview:state(blank)'

/** Whether a preview is still to draw. None is, for a browser that cannot say. */
const waiting = (): boolean => {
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
 */
export const whenPreviewsDrawn = (task: () => void): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = (): void => {
    if (waiting()) {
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
