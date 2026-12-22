import { initTheme, type ThemeEngine } from '@fusion.dev/helix-theme'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  forgetSiteTheme,
  isChanged,
  paintSiteTheme,
  plainCss,
  readSiteTheme,
  SHIPPED,
  THEME_SELECTOR,
  type ThemeSettings,
  writeSiteTheme,
} from '@/utils/site-theme/site-theme'
import { accentFrom, INITIAL, SITE_ACCENT } from '@/utils/theme-defaults/theme-defaults'
import { THEME_ENGINE } from '@/utils/theme-engine/theme-engine'

/** What the engine made of a brand, for the controls to show. */
interface Derived {
  /** Roles too close to tell apart. Empty is the good case. */
  collisions: readonly string[]
  /** Both modes as one block, which is what the page is painted with. */
  css: string
  /** The saturation slider's track, in the palette it controls. */
  saturation: string
  /** Pairs it could not clear. Empty is the good case. */
  violations: readonly string[]
}

const derive = (
  engine: ThemeEngine,
  settings: ThemeSettings,
  scheme: 'dark' | 'light',
): Derived => {
  const accent = accentFrom(settings.accentHue)
  /* **Both modes in one call**, so the page follows the site's mode on every
     page without the engine: the block is a `light-dark()` pair per color. */
  const modes = engine.deriveModes(
    {
      ...(accent ? { accent } : {}),
      brand: settings.brand,
      chroma: { scale: settings.chromaScale / 100 },
      contrastTarget: INITIAL.contrastTarget,
      density: settings.density / 100,
      font: { base: INITIAL.textBase, scale: INITIAL.textScale / 100 },
      material: { blur: INITIAL.blur, opacity: INITIAL.translucency / 100 },
      radius: settings.radius / 100,
      separation: {
        floating: INITIAL.floating as 'border' | 'fill' | 'shadow',
        surface: INITIAL.surface,
      },
      status: { allowance: INITIAL.allowance, harmony: INITIAL.harmony / 100 },
    },
    [THEME_SELECTOR],
  )
  const theme = modes[scheme]

  /* The engine measures every pair it derives and reports what it could not
     clear, and that report is returned rather than dropped: a palette anybody
     can generate is not interesting, and a palette that says which of its own
     pairs are legible is. */
  const primary = theme.tokens.find((token) => token.name === 'color-primary')

  return {
    collisions: theme.collisions ?? [],
    css: modes.css[THEME_SELECTOR] ?? '',
    /* **The track is painted with the palette it controls.** */
    saturation: primary
      ? `linear-gradient(to right, oklch(${primary.value.lightness} 0 ${primary.value.hue}), oklch(${primary.value.lightness} ${primary.value.chroma} ${primary.value.hue}))`
      : '',
    violations: (theme.violations ?? []).map((violation) => String(violation)),
  }
}

/** Saturation's track while no brand is picked, in the accent it controls. */
const PLAIN_SATURATION = `linear-gradient(to right, oklch(${SITE_ACCENT.lightness} 0 ${SITE_ACCENT.hue}), oklch(${SITE_ACCENT.lightness} ${SITE_ACCENT.chroma} ${SITE_ACCENT.hue}))`

/**
 * What the site is currently showing.
 */
const readSiteScheme = (): 'dark' | 'light' => {
  if (typeof document === 'undefined') {
    return 'light'
  }
  const chosen = document.documentElement.dataset.colorMode
  if (chosen === 'dark' || chosen === 'light') {
    return chosen
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * The reader's own theme for the site, and what the engine made of it.
 *
 * **A control changes only what it names.** Until a reader picks a brand the
 * page is the shipped stylesheet with a seed or two over it (`plainCss`), and
 * the engine derives nothing: it once derived a palette from a blue the panel
 * opened with, so moving Corner radius turned every ink button blue. With a
 * brand, the engine's palette is the brand's, and the rest go into it.
 *
 * **The engine loads where it is needed**: once the controls are `open`, or on
 * any page while a brand is kept, whose palette is derived again there so it
 * holds every token this build has.
 *
 * **Nothing is painted until a reader moves something**, so a page opens in
 * exactly what the stylesheet ships. A theme kept from an earlier visit is
 * already on the root by then: the layout's script puts it there before the
 * first paint.
 */
export function useSiteTheme(open: boolean) {
  const [engine, setEngine] = useState<ThemeEngine | null>(null)
  const [settings, setSettings] = useState<ThemeSettings>(SHIPPED)
  /** Whether a kept theme has been read, before which nothing is written. */
  const [read, setRead] = useState(false)
  /** Whether a reader has a theme of their own, which is what a reset forgets. */
  const touched = isChanged(settings)
  /* Light for hydration, which is what the server rendered, then the site's
     mode. The theme holds both; this is the one the controls describe. */
  const [scheme, setScheme] = useState<'dark' | 'light'>('light')

  useEffect(() => {
    const stored = readSiteTheme()
    if (stored) {
      setSettings(stored.settings)
    }
    setRead(true)
  }, [])

  const wanted = open || settings.brand !== ''
  useEffect(() => {
    if (!wanted) {
      return
    }
    let live = true
    initTheme(THEME_ENGINE)
      .then((loaded) => {
        if (live) {
          setEngine(loaded)
        }
      })
      /* Said, because an engine that fails to load leaves controls that move
         and a page that does not. */
      .catch((reason: unknown) => {
        console.error('theme engine failed to load', reason)
      })
    return () => {
      live = false
    }
  }, [wanted])

  /* The site's mode, from both of its sources: the attribute a reader sets, and
     the operating system's answer where none is set. */
  useEffect(() => {
    const follow = () => setScheme(readSiteScheme())
    const modes = new MutationObserver(follow)
    modes.observe(document.documentElement, {
      attributeFilter: ['data-color-mode'],
      attributes: true,
    })
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    follow()
    query.addEventListener('change', follow)
    return () => {
      modes.disconnect()
      query.removeEventListener('change', follow)
    }
  }, [])

  /* One derivation, for the controls and the page, so the two cannot drift
     apart. */
  const derived = useMemo(
    () => (engine && settings.brand ? derive(engine, settings, scheme) : null),
    [engine, scheme, settings],
  )

  useEffect(() => {
    if (!read) {
      return
    }
    if (!touched) {
      forgetSiteTheme()
      return
    }
    const css = settings.brand ? derived?.css : plainCss(settings)
    /* The engine is still on its way, and the layout has put the kept theme on
       the page already. */
    if (css === undefined) {
      return
    }
    paintSiteTheme(css, settings.brand)
    /* **Kept at the moment it is painted**, so what comes back is what was on
       the screen. */
    writeSiteTheme({ css, settings })
  }, [derived, read, settings, touched])

  const change = useCallback((next: Partial<ThemeSettings>) => {
    setSettings((current) => ({ ...current, ...next }))
  }, [])

  const reset = useCallback(() => setSettings(SHIPPED), [])

  return {
    change,
    /** The engine's report on the brand's palette, and nothing without a brand. */
    report: derived,
    reset,
    saturation: derived?.saturation ?? PLAIN_SATURATION,
    settings,
    touched,
  }
}
