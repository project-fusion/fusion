import { howToRegister } from '../how-to-register/how-to-register.js'
import { reportRuntime } from '../report-runtime/report-runtime.js'
import type {
  auditChildren as audit,
  auditColumns as columns,
  auditEntry as entry,
} from './audit-children.js'

/** The missing tags already reported, so each is reported once a page. */
const reported = new Set<string>()

/**
 * How long, in milliseconds, a production page has to register a child before
 * it counts as missing: long enough for a chunk an app imports later.
 */
const LATE = 5000

/**
 * The unregistered-child warning in a production build: asked once, `LATE`
 * milliseconds after the container connects.
 *
 * **In every build, because a page with no bundler has no other.** A page that
 * imports Helix from a CDN takes the production files, and a Select whose
 * options were never imported read "No options" and sent no value, with
 * nothing in the console. The development build asks sooner, once the page is
 * quiet; this one keeps to a timer, since every page carries it.
 *
 * `#audit-children` resolves here unless the bundler or runtime asks for the
 * `development` condition. The signature is the audit's, so a call site reads
 * the same in both builds. See `audit-children.ts`.
 */
export const auditChildren: typeof audit = (host, part, entry, consequence, drawn = false) => {
  if (typeof window === 'undefined') {
    return
  }
  setTimeout(() => {
    const tier = (host.constructor as { tier?: string }).tier ?? 'helix-headless-'
    const tag = `${tier}${part}`
    if (
      reported.has(tag) ||
      !host.isConnected ||
      customElements.get(tag) ||
      !(drawn || host.querySelector(tag))
    ) {
      return
    }
    reported.add(tag)
    reportRuntime({
      kind: 'unregistered-part',
      message: `<${tag}> in <${host.localName}> is not registered, so ${consequence}. ${howToRegister({ entry, host: host.localName, tag, tier })}`,
      tag: host.localName,
    })
  }, LATE)
}

/** The development audit's wait, which nothing here takes. See `QUIET`. */
export const QUIET = 0

/** The missing-columns warning in a production build: nothing. See `auditColumns`. */
export const auditColumns: typeof columns = () => {}

/** The missing-entry warning in a production build: nothing. See `auditEntry`. */
export const auditEntry: typeof entry = () => {}
