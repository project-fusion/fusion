import { bytesOf, contrastOf } from '../color-bytes/color-bytes.js'
import { type ColorMode, colorMode, onColorModeChange } from '../color-mode/color-mode.js'
import { reportRuntime } from '../report-runtime/report-runtime.js'

/**
 * The least contrast between Helix's text and the body before it is reported:
 * what large text and graphics need. A body whose color stays the same in both
 * modes on purpose, such as a mid blue, measures more in either.
 */
const LEAST = 3

/** The warning for a body Helix's text cannot be read on in one mode. */
export const pageModeMessage = (mode: ColorMode, contrast: number): string =>
  `The page is in ${mode} mode and its body is not: text measures ${contrast.toFixed(2)}:1 against it. ` +
  'A stylesheet sets `background` on `body` without following the mode. Remove that rule, ' +
  'or write `background: var(--helix-color-background)`.'

/** The modes already reported, so a page that switches back and forth says each once. */
const reported = new Set<ColorMode>()

/** Measures Helix's text against the body, and reports it where it cannot be read. */
const audit = async (mode: ColorMode): Promise<void> => {
  /* A body whose background fades to its new color is judged by that color. */
  await Promise.allSettled((document.body.getAnimations?.() ?? []).map((one) => one.finished))
  if (colorMode() !== mode) {
    return
  }
  const { backgroundColor, backgroundImage } = getComputedStyle(document.body)
  const page = bytesOf(backgroundColor)
  /* A picture or a see-through body says nothing about what is under the text. */
  if (reported.has(mode) || backgroundImage !== 'none' || page?.[3] !== 255) {
    return
  }
  const probe = document.createElement('span')
  probe.style.cssText = 'color:var(--helix-color-foreground);display:none'
  document.body.append(probe)
  const text = bytesOf(getComputedStyle(probe).color)
  probe.remove()
  const contrast = text ? contrastOf(text, page) : LEAST
  if (contrast < LEAST) {
    reported.add(mode)
    reportRuntime({
      kind: 'body-color-mode',
      message: pageModeMessage(mode, contrast),
      tag: 'body',
    })
  }
}

/**
 * Reports a page whose body stays light in dark mode, or dark in light mode,
 * each time the color mode changes.
 *
 * **A starter's stylesheet is the usual cause.** `create-next-app` colors
 * `body` by the operating system and loads after `helix.css`, so after a press
 * on Theme Toggle the controls turn dark and their labels are white on white.
 *
 * **Only after a change**, which is when the page's author is looking at it.
 * `auditSeed` starts this, so it is in a development build only.
 */
export const watchPageMode = (): void => {
  onColorModeChange((mode) => {
    void audit(mode)
  })
}
