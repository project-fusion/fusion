/** How long a browser with no `requestIdleCallback`, such as an older Safari, waits instead, in milliseconds. */
const PAUSE = 1000

/**
 * Runs `task` once the page has loaded and the browser has nothing else to do,
 * and answers with what calls it off. On a page that stays busy it does not
 * run: a deadline would put the work in the middle of what keeps it busy.
 */
export const whenIdle = (task: () => void): (() => void) => {
  let idle = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = (): void => {
    if (typeof window.requestIdleCallback === 'function') {
      idle = window.requestIdleCallback(task)
    } else {
      timer = setTimeout(task, PAUSE)
    }
  }
  if (document.readyState === 'complete') {
    wait()
  } else {
    window.addEventListener('load', wait, { once: true })
  }
  return () => {
    window.removeEventListener('load', wait)
    clearTimeout(timer)
    if (idle) {
      window.cancelIdleCallback(idle)
    }
  }
}
