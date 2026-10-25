'use client'
import type { HelixColorInput } from '@fusion.dev/helix'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BrandField } from '@/components/brand-field/brand-field'
import { usePhone } from '@/hooks/use-phone/use-phone'
import { useSiteTheme } from '@/hooks/use-site-theme/use-site-theme'
import { type ColorMode, COLOR_MODE_KEY as STORAGE_KEY } from '@/utils/color-mode/color-mode'

import { MOTION_KEY, type Motion } from '@/utils/motion/motion'
import { applyPlatform, PLATFORM_KEY, type Platform } from '@/utils/platform/platform'

const TIER_KEY = 'fusion-api-tier'

/**
 * Applies a color mode to the document.
 *
 * `system` removes the attribute rather than writing a resolved value, so the
 * page keeps following the OS afterwards. Writing "light" because the OS is
 * light right now would freeze it there the moment the OS changed.
 */
const apply = (mode: ColorMode): void => {
  if (mode === 'system') {
    delete document.documentElement.dataset.colorMode
    return
  }
  document.documentElement.dataset.colorMode = mode
}

/**
 * Puts the motion choice on the document, where the page's moving light reads it.
 */
const applyMotion = (motion: Motion): void => {
  if (motion === 'on') {
    delete document.documentElement.dataset.motion
    return
  }
  document.documentElement.dataset.motion = motion
}

/**
 * What the engine found when it measured the reader's palette, as one line.
 *
 * Roles that came out close to one another are the theme builder's to report: a
 * reader here picked a color for the page and has no role to change.
 */
const contrastResult = ({ violations }: { violations: readonly string[] }): string => {
  if (violations.length > 0) {
    return 'Some text is hard to read in this color'
  }
  return 'Text is readable in this color'
}

interface Props {
  onOpenChange: (open: boolean) => void
  open: boolean
}

/**
 * The preferences drawer.
 */
export function PreferencesDrawer({ onOpenChange, open }: Props) {
  const [mode, setMode] = useState<ColorMode>('system')
  const [motion, setMotion] = useState<Motion>('on')
  const [platform, setPlatform] = useState<Platform>('web')

  // Read after mount. The server has no localStorage, so choosing a mode during
  // render would make the first paint disagree with the stored choice.
  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY) as ColorMode | null
    if (stored) {
      setMode(stored)
      apply(stored)
    }
    if (window.localStorage.getItem(MOTION_KEY) === 'off') {
      setMotion('off')
    }
    /* The pre-paint script has already put it on the document, as it does the
       motion choice, so this only sets the control to match. */
    if (window.localStorage.getItem(PLATFORM_KEY) === 'native') {
      setPlatform('native')
    }
    const storedTier = window.localStorage.getItem(TIER_KEY) as ApiTier | null
    const asked = new URLSearchParams(window.location.search).get('tier')
    if (storedTier) {
      setTier(storedTier)
      if (asked !== 'headless' && asked !== 'styled') {
        applyTier(storedTier)
      }
    }
  }, [])

  /**
   * Follows the attribute, because this panel is not the only thing that sets it.
   */
  useEffect(() => {
    const follow = () => {
      const attr = document.documentElement.dataset.colorMode
      setMode(attr === 'dark' || attr === 'light' ? attr : 'system')
    }
    const modes = new MutationObserver(follow)
    modes.observe(document.documentElement, {
      attributeFilter: ['data-color-mode'],
      attributes: true,
    })
    return () => modes.disconnect()
  }, [])

  const choose = (next: ColorMode) => {
    setMode(next)
    apply(next)
    window.localStorage.setItem(STORAGE_KEY, next)
  }

  const phone = usePhone()
  const theme = useSiteTheme(open)
  const { change, report } = theme
  const brandField = useRef<HelixColorInput | null>(null)
  /* What the field holds may be no brand, as a gray or half a hex is, and Reset
     takes that out too. */
  const [entered, setEntered] = useState(false)
  const setBrand = useCallback((brand: string) => change({ brand }), [change])

  /* A page opens it too, as the home page's Make It Yours does. */
  useEffect(() => {
    const show = () => onOpenChange(true)
    window.addEventListener(PREFERENCES_EVENT, show)
    return () => window.removeEventListener(PREFERENCES_EVENT, show)
  }, [onOpenChange])

  const chooseMotion = (next: Motion) => {
    setMotion(next)
    applyMotion(next)
    window.localStorage.setItem(MOTION_KEY, next)
  }

  const chooseTier = (next: ApiTier) => {
    setTier(next)
    applyTier(next)
    window.localStorage.setItem(TIER_KEY, next)
  }

  const choosePlatform = (next: Platform) => {
    setPlatform(next)
    applyPlatform(document.documentElement, next)
    window.localStorage.setItem(PLATFORM_KEY, next)
  }

  return (
    /* **The Menu drawer's material, opaque**, because Preferences opens from it
       and stands where it stood: in glass the same size and edge read as a
       second kind of panel, and in dark it composited to #090909 over the
       black page, darker than a card (round 18). The command palette keeps its
       glass; it opens over the page, not in place of another panel. */
    <helix-drawer
      class={styles.drawer}
      dismissible
      label="Preferences"
      onhelix-before-close={() => onOpenChange(false)}
      onhelix-before-open={() => onOpenChange(true)}
      open={open}
      placement={phone ? 'bottom' : 'end'}
    >
      {/* The title in the header beside the close control, as the Menu drawer
          has it. */}
      <span slot="header">Preferences</span>
      {/* No `align="start"`. It shrink wraps every child to its own content, so
          each toggle group comes out as wide as its three words. Stretch is the
          default and is what a column of fields wants: they share an edge, and a
          group that fills its column has segments wide enough to read. */}
      <helix-flex direction="column" gap="lg">
        {/* The label and the line under it are the control's own, not `Text`
            elements placed around it: `MixinField` exists so the spacing is not
            a guess at what every other field does, and so the group is named
            once rather than visibly and again through `aria-label`. */}
        <helix-toggle-group
          label="Color mode"
          layout="even"
          onChange={(event) => choose(event.currentTarget.value as ColorMode)}
          value={mode}
        >
          <helix-toggle value="system">System</helix-toggle>
          <helix-toggle value="light">Light</helix-toggle>
          <helix-toggle value="dark">Dark</helix-toggle>
        </helix-toggle-group>

        <BrandField
          brand={theme.settings.brand}
          entered={entered}
          field={brandField}
          inline={phone}
          key={phone ? 'inline' : 'popover'}
          onBrand={setBrand}
          onEntered={setEntered}
        />

        <helix-slider
          {...BOUNDS.chromaScale}
          label="Saturation"
          name="chroma"
          onInput={(event) => change({ chromaScale: Number(event.currentTarget.value) })}
          show-value
          style={{ '--slider-track-image': theme.saturation }}
          value={String(theme.settings.chromaScale)}
        ></helix-slider>

        <helix-slider
          {...BOUNDS.radius}
          label="Corner radius"
          name="radius"
          onInput={(event) => change({ radius: Number(event.currentTarget.value) })}
          show-value
          value={String(theme.settings.radius)}
        ></helix-slider>

        {/* **What the engine reports is its failures**, so that is what this
            says, and never a count of the pairs that pass. It speaks for a
            brand's palette, so with no brand it says nothing. Reset stays in place
            and goes inactive, so nothing under it moves as a reader drags, and
            the press that makes it inactive hands its focus to the field. */}
        <helix-flex align-items="center" gap="sm" justify-content="between">
          <helix-text emphasis="muted" role="status">
            {report ? contrastResult(report) : ''}
          </helix-text>
          <helix-button
            disabled={(!theme.touched && !entered) || undefined}
            emphasis="subtle"
            onClick={() => {
              theme.reset()
              if (brandField.current) {
                brandField.current.value = SITE_BRAND
              }
              setEntered(false)
              brandField.current?.focus()
            }}
          >
            Reset
          </helix-button>
        </helix-flex>

        {/* **The way to stop the light behind a page**, which moves on its own
            for as long as the page is open. Here, where the reader can reach
            it from any page, rather than as a button over the light itself.
            The device's reduced-motion setting stills it whatever this says. */}
        <helix-toggle-group
          label="Background motion"
          layout="even"
          onChange={(event) => chooseMotion(event.currentTarget.value as Motion)}
          value={motion}
        >
          <helix-toggle value="on">On</helix-toggle>
          <helix-toggle value="off">Off</helix-toggle>
        </helix-toggle-group>

        {/* **Beside the API tier, because it is the other axis of the same
            reference.** A family Helix does not draw natively keeps its web
            reference under Native. */}
        <helix-toggle-group
          hint="Native shows the React Native API."
          label="Platform"
          onChange={(event) => choosePlatform(event.currentTarget.value as Platform)}
          value={platform}
        >
          <helix-toggle value="web">Web</helix-toggle>
          <helix-toggle value="native">Native</helix-toggle>
        </helix-toggle-group>

        {/* Headless first, styled second, which is the order the tiers are in:
            styled extends headless, so reading left to right is reading
            outward. The default is still styled, that being the tier almost
            everyone consumes; where a control sits in a row and which of its
            values is the resting one are different questions. */}
        <helix-toggle-group
          label="API reference"
          onChange={(event) => chooseTier(event.currentTarget.value as ApiTier)}
          value={tier}
        >
          <helix-toggle value="headless">Headless</helix-toggle>
          <helix-toggle value="styled">Styled</helix-toggle>
        </helix-toggle-group>

        {/*
         * *Only when there is one, because a reset with nothing to reset is a
         *             control that reports the feature rather than offering it.** A reader
         *             who has never touched the theme controls should not have to work out
         *             what "site theme" means here to conclude it does not concern them.
         */}
        {themed && (
          <helix-flex direction="column" gap="xs">
            <helix-text scale="label">Site theme</helix-text>
            {/* **`subtle` rather than `outlined`, which light mode decided.** On
                the drawer's near-white ground an outlined control is a hairline
                and a transparent fill: the button reads as a disabled slab
                rather than as something to press, which is the whole of what it
                is here. A subtle fill gives it a surface of its own to sit on,
                and it is what the toggle groups above already stand on. */}
            <helix-button
              emphasis="subtle"
              onClick={() => {
                forgetSiteTheme()
                setThemed(false)
              }}
            >
              Reset to the default palette
            </helix-button>
          </helix-flex>
        )}
      </helix-flex>
    </helix-drawer>
  )
}
