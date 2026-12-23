import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, type Updatable, unweighted } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* The stylesheet the element adopts, as text. happy-dom resolves no cascade,
   so what can be held here is that a rule exists rather than that it applied.
   The busy state is the base tier's and is tested there, as is the fact that
   `shape` lives on this tier alone. */
const sheet = (): string => {
  const declared = (customElements.get('helix-skeleton') as unknown as { styles: unknown }).styles
  return unweighted(
    (Array.isArray(declared) ? declared : [declared])
      .flat(Number.POSITIVE_INFINITY)
      .map((one) => String((one as { cssText?: string }).cssText ?? ''))
      .join('\n'),
  )
}

/** The declarations of the first rule whose selector list names `selector`. */
const rule = (selector: string): string => {
  for (const block of sheet().split('}')) {
    const pieces = block.split('{')
    const head = pieces.at(-2) ?? ''
    if (head.split(',').some((one) => one.trim() === selector)) {
      return pieces.at(-1) ?? ''
    }
  }
  return ''
}

describe('skeleton', () => {
  test('draws the surface the base tier renders, and shape reflects, resting on a block', async () => {
    const host = (await mount('<helix-skeleton></helix-skeleton>')) as Updatable & {
      shape?: string
    }
    expect(part(host, 'skeleton')).not.toBeNull()
    expect(host.hasAttribute('shape')).toBe(false)
    host.shape = 'circle'
    await host.updateComplete
    expect(host.getAttribute('shape')).toBe('circle')
  })

  /* The block had no height of its own, so an unsized skeleton drew nothing. */
  test('a block is the control height until a page sizes it', () => {
    expect(rule(':host(:not([shape]))')).toContain(
      'block-size: var(--skeleton-block-size, var(--helix-size-control))',
    )
  })

  test('a line of text is one line box tall, and a circle is round at the avatar step', () => {
    // The shape is one em in the middle of the line box, so the words arrive
    // where it was: one em alone drew 14 against a 21 pixel line.
    expect(rule(':host')).toContain('--_skeleton-leading: calc(1lh - 1em)')
    expect(rule(':host([shape="text"])')).toContain(
      'padding-block: calc(var(--_skeleton-leading) / 2)',
    )
    // Avatar's step, so a circle standing in for an avatar is the avatar's
    // size: the control step drew it 40 against an Avatar's 32.
    expect(rule(':host([shape="text"])')).toContain('block-size: 1lh')
    expect(rule(':host([shape="circle"])')).toContain('aspect-ratio: 1 / 1')
    expect(rule(':host([shape="circle"])')).toContain(
      'inline-size: var(--skeleton-size, var(--helix-size-avatar))',
    )
    for (const selector of [
      ':host([shape="text"]) [part~="skeleton"]',
      ':host([shape="circle"]) [part="skeleton"]',
    ]) {
      expect(rule(selector)).toContain('border-radius: var(--helix-radii-full)')
    }
  })

  test('the sweep is a layer moved across the fill, and the fill itself never animates', () => {
    /* A block fading in and out reads as something broken; a highlight
       traveling across it reads as work in progress. So the animated thing is
       a layer clipped by the surface, and the surface holds still. The layer
       is the `sheen` part, which a page reaches. */
    expect(rule('[part~="skeleton"]')).not.toContain('animation')
    expect(rule('[part~="skeleton"]')).toContain('overflow: hidden')
    expect(rule('[part="sheen"]')).toContain('animation: helix-skeleton-sweep')
    expect(sheet()).not.toContain('::after')
    expect(sheet()).toContain('@keyframes helix-skeleton-sweep')
  })

  test('with motion reduced the placeholder simply sits there', () => {
    // The sweep is the whole effect, so nothing else is animated in its place.
    const reduced = sheet().split('@media (prefers-reduced-motion: reduce)').slice(1).join('')
    expect(reduced).toContain('animation: none')
    expect(reduced).toContain('background-image: none')
  })
})

/* Radix Themes wraps the real content and keeps its size; wa-skeleton offers an
   effect and color and sheen hooks. */
describe('skeleton around content', () => {
  test('takes the content box, hides the content while loading, and steps aside after', () => {
    expect(rule(':host(:state(wrapping))')).toContain('inline-size: fit-content')
    expect(rule(':host(:state(wrapping)) [part="skeleton"]')).toContain('position: absolute')
    expect(rule(':host([loading]:state(wrapping)) [part="content"]')).toContain(
      'visibility: hidden',
    )
    // The base tier hides the box around the shape once the content has
    // loaded, and the sheet says so again over its own `display`.
    expect(rule(':host(:state(wrapping)) [part="placeholder"][hidden]')).toContain('display: none')
  })

  /* The content and the placeholder stack in one cell, so the box is as tall
     as the side that shows, and a card inside keeps its own height where the
     placeholder is taller. */
  test('stacks the content and the placeholder in one grid cell', () => {
    expect(rule(':host(:state(wrapping))')).toContain('display: grid')
    expect(rule(':host(:state(wrapping))')).toContain('align-items: start')
    expect(rule(':host(:state(wrapping)) [part="content"]')).toContain('grid-area: stack')
    expect(rule(':host(:state(wrapping)) [part="placeholder"]')).toContain('grid-area: stack')
    expect(rule(':host(:state(wrapping)) [part="placeholder"]')).toContain('align-self: stretch')
    // On a placeholder alone the box draws nothing, so the host sizes the
    // shape as it did before the box was there.
    expect(rule('[part="placeholder"]')).toContain('display: contents')
  })

  /* `:empty` counts a line break as content, so a skeleton written across two
     lines took the wrapper's layout around nothing and drew a 0 by 0 box. The
     sheet asks the base tier's state, which is the script's own test. */
  test('tells a wrapper from a placeholder by the state once defined', () => {
    for (const selector of sheet().match(/:host\([^{,]*:empty[^{,]*\)/g) ?? []) {
      expect(selector).toContain(':not(:defined)')
    }
  })

  /* A served page has the shadow root and this sheet before the script runs,
     and no state yet, so a served skeleton around a 300 by 240 card drew the
     placeholder's 40px band and the page moved 200px on hydration. Until the
     element is defined, content the server wrote stands in for the state. */
  test('a served skeleton around content takes its size before the element upgrades', () => {
    const served = ':host(:not(:defined):not(:empty))'
    expect(rule(served)).toContain('inline-size: fit-content')
    expect(rule(`${served} [part="skeleton"]`)).toContain('position: absolute')
    expect(rule(`${served} [part="content"]`)).toContain('display: block')
    expect(rule(':host([loading]:not(:defined):not(:empty)) [part="content"]')).toContain(
      'visibility: hidden',
    )
    expect(rule(':host(:not(:defined):not(:empty):not([loading])) [part="placeholder"]')).toContain(
      'display: none',
    )
  })

  test('the fill, the sheen, the corner and the pace are hooks that rest on the old values', () => {
    /* The ink at 8%, named `wash-md` since December 9, 2026. */
    expect(sheet()).toMatch(/var\(\s*--skeleton-color,\s*var\(--helix-color-wash-md\)\)/)
    expect(sheet()).toMatch(/var\(\s*--skeleton-sheen-color,\s*var\(--helix-color-wash-md\)\)/)
    expect(sheet()).toMatch(
      /var\(\s*--skeleton-radius,\s*var\(--_skeleton-corner,\s*var\(--helix-radii-sm\)\)\)/,
    )
    expect(sheet()).toMatch(
      /var\(\s*--skeleton-duration,\s*calc\(var\(--helix-duration-slow\) \* 4\)\)/,
    )
  })

  test('effect="pulse" fades the fill, and effect="none" sits still', async () => {
    expect(rule(':host([effect="pulse"]) [part~="skeleton"]')).toContain('helix-skeleton-pulse')
    const still = (await mount('<helix-skeleton effect="none"></helix-skeleton>')) as Updatable
    expect(still.getAttribute('effect')).toBe('none')
    expect(sheet()).toContain(':host([effect="none"]) [part="sheen"]')
  })
})

/* A paragraph took one element a line, and a page wrote three skeletons and a
   width for the last one to stand in for three lines of text. */
describe('a paragraph of lines', () => {
  type Lines = Updatable & { lines?: number; shape?: string }
  const lines = (host: Element): Element[] => [
    ...(host.shadowRoot?.querySelectorAll('[part~="line"]') ?? []),
  ]

  test('lines draws one shape a line, each a skeleton part, for a text shape', async () => {
    const host = (await mount('<helix-skeleton shape="text" lines="3"></helix-skeleton>')) as Lines
    expect(lines(host)).toHaveLength(3)
    expect(lines(host).every((line) => line.getAttribute('part') === 'skeleton line')).toBe(true)
    expect(part(host, 'lines')).not.toBeNull()
    expect(host.getAttribute('lines')).toBe('3')
    host.lines = 1
    await host.updateComplete
    expect(lines(host)).toHaveLength(0)
    expect(part(host, 'skeleton')).not.toBeNull()
  })

  test('a block or a circle stays one shape whatever lines says', async () => {
    const host = (await mount('<helix-skeleton lines="3"></helix-skeleton>')) as Lines
    expect(lines(host)).toHaveLength(0)
  })

  test('each line is one em tall, a line height apart, and the last one shorter', () => {
    expect(rule(':host([shape="text"][lines]:not([lines="1"]):not([lines="0"]))')).toContain(
      'block-size: auto',
    )
    expect(rule('[part="lines"]')).toContain('gap: var(--_skeleton-leading)')
    // Half the leading at each end, so three lines are a three-line
    // paragraph's three line boxes, where they were 4em.
    expect(rule('[part="lines"]')).toContain('padding-block: calc(var(--_skeleton-leading) / 2)')
    expect(rule('[part~="skeleton"][part~="line"]')).toContain('block-size: 1em')
    expect(rule('[part~="skeleton"][part~="line"]:last-child:not(:first-child)')).toContain(
      'inline-size: var(--skeleton-last-line-size, 60%)',
    )
  })

  test('over content, the paragraph takes the content box and steps aside after', () => {
    expect(rule(':host(:state(wrapping)) [part="lines"]')).toContain('position: absolute')
    expect(rule(':host(:state(wrapping)) [part="placeholder"][hidden]')).toContain('display: none')
  })
})
