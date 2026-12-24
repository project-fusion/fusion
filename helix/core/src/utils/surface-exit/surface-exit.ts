import { reducedMotion } from '../page-motion/page-motion.js'
import { raiseAbove } from '../scroll-lock/scroll-lock.js'

/**
 * The way out of a surface in the top layer, where the browser cannot keep it
 * there.
 *
 * A stylesheet draws an exit by transitioning `overlay`, which holds a closing
 * surface in the top layer until its fade ends. WebKit has no `overlay`, so
 * the surface left the top layer as it closed and no exit was drawn. Here the
 * script holds it instead, for as long as the stylesheet's own transitions
 * run, and a browser with `overlay` never comes this way.
 */

/** The surfaces on their way out, and what ends each one. */
const leaving = new WeakMap<HTMLElement, () => void>()

/** Whether the script has to hold an exit here. Never under reduced motion, which is not made to wait. */
const holds = (surface: HTMLElement): boolean =>
  typeof surface.getAnimations === 'function' &&
  typeof CSS !== 'undefined' &&
  !CSS.supports('overlay', 'auto') &&
  !reducedMotion()

/** When an animation ends, in milliseconds from its start. */
const endOf = (animation: Animation): number =>
  Number(animation.effect?.getComputedTiming().endTime ?? 0)

/** The animations running on the surface itself, with none of its contents': a spinner inside never ends. */
const running = (surface: HTMLElement): Animation[] =>
  surface
    .getAnimations({ subtree: true })
    .filter(
      (one) =>
        (one.effect as KeyframeEffect | null)?.target === surface && Number.isFinite(endOf(one)),
    )

/**
 * Keeps the box a surface has now, whatever closing does to its `display`.
 *
 * A family that also marks its closed panel `hidden` has done so by now, so the
 * box is read with that off: drawn once without a box, there is nothing left
 * for an exit to start from.
 */
const keepBox = (surface: HTMLElement): void => {
  const { hidden } = surface
  surface.hidden = false
  surface.style.display = getComputedStyle(surface).display
  surface.hidden = hidden
}

/**
 * Calls `end` once the surface's exit has run, or at once where it has none.
 *
 * A timer too, a moment after the longest one should have ended, since a page
 * can pause an animation and a surface must not stay for it.
 */
const afterExit = (surface: HTMLElement, end: () => void): void => {
  const exits = running(surface)
  if (exits.length === 0) {
    end()
    return
  }
  const finish = (): void => {
    if (leaving.get(surface) === finish) {
      clearTimeout(timer)
      leaving.delete(surface)
      end()
    }
  }
  const timer = setTimeout(finish, Math.max(...exits.map(endOf)) + 100)
  leaving.set(surface, finish)
  void Promise.allSettled(exits.map((one) => one.finished)).then(finish)
}

/**
 * Ends an exit that is still running, so the surface can open again. The
 * entrance starts from where the exit had got to.
 */
export const endExit = (surface: HTMLElement): void => {
  leaving.get(surface)?.()
}

/**
 * Hides a popover, after its exit where the script holds it.
 *
 * Until then it is still `:popover-open`, so it carries `data-leaving`, and a
 * stylesheet's open rule leaves that out.
 */
export const hidePopover = (surface: HTMLElement): void => {
  if (typeof surface.hidePopover !== 'function') {
    return
  }
  if (!holds(surface)) {
    surface.hidePopover()
    return
  }
  /* First, or reading the box starts the exit on the entrance's curve. */
  surface.toggleAttribute('data-leaving', true)
  keepBox(surface)
  afterExit(surface, () => {
    surface.removeAttribute('data-leaving')
    surface.hidePopover()
    surface.style.display = ''
  })
}

/**
 * Closes a `<dialog>`, and draws its exit where the script holds it.
 *
 * **It closes at once**, so its `close` event, the return of focus, and the
 * page behind it are the browser's own, at the moment the person closed it.
 * What stays for the fade is a picture: the closed dialog, shown as a popover,
 * which is the top layer without the modal.
 */
export const closeDialog = (dialog: HTMLDialogElement): void => {
  if (!holds(dialog)) {
    dialog.close()
    return
  }
  const modal = dialog.matches(':modal')
  const scrim = getComputedStyle(dialog, '::backdrop').opacity
  /* Closing returns focus, which draws the page, so the box is held before. */
  keepBox(dialog)
  dialog.close()
  if (modal) {
    /* `inert` for the moment it is shown, or the browser moves focus into it. */
    dialog.inert = true
    dialog.popover = 'manual'
    dialog.showPopover()
    dialog.inert = false
    raiseAbove()
    /* The backdrop is a new one, with nothing to fade from. */
    const lead = running(dialog).sort((one, other) => endOf(other) - endOf(one))[0]
    if (lead) {
      const { duration, easing } = lead.effect?.getTiming() ?? {}
      dialog.animate([{ opacity: scrim }, { opacity: 0 }], {
        duration: duration as number,
        easing: easing as string,
        pseudoElement: '::backdrop',
      })
    }
  }
  afterExit(dialog, () => {
    if (modal) {
      dialog.hidePopover()
      dialog.removeAttribute('popover')
    }
    dialog.style.display = ''
  })
}
