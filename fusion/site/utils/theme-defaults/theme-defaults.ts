/**
 * What a fresh builder starts as, stated once.
 */
import type { ThemeEngine, ThemeIntent } from '@fusion.dev/helix-theme'

/**
 * The selector the emitted block is written for.
 */
export const SCOPE = '[data-theme="preview"]'

/** The motion characters, plus the absence of one. */
export type Character = '' | 'gentle' | 'instant' | 'precise' | 'snappy' | 'springy'

/** What separates a surface from what is behind it. */
export type Mechanism = 'border' | 'fill' | 'shadow' | 'space'

/** Every value a reader can move, at rest. */
export interface Settings {
  accentHue: number
  allowance: number
  /** The figures band's own color, as a hex, or empty where the band is the page's. */
  band: string
  blur: number
  bodyFace: string
  /** The brand color, as a hex, or empty for none, which is the ink Helix ships. */
  brand: string
  chromaScale: number
  contrastTarget: number
  density: number
  displayFace: string
  floating: Mechanism
  /** A stylesheet that declares the brand's own faces, as an https URL, or empty. */
  fontCss: string
  harmony: number
  monoFace: string
  motion: Character
  /** The page's color in dark, as a hex. Pure black is the engine's own page. */
  pageDark: string
  /** The page's color in light, as a hex. Pure white is the engine's own page. */
  pageLight: string
  radius: number
  /** Which half a reader sees: the site's own mode, or light or dark whatever the site shows. */
  scheme: 'dark' | 'light' | 'site'
  surface: Mechanism
  textBase: number
  textScale: number
  translucency: number
}

export const INITIAL: Settings = {
  accentHue: 0,
  /* As far as the engine turns a status where it is told nothing. */
  allowance: 45,
  band: '',
  blur: 16,
  bodyFace: '',
  brand: '',
  chromaScale: 100,
  contrastTarget: 4.5,
  density: 100,
  displayFace: '',
  floating: 'shadow',
  fontCss: '',
  harmony: 50,
  monoFace: '',
  motion: '',
  pageDark: '#000000',
  pageLight: '#ffffff',
  radius: 50,
  scheme: 'site',
  surface: 'border',
  textBase: 14,
  textScale: 132,
  translucency: 100,
}

/**
 * The blue the site's theme panel, its showcase, and its share cards start from:
 * Fusion's blue, the accent seed `app/site.css` sets.
 *
 * **Its own constant, apart from `INITIAL`**, which is the builder's: the
 * builder starts from ink, the palette Helix ships, and the site is Fusion's,
 * which is blue.
 */
export const SITE_BRAND = '#3b82f6'

/**
 * The same blue as `site.css` seeds the accent with, for Saturation to scale
 * while no brand is picked. `site-theme.pure.spec.ts` holds the two together.
 */
export const SITE_ACCENT = { chroma: 0.19, hue: 258, lightness: 0.539 } as const

/** The stack a face becomes, so a fetch that has not landed still reads. */
const stack = (family: string, fallback: string): string =>
  family ? `"${family}", ${fallback}` : ''

/**
 * The accent an angle asks for, where none at all is the brand.
 *
 * **Not a relation at 0 degrees**, which the engine rotates out of the brand's
 * way and hands back as a near miss of it. The engine's own default is the
 * brand itself, reached by naming no accent, so a slider at rest names none.
 */
export function accentFrom(hue: number): ThemeIntent['accent'] {
  return hue % 360 === 0 ? undefined : { from: 'brand', rotate: hue }
}

/**
 * The intent these settings describe, in `site` where they follow the site:
 * the engine derives a light half or a dark one, so following the site is a
 * choice between them made where the site's mode is known. Light on the
 * server, which cannot know it.
 */
export function intentFrom(settings: Settings, site: 'dark' | 'light' = 'light'): ThemeIntent {
  const {
    accentHue,
    allowance,
    blur,
    bodyFace,
    brand,
    chromaScale,
    contrastTarget,
    density,
    displayFace,
    floating,
    harmony,
    monoFace,
    motion,
    pageDark,
    pageLight,
    radius,
    scheme,
    surface,
    textBase,
    textScale,
    translucency,
  } = settings
  /* An angle is measured from the brand, so with no brand there is nothing to
     turn, and the accent is the ink with the primary. */
  const accent = brand ? accentFrom(accentHue) : undefined

  /* **White and black are no page of its own**, so they leave `background`
     out: the fields always hold a color, and at rest they hold the page the
     engine draws without one. */
  const dark = pageDark !== INITIAL.pageDark ? pageDark : undefined
  const light = pageLight !== INITIAL.pageLight ? pageLight : undefined

  return {
    ...(accent ? { accent } : {}),
    ...(dark || light
      ? {
          background: {
            ...(dark ? { dark } : {}),
            ...(light ? { light } : {}),
          },
        }
      : {}),
    /* No brand is no key, which the engine reads as ink. */
    ...(brand ? { brand } : {}),
    chroma: { scale: chromaScale / 100 },
    contrastTarget,
    density: density / 100,
    ...(motion ? { motion: { character: motion } } : {}),
    font: {
      base: textBase,
      scale: textScale / 100,
      ...(bodyFace ? { body: stack(bodyFace, 'system-ui, sans-serif') } : {}),
      ...(displayFace ? { display: stack(displayFace, 'system-ui, sans-serif') } : {}),
      ...(monoFace ? { mono: stack(monoFace, 'ui-monospace, monospace') } : {}),
    },
    material: { blur, opacity: translucency / 100 },
    radius: radius / 100,
    scheme: scheme === 'site' ? site : scheme,
    separation: { floating: floating as 'border' | 'fill' | 'shadow', surface },
    /* Left out until the slider moves: the engine's own default turns further
       where a status keeps its meaning, and a number is held to. */
    status: {
      ...(allowance === INITIAL.allowance ? {} : { allowance }),
      harmony: harmony / 100,
    },
  }
}

/**
 * The bounds every numeric control answers to, stated once.
 *
 * The step is here for the same reason: a value is snapped to it on the way in,
 * so a URL saying `density=97` produces the 95 a reader could have reached
 * rather than a slider that can never show that number again.
 */
export const BOUNDS = {
  accentHue: { max: 360, min: 0, step: 15 },
  allowance: { max: 60, min: 0, step: 5 },
  blur: { max: 40, min: 0, step: 2 },
  chromaScale: { max: 100, min: 0, step: 5 },
  density: { max: 120, min: 80, step: 5 },
  harmony: { max: 100, min: 0, step: 10 },
  radius: { max: 150, min: 0, step: 10 },
  textBase: { max: 18, min: 12, step: 1 },
  textScale: { max: 160, min: 110, step: 2 },
  translucency: { max: 100, min: 40, step: 4 },
} as const

/** The contrast targets on offer, which are ratios rather than a range. */
export const CONTRASTS = [3, 4.5, 7] as const

/** The motion characters, in the order the select offers them. */
export const CHARACTERS: readonly Character[] = [
  '',
  'snappy',
  'gentle',
  'springy',
  'precise',
  'instant',
]

/** What may separate a surface in flow, and what may separate a floating one. */
export const SURFACES: readonly Mechanism[] = ['border', 'shadow', 'fill', 'space']
export const FLOATING: readonly Mechanism[] = ['shadow', 'border', 'fill']

/**
 * What a reader's URL carries, keyed by the field name the control already has.
 */
export type Params = Record<string, string | string[] | undefined>

/** One value, whatever a duplicated parameter did to it. */
const one = (raw: string | string[] | undefined): string | undefined =>
  Array.isArray(raw) ? raw[0] : raw

/** A number inside its own control's range, snapped to that control's step. */
const bounded = (
  raw: string | string[] | undefined,
  bounds: { max: number; min: number; step: number },
  fallback: number,
): number => {
  const value = Number(one(raw))
  if (one(raw) === undefined || one(raw) === '' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(value / bounds.step) * bounds.step))
}

/** A value that has to be one of a known set, or the shipped one. */
const oneOf = <T>(raw: string | string[] | undefined, set: readonly T[], fallback: T): T => {
  const value = set.find((member) => String(member) === one(raw))
  return value === undefined ? fallback : value
}

/**
 * A color, or the shipped one.
 */
const color = (raw: string | string[] | undefined, fallback: string): string => {
  const value = one(raw)
  return value && /^#?[0-9a-f]{6}$/i.test(value)
    ? `#${value.replace('#', '').toLowerCase()}`
    : fallback
}

/**
 * A family named by the reader, which is any name a stylesheet could declare:
 * letters, digits, spaces, hyphens and underscores, and no quote, which would
 * end the string the stack writes it into.
 */
const OWN_FACE = /^[\p{L}\p{N} _-]{1,64}$/u

/**
 * The stylesheet a link names for the brand's own faces, or none.
 *
 * **Only https, and written back as the URL parser writes it**, so a quote or
 * a bracket in the link arrives percent-encoded and cannot end the `@import`
 * it is placed in. Loaded in the preview's sandboxed frame and nowhere else.
 */
export const stylesheet = (raw: string | string[] | undefined): string => {
  const value = one(raw)
  if (!value) {
    return ''
  }
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

/**
 * A face, if it is one we offer or one the reader named.
 */
const face = (
  raw: string | string[] | undefined,
  mono: boolean,
  fallback: string,
  catalog: readonly (readonly [string, string, number])[],
): string => {
  const value = one(raw)
  if (value === undefined || value === '') {
    return fallback
  }
  /* **`!== 1` rather than `=== 0`.** The catalog's third field is a category,
     not a monospace flag: 1 is monospace and every other value is proportional,
     so a serif tested with `=== 0` would be refused as though it were mono. */
  if (catalog.some((row) => row[0] === value && (mono ? row[2] === 1 : row[2] !== 1))) {
    return value
  }
  /* **A family the catalog does not have is the reader's own**, served by the
     stylesheet they named, and kept where its name could be one. */
  return catalog.some((row) => row[0] === value) || !OWN_FACE.test(value) ? fallback : value
}

/**
 * The settings a link describes, with anything it got wrong left as shipped.
 *
 * Every field falls back on its own, so a link carrying one bad value loses
 * that value and keeps the rest. The alternative, refusing the whole query,
 * turns a typo into a theme somebody cannot open.
 */
export function settingsFrom(
  params: Params,
  catalog: readonly (readonly [string, string, number])[],
): Settings {
  return {
    accentHue: bounded(params.accent, BOUNDS.accentHue, INITIAL.accentHue),
    allowance: bounded(params.allowance, BOUNDS.allowance, INITIAL.allowance),
    band: color(params.band, INITIAL.band),
    blur: bounded(params['material-blur'], BOUNDS.blur, INITIAL.blur),
    bodyFace: face(params['body-face'], false, INITIAL.bodyFace, catalog),
    brand: color(params.brand, INITIAL.brand),
    chromaScale: bounded(params.chroma, BOUNDS.chromaScale, INITIAL.chromaScale),
    contrastTarget: oneOf(params.contrast, CONTRASTS, INITIAL.contrastTarget),
    density: bounded(params.density, BOUNDS.density, INITIAL.density),
    displayFace: face(params['display-face'], false, INITIAL.displayFace, catalog),
    floating: oneOf(params.floating, FLOATING, INITIAL.floating),
    fontCss: stylesheet(params['font-css']),
    harmony: bounded(params.harmony, BOUNDS.harmony, INITIAL.harmony),
    monoFace: face(params['mono-face'], true, INITIAL.monoFace, catalog),
    motion: oneOf(params.motion, CHARACTERS, INITIAL.motion),
    pageDark: color(params['page-dark'], INITIAL.pageDark),
    pageLight: color(params['page-light'], INITIAL.pageLight),
    radius: bounded(params.radius, BOUNDS.radius, INITIAL.radius),
    scheme: oneOf(params.scheme, ['site', 'light', 'dark'] as const, INITIAL.scheme),
    surface: oneOf(params.surface, SURFACES, INITIAL.surface),
    textBase: bounded(params['text-base'], BOUNDS.textBase, INITIAL.textBase),
    textScale: bounded(params['text-scale'], BOUNDS.textScale, INITIAL.textScale),
    translucency: bounded(params['material-opacity'], BOUNDS.translucency, INITIAL.translucency),
  }
}

/**
 * What a set of settings departs from the shipped ones by, as a query string.
 *
 * The caller passes an axis only when it is not the resting one: which context
 * and which layout lead is a fact about the generated lists rather than about a
 * theme, and this file does not know those lists.
 */
export function queryFrom(
  settings: Settings,
  preview: { context?: string; layout?: string } = {},
): string {
  const params = new URLSearchParams()
  const write = (key: string, value: number | string, shipped: number | string): void => {
    if (value !== shipped) {
      params.set(key, String(value))
    }
  }

  /* Alphabetical by key, so the same theme always produces the same link and
     two readers comparing URLs are comparing themes rather than orderings. */
  write('accent', settings.accentHue, INITIAL.accentHue)
  write('allowance', settings.allowance, INITIAL.allowance)
  write('band', settings.band, INITIAL.band)
  write('body-face', settings.bodyFace, INITIAL.bodyFace)
  write('brand', settings.brand, INITIAL.brand)
  write('chroma', settings.chromaScale, INITIAL.chromaScale)
  write('contrast', settings.contrastTarget, INITIAL.contrastTarget)
  write('density', settings.density, INITIAL.density)
  write('display-face', settings.displayFace, INITIAL.displayFace)
  write('floating', settings.floating, INITIAL.floating)
  write('font-css', settings.fontCss, INITIAL.fontCss)
  write('harmony', settings.harmony, INITIAL.harmony)
  if (preview.layout) {
    params.set('layout', preview.layout)
  }
  write('material-blur', settings.blur, INITIAL.blur)
  write('material-opacity', settings.translucency, INITIAL.translucency)
  write('mono-face', settings.monoFace, INITIAL.monoFace)
  write('motion', settings.motion, INITIAL.motion)
  write('page-dark', settings.pageDark, INITIAL.pageDark)
  write('page-light', settings.pageLight, INITIAL.pageLight)
  if (preview.context) {
    params.set('preview', preview.context)
  }
  write('radius', settings.radius, INITIAL.radius)
  write('scheme', settings.scheme, INITIAL.scheme)
  write('surface', settings.surface, INITIAL.surface)
  write('text-base', settings.textBase, INITIAL.textBase)
  write('text-scale', settings.textScale, INITIAL.textScale)

  return params.toString()
}

/**
 * A theme derived from an intent, and why its page was set aside where the
 * engine refused it.
 *
 * **A page no ink can be read on is refused, and the builder keeps going
 * without it**: the engine throws, and a page that threw on the server or on
 * a keystroke showed nothing at all. Derived again without `background`, so
 * the rest of the theme still shows, and the reason is handed back for the
 * field to say.
 */
export function deriveOr(
  engine: ThemeEngine,
  intent: ThemeIntent,
  selectors: readonly string[],
): { refused?: string; theme: ReturnType<ThemeEngine['derive']> } {
  try {
    return { theme: engine.derive(intent, selectors) }
  } catch (error) {
    if (!intent.background) {
      throw error
    }
    const { background: _, ...rest } = intent
    return {
      refused: error instanceof Error ? error.message : String(error),
      theme: engine.derive(rest, selectors),
    }
  }
}

/** The selector a colored band's block is written for. */
export const BAND = '[data-band]'

/** What a colored band is drawn with: its own theme, or why there is none. */
export type Band =
  | { refused: string }
  | { scheme: 'dark' | 'light'; theme: ReturnType<ThemeEngine['derive']> }

/**
 * **A band of its own color is a theme of its own**, derived from the same
 * intent with the band's color as its page, and written for `[data-band]`
 * under the scope as well as on its own.
 *
 * **Dark where white text reads better on it, and light where black does**,
 * by WCAG's ratio of each against it: a deep teal band is a dark theme on a
 * light page, and a pale peach one stays light. A band no text can be read on
 * is refused, as a page is, and the reason is handed back.
 */
export function bandTheme(engine: ThemeEngine, intent: ThemeIntent, band: string): Band {
  /* A gray's luminance is its OKLab lightness cubed, near enough for a choice
     between two inks: the engine measures the one it picks. */
  const luminance = engine.hexToOklch(band).lightness ** 3
  const scheme = 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? 'dark' : 'light'
  try {
    return {
      scheme,
      theme: engine.derive(
        { ...intent, background: { ...intent.background, [scheme]: band }, scheme },
        [`${SCOPE} ${BAND}`, BAND],
      ),
    }
  } catch (error) {
    return { refused: error instanceof Error ? error.message : String(error) }
  }
}
