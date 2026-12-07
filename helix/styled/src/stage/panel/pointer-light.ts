import type { ReactiveController, ReactiveControllerHost } from 'lit'

/** A pointer that can hover and aim, which a light to follow needs. */
const FINE = '(hover: hover) and (pointer: fine)'

/** A reader who asked the system for less motion. */
const STILL = '(prefers-reduced-motion: reduce)'

/**
 * **The light on a liquid glass rim, where the pointer is.** On a fine pointer
 * that hovers, while the panel is drawn as liquid glass, it writes where the
 * pointer is on the panel as two custom properties, at most once a frame,
 * and takes them away when the pointer leaves. On touch, under reduced
 * motion, or on any glass but liquid, it writes nothing, and the stylesheet
 * draws no light without them.
 *
 * Liquid is read off the rim the page asks for, `material-rim`, the rim's
 * filter, which is `none` on any other glass and where glass goes solid, so
 * the light goes wherever the rim does. The filter and not the width,
 * because a custom property reads back as written, and the width is a
 * `calc()` no number can be read from.
 */
export class PointerLightController implements ReactiveController {
  /** The frame the next write waits for, or 0 when none is asked for. */
  private frame = 0
  /** Whether this pointer's visit lights the rim, decided as it arrives. */
  private lit = false
  private x = 0
  private y = 0

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this)
  }

  hostConnected(): void {
    this.host.addEventListener('pointerenter', this.enter)
    this.host.addEventListener('pointermove', this.move)
    this.host.addEventListener('pointerleave', this.leave)
  }

  hostDisconnected(): void {
    this.host.removeEventListener('pointerenter', this.enter)
    this.host.removeEventListener('pointermove', this.move)
    this.host.removeEventListener('pointerleave', this.leave)
    this.clear()
  }

  /** Whether a light belongs here at all: a pointer that aims, motion allowed, and a rim to light. */
  private lights(event: PointerEvent): boolean {
    if (event.pointerType === 'touch' || typeof window.matchMedia !== 'function') {
      return false
    }
    if (!window.matchMedia(FINE).matches || window.matchMedia(STILL).matches) {
      return false
    }
    const rim = getComputedStyle(this.host).getPropertyValue('--helix-material-rim').trim()
    return this.host.hasAttribute('material') && rim !== '' && rim !== 'none'
  }

  private readonly enter = (event: PointerEvent): void => {
    this.lit = this.lights(event)
    this.move(event)
  }

  private readonly move = (event: PointerEvent): void => {
    if (!this.lit) {
      return
    }
    const box = this.host.getBoundingClientRect()
    this.x = event.clientX - box.left
    this.y = event.clientY - box.top
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      /* Where the light is, in pixels from the panel's top left corner. */
      this.host.style.setProperty('--_stage-panel-light-x', `${Math.round(this.x)}px`)
      this.host.style.setProperty('--_stage-panel-light-y', `${Math.round(this.y)}px`)
    })
  }

  private readonly leave = (): void => {
    this.lit = false
    this.clear()
  }

  private clear(): void {
    if (this.frame) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    }
    this.host.style.removeProperty('--_stage-panel-light-x')
    this.host.style.removeProperty('--_stage-panel-light-y')
  }
}
