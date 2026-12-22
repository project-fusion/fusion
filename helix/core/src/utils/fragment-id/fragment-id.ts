/**
 * The id a fragment link names, percent-decoded as a browser does: each run of
 * escapes is read, and a `%` that starts none stays as it is, where
 * `decodeURIComponent` throws. `#50% off` is a link browsers follow.
 */
export const fragmentId = (href: string): string =>
  href.replace(/^#/, '').replace(/(?:%[\da-f]{2})+/gi, (escapes) => {
    try {
      return decodeURIComponent(escapes)
    } catch {
      return escapes
    }
  })
