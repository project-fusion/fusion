'use client'

import type { HelixColorInput, HelixColorPicker } from '@fusion.dev/helix'
import { parseColor } from '@fusion.dev/helix-core'
import { type RefObject, useEffect, useRef, useState } from 'react'
import styles from './brand-field.module.css'
import { brandFrom } from './brand-from'

/** Brands to start from, far apart on the wheel. */
const PRESETS = '#3b82f6, #0b6e4f, #c2410c, #7c3aed, #be123c, #0f766e'

/** Where the square opens with no brand: Fusion's blue. The page does not take it. */
const START = '#3b82f6'

/** A hex still being typed that already reads as a shorter one, as `#3b8` does on the way to `#3b82f6`. */
const isPartial = (value: string): boolean => /^#?[\da-f]{3,4}$/i.test(value.trim())

/**
 * The brand color, typed, pasted, or picked.
 *
 * **Empty until a reader picks one**, since the site has none to show: its
 * actions are ink.
 */
export function BrandField({
  brand,
  field,
  inline,
  onBrand,
  onEntered,
}: {
  brand: string
  /** The field, for Reset to clear and hand focus to. */
  field: RefObject<HelixColorInput | null>
  /**
   * Opens the picker under the field, in the panel, where the field's own
   * floating one would cover the page the reader is watching. Give the field a
   * `key` that follows it.
   */
  inline: boolean
  onBrand: (brand: string) => void
  /** Told whether the field holds anything, a color or not. */
  onEntered: (entered: boolean) => void
}) {
  const picker = useRef<HelixColorPicker | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)

  /* The element owns its value once a reader is in it, so this writes only when
     the brand came from somewhere else: a kept theme, or a reset. */
  useEffect(() => {
    const el = field.current
    /* No value at all until the element's definition has loaded. */
    if (el && brandFrom(el.value ?? '') !== brand) {
      el.value = brand
      onEntered(brand !== '')
    }
  }, [brand, field, onEntered])

  useEffect(() => {
    const el = field.current
    if (!el) {
      return
    }
    const read = (settled: boolean) => () => {
      onEntered(el.value !== '')
      const next = brandFrom(el.value)
      if (next !== undefined && (settled || !isPartial(el.value))) {
        onBrand(next)
      }
    }
    const moving = read(false)
    const settled = read(true)
    el.addEventListener('input', moving)
    el.addEventListener('change', settled)
    return () => {
      el.removeEventListener('input', moving)
      el.removeEventListener('change', settled)
    }
  }, [field, onBrand, onEntered])

  /* The picker opens below what the sheet shows, so the sheet scrolls to it,
     and no further, which keeps the field over it in view. */
  useEffect(() => {
    if (inline && open) {
      panel.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [inline, open])

  /* The picker under the field, in step with it. Written only where the two
     differ, since a value written from outside ends a drag. */
  useEffect(() => {
    const el = picker.current
    const host = field.current
    if (!inline || !open || !el || !host) {
      return
    }
    const show = () => {
      const next = parseColor(host.value ?? '') ? host.value : START
      if (el.value !== next) {
        el.value = next
      }
    }
    show()
    const pick = () => {
      host.value = el.value
      onEntered(true)
      const next = brandFrom(el.value)
      if (next !== undefined) {
        onBrand(next)
      }
    }
    host.addEventListener('input', show)
    el.addEventListener('input', pick)
    el.addEventListener('change', pick)
    return () => {
      host.removeEventListener('input', show)
      el.removeEventListener('input', pick)
      el.removeEventListener('change', pick)
    }
  }, [field, inline, onBrand, onEntered, open])

  return (
    <>
      <helix-color-input
        hint={inline && open ? undefined : 'Paste or type a color, or pick one.'}
        label="Brand color"
        no-format
        onhelix-before-open={(event) => {
          if (inline) {
            event.preventDefault()
            setOpen((was) => !was)
          }
        }}
        ref={field}
        swatches={PRESETS}
      ></helix-color-input>
      {inline ? (
        <div className={styles.inline} hidden={!open} ref={panel}>
          {/* Named and not labeled: the field above it says the name. */}
          <helix-color-picker
            aria-label="Brand color"
            no-eyedropper
            no-format
            no-value
            ref={picker}
            swatches={PRESETS}
          ></helix-color-picker>
        </div>
      ) : null}
    </>
  )
}
