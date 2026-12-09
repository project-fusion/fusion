import type { auditGlass as audit, auditClear as clear } from './audit-glass.js'

/**
 * The liquid glass warning in a production build: nothing.
 *
 * `#audit-glass` resolves here unless the bundler or runtime asks for the
 * `development` condition, so a production build carries none of the
 * warning's code. The signature is the warning's, so a call site reads the
 * same in both builds. See `audit-glass.ts`.
 */
export const auditGlass: typeof audit = () => {}

/** The clear-on-text warning in a production build: nothing. See `audit-glass.ts`. */
export const auditClear: typeof clear = () => {}
