'use client'

import type { HelixColorInput } from '@fusion.dev/helix'
import { type RefObject, useEffect } from 'react'
import { SITE_BRAND } from '@/utils/theme-defaults/theme-defaults'
import styles from './brand-field.module.css'
import { brandFrom } from './brand-from'

/** Brands to start from, far apart on the wheel. */
const PRESETS = '#3b82f6, #0b6e4f, #c2410c, #7c3aed, #be123c, #0f766e'

/** A hex still being typed that already reads as a shorter one, as `#3b8` does on the way to `#3b82f6`. */
const isPartial = (value: string): boolean => /^#?[\da-f]{3,4}$/i.test(value.trim())

/** Whether an event came from one of a picker's presets. */
const isPreset = (event: Event): boolean =>
  event.composedPath().some((node) => node instanceof Element && node.part.contains('swatch'))

/**
 * The brand color, typed, pasted, or picked.
 *
 * **Fusion's own blue until a reader picks one, and what it shows is not a
 * pick**: the page stays as it ships, its actions ink. `brand` is empty then,
 * and never compared with the blue, so a reader who picks that same blue gets
 * it. The two ways to pick it change nothing in the field, so the element sends
 * no event for either, and this listens for them itself: a press on its preset,
 * and the same color pasted over it.
 */
export function BrandField({
  brand,
  entered,
  field,
  inline,
  onBrand,
  onEntered,
}: {
  /** The brand a reader picked, and empty before they pick one. */
  brand: string
  /** Whether the field holds something other than what it rests on. */
  entered: boolean
  /** The field, for Reset to put back and hand focus to. */
  field: RefObject<HelixColorInput | null>
  /** Opens the picker in the page, under the field, where a floating one would cover what the reader is watching. */
  inline: boolean
  onBrand: (brand: string) => void
  /** Told whether the field holds something other than Fusion's blue, a color or not. */
  onEntered: (entered: boolean) => void
}) {
  /* The element owns its value once a reader is in it, so this writes only when
     the brand came from somewhere else: a kept theme, or a reset. */
  useEffect(() => {
    const el = field.current
    /* No value at all until the element's definition has loaded. */
    if (el && brandFrom(el.value ?? '') !== brand) {
      el.value = brand || SITE_BRAND
      onEntered(brand !== '')
    }
  }, [brand, field, onEntered])

  useEffect(() => {
    const el = field.current
    if (!el) {
      return
    }
    const read = (settled: boolean) => () => {
      /* Emptied and left, the field rests on the blue again, unpicked. */
      if (settled && el.value.trim() === '') {
        el.value = SITE_BRAND
        onEntered(false)
        onBrand('')
        return
      }
      onEntered(el.value !== SITE_BRAND)
      const next = brandFrom(el.value)
      if (next !== undefined && (settled || !isPartial(el.value))) {
        onBrand(next)
      }
    }
    const moving = read(false)
    const settled = read(true)
    const preset = (event: Event) => {
      if (isPreset(event)) {
        settled()
      }
    }
    /* On the way in, before the element drops a value it already holds. */
    const pasted = (event: Event) => {
      const [typed] = event.composedPath()
      if (typed instanceof HTMLInputElement && typed.value.trim() === el.value) {
        settled()
      }
    }
    el.addEventListener('input', moving)
    el.addEventListener('change', settled)
    el.addEventListener('click', preset)
    el.addEventListener('input', pasted, true)
    return () => {
      el.removeEventListener('input', moving)
      el.removeEventListener('change', settled)
      el.removeEventListener('click', preset)
      el.removeEventListener('input', pasted, true)
    }
  }, [field, onBrand, onEntered])

  return (
    <helix-color-input
      class={styles.field}
      default-value={SITE_BRAND}
      hint={
        brand || entered
          ? 'Paste or type a color, or pick one.'
          : 'Fusion’s own color. Paste, type, or pick another.'
      }
      inline={inline}
      label="Brand color"
      no-eyedropper={inline}
      no-format
      ref={field}
      swatches={PRESETS}
    ></helix-color-input>
  )
}
