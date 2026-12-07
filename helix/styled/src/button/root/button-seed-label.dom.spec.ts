import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, registerDom } from '@fusion.dev/helix-testing/dom'

/*
 * **A brand seed's filled controls stay readable for every seed.** The theming
 * page promises a label at 4.5:1 or more on a brand fill, at rest, under the
 * pointer and pressed, in both modes, and primary text at 4.5:1 on the light
 * page's grounds. Round 18 swept 702 seeds and found three holes: seeds between
 * L 0.6801 and 0.6808 took a gray label (`#ca8a04`, the site's Amber preset, at
 * 2.72:1), a vivid violet's pressed fill carried black at 4.43:1, and vivid teal
 * and cyan drew light primary text at 4.21 to 4.46.
 *
 * The colors are computed by the browser from `primitives.css`, so the spec
 * needs one: under `bun test` there is no CSS to compute and the block is
 * absent, as the geometry specs are. Each color is painted to a canvas and read
 * back, so the contrast is the one a reader sees, gamut clipping included.
 */
const measured = hasLayout() ? test : (): void => {}

beforeAll(() => {
  registerDom()
})

afterEach(() => {
  document.body.replaceChildren()
})

/** The site's presets: the theme bar's six and the brand picker's six. */
const PRESETS = [
  '#71717a',
  '#0d9488',
  '#7c3aed',
  '#e4572e',
  '#ca8a04',
  '#db2777',
  '#3b82f6',
  '#0b6e4f',
  '#c2410c',
  '#be123c',
  '#0f766e',
  '#ffe600',
]

/** The seeds round 18 named, at the edges it found. */
const NAMED = [
  'oklch(0.6805 0.12 0)',
  'oklch(0.6805 0.12 120)',
  'oklch(0.6805 0.12 240)',
  'oklch(0.69 0.25 280)',
  'oklch(0.5 0.25 180)',
  'oklch(0.5 0.25 200)',
  'oklch(0.539 0.19 258)',
  '#06b6d4',
]

/**
 * Lightness from 0.3 to 0.95, with the band around the label's switch at 0.68
 * walked a ten-thousandth at a time, across twelve hues and three chromas.
 */
const SWEPT = (() => {
  const lightness: number[] = []
  for (let l = 0.3; l <= 0.951; l += 0.05) {
    lightness.push(Number(l.toFixed(4)))
  }
  for (let l = 0.6795; l <= 0.68151; l += 0.0001) {
    lightness.push(Number(l.toFixed(4)))
  }
  const seeds: string[] = []
  for (let h = 0; h < 360; h += 30) {
    for (const c of [0.04, 0.12, 0.25]) {
      for (const l of lightness) {
        seeds.push(`oklch(${l} ${c} ${h})`)
      }
    }
  }
  return seeds
})()

const canvas = (): CanvasRenderingContext2D => {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!context) {
    throw new Error('no 2d canvas')
  }
  return context
}

/** A CSS color as the sRGB a reader sees, by painting it. */
const painted = (context: CanvasRenderingContext2D, color: string): [number, number, number] => {
  context.clearRect(0, 0, 1, 1)
  context.fillStyle = '#000'
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}

const luminance = ([r, g, b]: [number, number, number]): number => {
  const linear = (v: number): number => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

const contrast = (a: [number, number, number], b: [number, number, number]): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** What each seed is read through: a token, painted as a span's background. */
const PROBES = {
  fill: 'var(--helix-color-primary-surface)',
  hover: 'var(--helix-color-primary-surface-hover)',
  label: 'var(--helix-color-foreground-on-primary)',
  page: 'var(--helix-color-background)',
  press: 'var(--helix-color-primary-surface-active)',
  sunken: 'var(--helix-color-surface-sunken)',
  surface: 'var(--helix-color-surface)',
  text: 'var(--helix-color-primary)',
} as const

type Probe = keyof typeof PROBES

/** One themed region per seed, holding one span per probe. */
const mount = (seeds: readonly string[], mode: 'light' | 'dark'): HTMLElement[] =>
  seeds.map((seed) => {
    const region = document.createElement('div')
    region.setAttribute('data-helix-theme', '')
    region.setAttribute('data-color-mode', mode)
    region.style.setProperty('--helix-seed-brand', seed)
    for (const [name, token] of Object.entries(PROBES)) {
      const span = document.createElement('span')
      span.dataset.probe = name
      span.style.background = token
      region.append(span)
    }
    document.body.append(region)
    return region
  })

const read = (region: HTMLElement, name: Probe): string =>
  getComputedStyle(region.querySelector(`[data-probe="${name}"]`) as HTMLElement).backgroundColor

interface Failure {
  seed: string
  pair: string
  ratio: number
}

/** Every pair a seed promises, measured, with the ones under the floor returned. */
const failures = (seeds: readonly string[], mode: 'light' | 'dark'): Failure[] => {
  const context = canvas()
  const regions = mount(seeds, mode)
  const found: Failure[] = []
  regions.forEach((region, index) => {
    const seed = seeds[index] as string
    const color = (name: Probe) => painted(context, read(region, name))
    const label = color('label')
    const pairs: [string, number][] = [
      ['label on fill', contrast(label, color('fill'))],
      ['label on hover', contrast(label, color('hover'))],
      ['label on press', contrast(label, color('press'))],
    ]
    if (mode === 'light') {
      const text = color('text')
      pairs.push(
        ['primary on page', contrast(text, color('page'))],
        ['primary on surface', contrast(text, color('surface'))],
        ['primary on sunken', contrast(text, color('sunken'))],
      )
    }
    for (const [pair, ratio] of pairs) {
      if (ratio < 4.5) {
        found.push({ pair, ratio: Number(ratio.toFixed(2)), seed })
      }
    }
  })
  document.body.replaceChildren()
  return found
}

describe('a brand seed', () => {
  measured('the site presets and the seeds round 18 named carry every label at 4.5:1', () => {
    const seeds = [...PRESETS, ...NAMED]
    expect([...failures(seeds, 'light'), ...failures(seeds, 'dark')]).toEqual([])
  })

  measured('every seed swept across lightness, chroma and hue carries its label in dark', () => {
    expect(failures(SWEPT, 'dark')).toEqual([])
  })

  measured('every seed swept carries its label and its primary text in light', () => {
    expect(failures(SWEPT, 'light')).toEqual([])
  })

  /* The label is one of two colors, never a step between: the switch at L
     0.68 was a ramp a thousandth wide, and the seeds inside it took a gray. */
  measured('the label is white or black, at every seed across the switch', () => {
    const band: string[] = []
    for (let l = 0.6795; l <= 0.68151; l += 0.0001) {
      band.push(`oklch(${l.toFixed(4)} 0.12 60)`)
    }
    const context = canvas()
    const labels = mount(band, 'dark').map((region) => painted(context, read(region, 'label')))
    for (const [r, g, b] of labels) {
      expect([0, 255]).toContain(r)
      expect(g).toBe(r)
      expect(b).toBe(r)
    }
  })
})
