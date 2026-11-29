import { html, nothing, type TemplateResult } from 'lit'
import type { SheetPresentation } from './sheet-controller.js'

/**
 * A sheet's backdrop or its grip, for the host's render, drawn while the host
 * can open as a sheet and nothing while its `presentation` is `popover`.
 *
 * - `backdrop`, drawn before the surface: a `popover="manual"` box, which the
 *   browser keeps hidden until `SheetController` shows it, so a server's
 *   markup needs no `hidden` on it.
 * - `grip`, drawn first inside the surface: the bar a finger drags the sheet
 *   down by, hidden from a screen reader, which closes the host with its own
 *   gestures, and hidden while the host opens as a popover.
 *
 * **An id as well as a part**, which is what a family's sheet entry selects
 * on: a stylesheet the host adopts has no component of its own, so a part
 * named there is one nothing can check the host renders.
 */
export const drawSheet = (
  part: 'backdrop' | 'grip',
  presentation: SheetPresentation,
  shown: boolean,
): TemplateResult | typeof nothing => {
  if (presentation === 'popover') {
    return nothing
  }
  return part === 'backdrop'
    ? html`<div part="backdrop" id="backdrop" popover="manual" aria-hidden="true"></div>`
    : html`<div part="grip" id="grip" aria-hidden="true" ?hidden=${!shown}></div>`
}
