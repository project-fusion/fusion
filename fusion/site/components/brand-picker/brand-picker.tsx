'use client'

import type { HelixColorPicker, HelixPopover } from '@fusion.dev/helix'
import { type Ref, useEffect, useRef, useState } from 'react'
import styles from './brand-picker.module.css'

/** The hue of Fusion's blue, `#3b82f6`, which the square opens on with no brand set. */
const INK_HUE = 217

/**
 * The page's ink as the picker reads it: a gray, written in `hsl()` so it
 * carries a hue. A gray hex has no hue to read, so the picker took 0 and opened
 * on a red square.
 */
const inkFor = (hex: string): string => {
  const channels = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
  const lightness = (Math.max(...channels) + Math.min(...channels)) / 2 / 255
  return `hsl(${INK_HUE}, 0%, ${Math.round(lightness * 1000) / 10}%)`
}

/** A hex with the same red, green, and blue, which is a gray. */
const isGray = (hex: string): boolean => /^#([\da-f]{2})\1\1$/i.test(hex)

/**
 * The brand control, as a swatch that opens the picker.
 */
export function BrandPicker({
  brand,
  inline,
  onBrand,
  primary,
  ref,
  touched,
}: {
  brand: string
  /**
   * Opens the picker under the swatch, in the panel, where a popover would cover
   * the page. Give the picker a `key` that follows it, since each form mounts a
   * color picker of its own.
   */
  inline: boolean
  onBrand: (brand: string) => void
  /** The page's primary, which is its ink where there is no brand. */
  primary: string
  /** The swatch, for a control beside it to hand focus to. */
  ref?: Ref<HTMLButtonElement>
  /** Whether the reader has a theme of their own. */
  touched: boolean
}) {
  const picker = useRef<HelixColorPicker | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)

  /* The picker opens below what the sheet shows, so the sheet scrolls to it. */
  useEffect(() => {
    if (inline && open) {
      panel.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [inline, open])

  /* **With no brand set, the picker opens on the page's ink, on the hue of
     Fusion's blue.** The chip shows the color the page is in, and the square
     shows the blue a first move into it starts from. */
  const shown = brand || (primary ? inkFor(primary) : '')

  useEffect(() => {
    const el = picker.current
    if (!el) {
      return
    }
    /* **A gray is no brand, so a gray pick puts the page back in ink**, which
       is how the engine reads black and white. Set as a brand, a gray turned
       the page a mid gray. */
    const sync = () => onBrand(isGray(el.value) ? '' : el.value)
    el.addEventListener('input', sync)
    el.addEventListener('change', sync)
    return () => {
      el.removeEventListener('input', sync)
      el.removeEventListener('change', sync)
    }
  }, [onBrand])

  /* The element owns its own value once mounted, so this only writes when the
     two have actually drifted: without the guard, echoing the value back on
     every render fights a reader mid-drag.

     **A gray the reader picked stays in the picker until a reset.** It is what
     put the page in ink, and a value written from outside resets the picker's
     drag, so writing the ink over it moved the mark out from under a drag
     through the grays. For the same reason this is the only writer: the element
     has no `value` prop, which React would write whatever this guard said. */
  useEffect(() => {
    const el = picker.current
    if (!el || el.value === shown || (touched && !brand && isGray(el.value))) {
      return
    }
    el.value = shown
  }, [brand, shown, touched])

  const swatch = (
    <button
      aria-expanded={open}
      aria-haspopup={inline ? undefined : 'dialog'}
      aria-label={`Brand color, currently ${brand || 'ink'}`}
      className={styles.brandSwatch}
      onClick={inline ? () => setOpen(!open) : undefined}
      ref={ref}
      slot={inline ? undefined : 'trigger'}
      style={{ '--swatch': brand || 'var(--helix-color-foreground)' } as React.CSSProperties}
      type="button"
    />
  )
  const colorPicker = (
    <helix-color-picker
      no-eyedropper
      no-format
      no-value
      ref={picker}
      swatches="#3b82f6, #0b6e4f, #c2410c, #7c3aed, #be123c, #0f766e"
    ></helix-color-picker>
  )

  if (inline) {
    return (
      <>
        {swatch}
        <div className={styles.inline} hidden={!open} ref={panel}>
          {colorPicker}
        </div>
      </>
    )
  }

  return (
    /* The swatch says whether the picker is open, which the popover cannot say
       for a plain button: it reads it off the popover when `toggle` says it moved. */
    <helix-popover
      label="Brand color"
      ontoggle={(event) => setOpen((event.currentTarget as HelixPopover).open)}
      placement="bottom-start"
    >
      {swatch}
      {colorPicker}
    </helix-popover>
  )
}
