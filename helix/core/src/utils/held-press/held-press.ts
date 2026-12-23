/** What tells a held key's repeat from a press. */
type HeldKey = Pick<KeyboardEvent, 'key' | 'repeat'>

/**
 * Whether a key event is Enter or Space repeating because it is still held.
 *
 * **One hold is one press.** A browser sends a key again and again while it is
 * held, so a control that acts on Enter or Space asks this first, prevents the
 * key's default as it would for a press, and does nothing more. The event still
 * reaches every listener on the page.
 *
 * Asked of the event, and nothing is remembered between two. So a press after
 * the key comes up always counts, wherever focus or the window was when it did,
 * and so does the first Enter after the one that ended a composed word.
 *
 * Not for a key whose repeat is the point: a character typed in a field, a line
 * break, an arrow.
 */
export const isHeldPress = ({ key, repeat }: HeldKey): boolean =>
  repeat && (key === 'Enter' || key === ' ')

/**
 * Keeps a held Enter from clicking a button in a component's shadow root again.
 *
 * A native button clicks for every repeat of Enter, and for Space only when the
 * key comes up. Measured in Chromium and WebKit on December 22, 2026: one held
 * Enter pressed a button six times, and where the first press moved focus, the
 * next button took the other five.
 *
 * Only a button the component drew. A button a page slots, or one in another
 * component's shadow root, has another root and is left alone.
 */
export const dropHeldPress = (event: Event): void => {
  const { key, repeat } = event as KeyboardEvent
  const origin = event.composedPath()[0] as Element | undefined
  if (
    repeat &&
    key === 'Enter' &&
    origin?.localName === 'button' &&
    origin.getRootNode() === event.currentTarget
  ) {
    event.preventDefault()
  }
}
