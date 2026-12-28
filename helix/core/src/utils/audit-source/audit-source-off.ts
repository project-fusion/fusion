import type { auditSource as audit, auditData as auditShape } from './audit-source.js'

/**
 * The missing-table warning in a production build: nothing.
 *
 * `#audit-source` resolves here unless the bundler or runtime asks for the
 * `development` condition, so a production build carries none of the audit's
 * code. The signature is the audit's, so a call site reads the same in both
 * builds. See `audit-source.ts`.
 */
export const auditSource: typeof audit = () => {}

/** The malformed-data warning in a production build: nothing. */
export const auditData: typeof auditShape = () => {}

/** The time axis warning in a production build: nothing. See `audit-source.ts`. */
export const auditTimes = (_host: HTMLElement): void => {}

/** The unread reference line warning in a production build: nothing. See `audit-source.ts`. */
export const auditReferences = (_host: HTMLElement, _entry: string): void => {}
