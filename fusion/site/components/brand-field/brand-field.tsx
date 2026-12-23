'use client'

import type { HelixColorInput, HelixColorPicker } from '@fusion.dev/helix'
import { parseColor } from '@fusion.dev/helix-core'
import { type RefObject, useEffect, useId, useRef, useState } from 'react'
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
  /**
   * Opens the picker under the field, in the panel, where the field's own
   * floating one would cover the page the reader is watching. Give the field a
   * `key` that follows it.
   */
  inline: boolean
  onBrand: (brand: string) => void
  /** Told whether the field holds something other than Fusion's blue, a color or not. */
  onEntered: (entered: boolean) => void
}) {
  const picker = useRef<HelixColorPicker | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const chip = brand || (entered ? undefined : SITE_BRAND)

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

  /* The picker opens below what the sheet shows, so the sheet scrolls to it.
     Its scroll margin keeps the field over it in view. */
  useEffect(() => {
    if (inline && open) {
      /* Into the picker, as opening the field's own panel moves it. */
      picker.current?.focus({ preventScroll: true })
      panel.current?.scrollIntoView({ block: 'start' })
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
      const next = parseColor(host.value ?? '') ? host.value : SITE_BRAND
      if (el.value !== next) {
        el.value = next
      }
    }
    show()
    const pick = () => {
      host.value = el.value
      onEntered(el.value !== SITE_BRAND)
      const next = brandFrom(el.value)
      if (next !== undefined) {
        onBrand(next)
      }
    }
    const preset = (event: Event) => {
      if (isPreset(event)) {
        pick()
      }
    }
    host.addEventListener('input', show)
    el.addEventListener('click', preset)
    el.addEventListener('input', pick)
    el.addEventListener('change', pick)
    return () => {
      host.removeEventListener('input', show)
      el.removeEventListener('click', preset)
      el.removeEventListener('input', pick)
      el.removeEventListener('change', pick)
    }
  }, [field, inline, onBrand, onEntered, open])

  /* Reset writes the field without an event, so the open picker is told here. */
  useEffect(() => {
    const el = picker.current
    if (inline && open && el && !brand && !entered && el.value !== SITE_BRAND) {
      el.value = SITE_BRAND
    }
  }, [brand, entered, inline, open])

  return (
    <>
      <helix-color-input
        class={inline ? styles.field : undefined}
        default-value={SITE_BRAND}
        hint={
          inline && open
            ? undefined
            : brand || entered
              ? 'Paste or type a color, or pick one.'
              : 'Fusion’s own color. Paste, type, or pick another.'
        }
        label="Brand color"
        no-format
        onhelix-before-open={(event) => {
          if (inline) {
            event.preventDefault()
            setOpen(true)
          }
        }}
        ref={field}
        swatches={PRESETS}
      >
        {/* **The page's own button where the page's own picker opens.** The
            element's says whether its floating panel is open, which here it
            never is, so it is hidden and this one says it of the picker. */}
        {inline ? (
          <button
            aria-controls={panelId}
            aria-expanded={open}
            aria-label="Choose a color"
            className={styles.trigger}
            onClick={() => setOpen((was) => !was)}
            slot="end"
            type="button"
          >
            <span
              className={styles.chip}
              data-empty={chip ? undefined : ''}
              style={{ backgroundColor: chip }}
            />
          </button>
        ) : null}
      </helix-color-input>
      {inline ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset takes a legend's layout, and this is a panel
        <div
          aria-label="Choose a color"
          className={styles.inline}
          hidden={!open}
          id={panelId}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              /* The picker closes and the sheet around it stays. */
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
              field.current?.focus()
            }
          }}
          ref={panel}
          role="group"
        >
          <helix-color-picker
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
