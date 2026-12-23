/* The native runtime, as every React Native module of `@fusion.dev/helix` reads
   it: `@fusion.dev/helix-native`, an optional peer, so a web install never
   downloads it or React Native.

   **An app that lacks it is told which package to install.** The runtime is
   required inside a `try`, which Metro bundles as an optional dependency, so a
   React Native app without it builds, and the first Helix module it runs throws
   an error that names the package, in place of a module-not-found error that
   points into Helix's own files. Any other error the runtime throws as it loads
   is thrown as it was. */
import type * as Native from '@fusion.dev/helix-native'

declare const require: (id: string) => unknown

const PACKAGE = '@fusion.dev/helix-native'

const load = (): typeof Native => {
  try {
    return require('@fusion.dev/helix-native') as typeof Native
  } catch (error) {
    if (error instanceof Error && error.message.includes(PACKAGE)) {
      throw new Error(
        `@fusion.dev/helix draws its components on React Native with ${PACKAGE}, which this app does not have. Install it beside @fusion.dev/helix, as \`npx expo install ${PACKAGE}\`.`,
        { cause: error },
      )
    }
    throw error
  }
}

const native = load()

export const {
  Density,
  densityOf,
  FieldsetDisabled,
  followLink,
  HelixRoot,
  HelixTheme,
  hookPrefix,
  publishChartSource,
  regionNames,
  useInheritedText,
  useInMessage,
  useInsideHelixRoot,
  useLocale,
  useReducedMotion,
  useSection,
  useSlottedBox,
  useTarget,
  useTokens,
  useWrapWidth,
  warnWebTag,
  webOnly,
} = native

/* Typed by the runtime's own names, which a declaration file of this module
   can then write: inferred, their types reached a module inside the package. */
export const behaviorFor: typeof Native.behaviorFor = native.behaviorFor
export const element: typeof Native.element = native.element
export const vectorPackage: typeof Native.vectorPackage = native.vectorPackage

export type {
  DataTableHandle,
  Family,
  FieldHandle,
  FilesHandle,
  FilterInputHandle,
  HelixEvent,
  HelixRootProps,
  LogHandle,
  PlatformEvent,
  SectionAbout,
  Tokens,
  WindowHandle,
} from '@fusion.dev/helix-native'
