/** What `FollowEnd` reads and moves of the box it follows. */
export type FollowedBox = EventTarget &
  Pick<HTMLElement, 'clientHeight' | 'scrollHeight' | 'scrollTop'> & {
    scrollTo?: (options: ScrollToOptions) => void
  }

/** The least distance, in pixels, that counts as a move. A scroll offset is rounded on some screens. */
const MOVED = 1

/** The keys that scroll a box up. Shift with the space bar is the other way. */
const UP = new Set(['ArrowUp', 'Home', 'PageUp'])

/**
 * Keeps a scrolling box at its end while content arrives, and knows when a
 * reader has scrolled up from there.
 *
 * **Asked before each write, because a scroll moves the box before its event
 * is heard.** A host that updates in between, as one does when a windowed list
 * hears the scroll first, would otherwise put the reader back at the end, and
 * its own listener would then find the box where it should be. In Chromium, on
 * December 22, 2026, five turns of a mouse wheel left a windowed `Chat` and
 * `Log` at the end each time.
 *
 * **A reader who moved by less than the host's threshold has still moved.** One
 * arrow key is 40 pixels, inside a threshold of 48, and a line that arrived
 * between two presses took back each one.
 *
 * The box also moves up on its own: when it grows taller, or what it holds gets
 * shorter, the browser pulls the offset back to the new end. `left` answers
 * false for both.
 */
export class FollowEnd {
  private readonly box: () => FollowedBox | null | undefined

  /** The offset last written and the box's height then, or undefined to go to the end whatever the offset. */
  private kept: { height: number; top: number } | undefined

  /** Whether the reader has scrolled up from there. */
  private away = false

  /** How far from the end the box was at the last scroll heard. */
  private heard = Number.POSITIVE_INFINITY

  constructor(box: () => FollowedBox | null | undefined) {
    this.box = box
  }

  /** How far the box is from its end, in pixels. */
  private gap(box: FollowedBox): number {
    return box.scrollHeight - box.clientHeight - box.scrollTop
  }

  /**
   * Whether a reader has scrolled up from where the box was kept. A box that is
   * away from its end and has not been left was outgrown by what it holds.
   *
   * **Once true it stays true until the reader comes back, and a host asks
   * before it renders**, because a render moves the box too: rows drawn for the
   * first time are empty for a moment, and the browser pulls the offset to the
   * shorter end, where a reader who left looks like one who never did.
   */
  left(): boolean {
    const box = this.box()
    const kept = this.kept
    if (!this.away && box && kept) {
      this.away =
        box.clientHeight === kept.height &&
        box.scrollTop < kept.top - MOVED &&
        this.gap(box) > MOVED
    }
    return this.away
  }

  /**
   * Hears a key pressed on the box, and takes one that scrolls up for the
   * reader leaving, before the box moves.
   *
   * WebKit animates the scroll of a key, and a write to the offset ends the
   * animation, so a log written to 60 times a second stayed at its end through
   * any number of presses. A key pressed in something the box holds is not
   * read, since that may answer it.
   */
  pressed(event: KeyboardEvent): void {
    const box = this.box()
    const up = event.shiftKey ? event.key === ' ' : UP.has(event.key)
    if (
      up &&
      box &&
      this.kept &&
      event.composedPath()[0] === box &&
      !(event.defaultPrevented || event.altKey || event.ctrlKey) &&
      box.scrollHeight - box.clientHeight > MOVED
    ) {
      this.away = true
    }
  }

  /** Scrolls to the end at once, whatever `scroll-behavior` the page gives the box. */
  stick(): void {
    const box = this.box()
    if (!box) {
      return
    }
    if (typeof box.scrollTo === 'function') {
      box.scrollTo({ behavior: 'instant', top: box.scrollHeight })
    } else {
      box.scrollTop = box.scrollHeight
    }
    this.kept = { height: box.clientHeight, top: box.scrollTop }
    this.away = false
    this.heard = 0
  }

  /**
   * Forgets where the box was kept, so `left` answers false until the next
   * `stick`. For a host told to follow again, or one taken out of the page,
   * whose box comes back at its start.
   */
  release(): void {
    this.kept = undefined
    this.away = false
  }

  /**
   * Hears a `scroll` event, and answers whether it brought the box nearer its
   * end or kept it there. A reader who left and is moving toward the end again
   * is followed again.
   *
   * Judged by the distance to the end, since the offset also changes when room
   * above the reader is measured.
   */
  scrolled(): boolean {
    const box = this.box()
    if (!box) {
      return true
    }
    const gap = this.gap(box)
    const nearer = gap <= this.heard + MOVED
    if (gap < this.heard - MOVED && this.left()) {
      this.release()
    }
    this.heard = gap
    return nearer
  }
}
