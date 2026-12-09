import { reportRuntime } from '../report-runtime/report-runtime.js'

/** Whether the page has been told, so it is told once in its life. */
let reported = false

/** The warning for a page that still asks for liquid glass. */
export const LIQUID_MESSAGE =
  'data-glass="liquid" no longer does anything, so remove the attribute: glass itself draws ' +
  'the brightness and the press that liquid glass drew. A theme that wants the lit rim sets ' +
  '--helix-material-rim, --helix-material-rim-width and --helix-material-highlight.'

/**
 * Reports a page that sets `data-glass="liquid"`, which drew liquid glass
 * until glass took what it drew, on December 7, 2026. The attribute was in the
 * docs, so it stays a no-op for one release and says so here; the release
 * after removes this.
 *
 * **In a development build only**, as `missing-name` is. Core imports it as
 * `#audit-glass`, which `package.json` resolves here under the `development`
 * condition and to `audit-glass-off.ts`, which does nothing, everywhere else.
 */
export const auditGlass = (): void => {
  if (reported || typeof document === 'undefined') {
    return
  }
  if (!document.querySelector('[data-glass="liquid"]')) {
    return
  }
  reported = true
  reportRuntime({ kind: 'deprecated', message: LIQUID_MESSAGE })
}

/** The text surfaces told already, so each is told once. */
const clearReported = new Set<string>()

/** The warning for a text surface given `material="clear"`. */
export const clearMessage = (tag: string): string =>
  `<${tag}> drew material="clear" as glass: clear is for controls over a photo or a video, ` +
  'and a surface that holds text takes glass, so its words keep a ground. Set material="glass".'

/**
 * Reports a text surface given `material="clear"`, which it draws as glass
 * (the owner's ruling, December 9, 2026). Once for each tag.
 *
 * **In a development build only**, as the liquid glass warning is.
 */
export const auditClear = (tag: string): void => {
  if (clearReported.has(tag)) {
    return
  }
  clearReported.add(tag)
  reportRuntime({ kind: 'clear-on-text', message: clearMessage(tag) })
}
