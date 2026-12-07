import { reportRuntime } from '../report-runtime/report-runtime.js'

/** Whether the page has been told, so it is told once in its life. */
let reported = false

/** The warning for a page that still asks for liquid glass. */
export const LIQUID_MESSAGE =
  'data-glass="liquid" no longer does anything: glass itself now draws the lit rim, the ' +
  'brightness and the press that liquid glass drew, so remove the attribute. A theme that ' +
  'wants plain glass sets --helix-material-rim to none and --helix-material-rim-width to 0.'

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
