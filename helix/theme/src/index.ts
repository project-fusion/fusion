/**
 * The theme engine, reached from JavaScript.
 *
 * **One implementation, two distributions.** The derivation is Rust: it is a
 * search, and `fitToGamut` is a twenty-step bisection while
 * `lightnessForContrast` searches too, so iteration count, bisection order and
 * float arithmetic are implementation choices. Two implementations of that
 * disagree by construction rather than by accident, which is why this package
 * stopped being an engine and became a way to reach one.
 *
 * **It has to be awaited, and there is no way around that.** WebAssembly
 * instantiates asynchronously, so a module-level `deriveTheme` would either
 * block or throw for anybody who called it before the module landed. Handing the
 * engine back from `initTheme` makes the fact unavoidable rather than a runtime
 * error somebody meets in production: you cannot hold a `ThemeEngine` without
 * having waited for one.
 *
 * ```ts
 * // The URL you serve the package's `wasm/fusion_helix_theme_bg.wasm` from,
 * // or the file's bytes in Node.
 * const engine = await initTheme(wasmUrl)
 * const { css } = engine.deriveModes({ brand: '#3b82f6' }, [':root'])
 * document.head.append(Object.assign(document.createElement('style'), {
 *   textContent: css[':root'],
 * }))
 * ```
 */
import initWasm, { derive, deriveModes, hexToOklch as readHex } from '../wasm/fusion_helix_theme.js'
import type { DerivedModes, DerivedTheme, Oklch, ThemeIntent } from './types.js'

export type {
  Color,
  DerivedModes,
  DerivedTheme,
  DerivedToken,
  Oklch,
  Pairing,
  PairingRequest,
  Relation,
  Seed,
  StatusSeed,
  ThemeIntent,
} from './types.js'

/**
 * A derived theme's colors as plain hex values, by token name, for a place that
 * reads no custom properties, such as an email.
 *
 * ```ts
 * const { dark, light } = engine.deriveModes({ brand: '#0b3d91' })
 * const ink = plainColors(light, ['color-foreground', 'color-primary'])
 * // ink['color-primary'] is '#0b3d91'
 * ```
 *
 * Read `violations` on the theme first: a color you pinned may miss its
 * contrast target.
 *
 * @throws when the theme has no color by one of the names, which a template
 * would otherwise write out as `undefined`.
 */
export function plainColors<Name extends string>(
  theme: DerivedTheme,
  names: readonly Name[],
): Record<Name, string> {
  const colors = new Map(theme.tokens.map((token) => [token.name, token.hex]))
  return Object.fromEntries(
    names.map((name) => {
      const hex = colors.get(name)
      if (hex === undefined) {
        throw new Error(
          `${name} is not a color this theme has. It has ${[...colors.keys()].join(', ')}`,
        )
      }
      return [name, hex]
    }),
  ) as Record<Name, string>
}

/** A loaded engine. */
export interface ThemeEngine {
  /**
   * Derives a theme, and renders it under each selector asked for.
   *
   * One mode, the intent's `scheme`, which is light when it names none. For a
   * page with both modes, `deriveModes` derives each and renders them as one
   * block.
   *
   * @throws when the engine refuses the intent, which it does for anything that
   * would produce a palette reporting itself clean without having been measured,
   * or a block CSS cannot read: an unreadable brand, accent or pinned status, a
   * non-finite number, one outside the range it is meaningful in, or a namespace
   * that is not a token prefix.
   */
  derive(intent: ThemeIntent, selectors?: readonly string[]): DerivedTheme
  /**
   * Derives a theme in both modes, and renders them as one block under each
   * selector asked for, every color a `light-dark()` pair, which is how the
   * shipped stylesheet writes its tokens. The intent's `scheme` is set aside.
   *
   * For a site with both modes, which otherwise derived twice and merged the
   * blocks by hand. Each mode's theme comes back too, so a finding in either is
   * still read.
   *
   * @throws when the engine refuses the intent in either mode.
   */
  deriveModes(intent: ThemeIntent, selectors?: readonly string[]): DerivedModes
  /**
   * Reads a hex color into its OKLCH components.
   *
   * @throws when the string is not a hex color. Returning a `NaN` triple
   * instead is worse: every comparison against it is false, so a color that
   * could not be read travels onward looking like one.
   */
  hexToOklch(hex: string): Oklch
}

/**
 * Where the module is fetched from.
 *
 * **Required, because every default was wrong for somebody.** The obvious one,
 * `new URL('fusion_helix_theme_bg.wasm', import.meta.url)`, is what the generated
 * loader does and it works for neither caller here: Turbopack reads it as a
 * module specifier and fails the build with "Can't resolve
 * 'fusion_helix_theme_bg.wasm'", and Node's `fetch` refuses a `file:` URL outright.
 * Reading the file here instead would put a `node:fs` import into a package
 * whose purpose is to run in a browser.
 *
 * So the one thing a WebAssembly consumer genuinely has to decide, how the
 * module gets delivered, is asked rather than guessed. A browser passes the URL
 * it serves it from; Node passes the bytes.
 */
export type Source = BufferSource | Response | URL | string

let loading: Promise<ThemeEngine> | undefined

/**
 * Throws on the first number that is not finite, naming the field it is in.
 *
 * **`JSON.stringify` writes `NaN` and `Infinity` as `null`**, and the engine
 * reads `null` as a field left unset, so a `NaN` density would derive the
 * default spacing and report the theme clean. The engine refuses a non-finite
 * number it is handed, and this is the one place such a number can still be
 * seen.
 */
function finite(value: unknown, at: string): void {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error(`${at} must be a finite number, received ${value}`)
  }
  if (typeof value !== 'object' || value === null) {
    return
  }
  const list = Array.isArray(value)
  for (const [key, inner] of Object.entries(value)) {
    finite(inner, list ? `${at}[${key}]` : at === '' ? key : `${at}.${key}`)
  }
}

/** The intent as the engine reads it. */
function written(intent: ThemeIntent): string {
  finite(intent, '')
  return JSON.stringify(intent)
}

/**
 * Loads the engine, once.
 *
 * **The promise is cached rather than the result**, so two callers racing at
 * startup get one instantiation and both wait on it. Caching the resolved value
 * instead would let the second call start a second download before the first
 * finished.
 *
 * **A load that fails is not kept.** Every caller already waiting on it gets
 * the failure, and the next call loads again, so a retry with the right source
 * can succeed.
 */
export function initTheme(source: Source): Promise<ThemeEngine> {
  loading ??= initWasm({ module_or_path: source })
    .then(() => ({
      derive: (intent: ThemeIntent, selectors: readonly string[] = []): DerivedTheme =>
        JSON.parse(derive(written(intent), JSON.stringify(selectors))) as DerivedTheme,
      deriveModes: (intent: ThemeIntent, selectors: readonly string[] = []): DerivedModes =>
        JSON.parse(deriveModes(written(intent), JSON.stringify(selectors))) as DerivedModes,
      hexToOklch: (hex: string): Oklch => JSON.parse(readHex(hex)) as Oklch,
    }))
    .catch((failure: unknown) => {
      loading = undefined
      throw failure
    })
  return loading
}
