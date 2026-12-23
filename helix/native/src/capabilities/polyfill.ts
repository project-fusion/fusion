import { warnOnce } from '../render/shared-code'

/**
 * Says, in a development build, that `pkg` would fill `what`, which this engine
 * lacks, where the app has not installed it. Any other error its polyfill
 * throws is thrown as it was.
 */
export const missingPolyfill = (pkg: string, what: string, error: unknown): void => {
  if (!(error instanceof Error && error.message.includes(pkg))) {
    throw error
  }
  warnOnce(
    `this engine has no ${what}, and ${pkg} is not installed, so what it would write falls back as the capability says. Install it beside @fusion.dev/helix-native, as \`npx expo install ${pkg}\`, if the app shows them.`,
  )
}
