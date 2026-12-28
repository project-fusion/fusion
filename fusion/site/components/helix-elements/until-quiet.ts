/** How long no script may arrive before the wait is over, in milliseconds. */
export const QUIET = 1000

/**
 * Settles once `work` has, or once no script has arrived for a second.
 *
 * **It is each file that counts, and not the time in all**: a slow line that
 * still delivers is waited for, and a stalled file is not. A script is seen
 * when the whole of it is in. The header's families are about 50 files, and
 * the longest time between two of them was about 0.3 seconds at 1.6 Mbit/s and
 * 0.5 at 0.8, measured on December 28, 2026.
 */
export const untilQuiet = (work: Promise<unknown>): Promise<void> =>
  new Promise((settle) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = (): void => {
      clearTimeout(timer)
      timer = setTimeout(look, QUIET)
    }
    const seen = (entries: PerformanceEntryList): boolean => {
      const arrived = entries.some(
        (entry) => (entry as PerformanceResourceTiming).initiatorType === 'script',
      )
      if (arrived) {
        wait()
      }
      return arrived
    }
    const files = new PerformanceObserver((list) => void seen(list.getEntries()))
    const done = (): void => {
      clearTimeout(timer)
      files.disconnect()
      settle()
    }
    /* On a busy page the timer can come before the word of a file that is in. */
    const look = (): void => {
      if (!seen(files.takeRecords())) {
        done()
      }
    }
    files.observe({ type: 'resource' })
    wait()
    void work.then(done, done)
  })
