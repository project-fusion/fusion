import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { pauseMotion } from '@fusion.dev/helix-core'
import { hasState, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

afterEach(() => {
  pauseMotion(false)
})

/* The stylesheet the element adopts, as text. happy-dom resolves no cascade,
   so what can be held here is that a rule exists rather than that it applied;
   the browser lane is where the picture is seen to. The counting, the cap and
   the announcement are the base tier's and are tested there. */
const sheet = (): string => {
  const declared = (customElements.get('helix-badge') as unknown as { styles: unknown }).styles
  return (Array.isArray(declared) ? declared : [declared])
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
}

/** The declarations of the first rule written for `selector`. */
const rule = (selector: string): string => sheet().split(`${selector} {`)[1]?.split('}')[0] ?? ''

const TONES = ['accent', 'danger', 'info', 'neutral', 'primary', 'success', 'warning']

describe('badge', () => {
  test('size reflects, rests on nothing, and sm is a step down on the badge token', async () => {
    const badge = (await mount(
      '<helix-badge value="3"><span>x</span></helix-badge>',
    )) as Updatable & { size?: string }
    expect(badge.hasAttribute('size')).toBe(false)
    badge.size = 'sm'
    await badge.updateComplete
    expect(badge.getAttribute('size')).toBe('sm')
    const small = rule(':host([size="sm"])')
    expect(small).toContain('--_badge-size: calc(var(--helix-size-badge) * 0.875)')
    expect(small).toContain('--_badge-text: calc(var(--helix-text-xs) * 10 / 12)')
  })

  test('draws the mark the base tier renders, under its own tag', async () => {
    const badge = await mount('<helix-badge value="3"><span>x</span></helix-badge>')
    expect(part(badge, 'indicator')?.textContent?.trim()).toBe('3')
  })

  test('tone reflects, since the fill is a rule keyed on it, and rests on nothing', async () => {
    /* Absent rather than `primary`: a reflected default writes an attribute the
       consumer's markup never had, which React reports on hydration. */
    const badge = (await mount(
      '<helix-badge value="3"><span>x</span></helix-badge>',
    )) as Updatable & { tone?: string }
    expect(badge.hasAttribute('tone')).toBe(false)
    badge.tone = 'danger'
    await badge.updateComplete
    expect(badge.getAttribute('tone')).toBe('danger')
  })

  test('every tone the property names has a fill, primary included', () => {
    /* A tone with no rule falls to the resting fill in silence, so a page
       marking a build green would show the brand color and nothing would say
       so. `primary` is the resting fill and still sayable, so a generated page
       can state what it means rather than leave the attribute off. */
    const missing = TONES.filter(
      (tone) => !new RegExp(`:host\\(\\[tone="${tone}"\\]\\) \\{\\s*--_badge-fill:`).test(sheet()),
    )
    expect(missing).toEqual([])
    /* One fill, read by the indicator through the hook. */
    expect(rule('[part="indicator"]')).toContain(
      'background-color: var(--badge-background-color, var(--_badge-fill))',
    )
  })

  test('each family of fill carries its own label, and neutral sets its own ink', () => {
    /* The primary's label is on the base rule, and the accent and the four
       statuses each name theirs: an ink fill is light in the dark, so one label
       could not stand on it and on a danger fill. Neutral is a rung on the
       surface ladder, so the page's own foreground is said, or white lands on
       gray. */
    expect(rule(':host')).toContain('--_badge-on: var(--helix-color-foreground-on-primary)')
    expect(rule('[part="indicator"]')).toContain('var(--_badge-on)')
    expect(sheet()).toMatch(
      /:host\(\[tone="accent"\]\) \{\s*--_badge-on: var\(--helix-color-foreground-on-accent\)/,
    )
    expect(sheet()).toMatch(
      /:host\(\[tone="warning"\]\) \{\s*--_badge-on: var\(--helix-color-foreground-on-status\)/,
    )
    expect(sheet()).toMatch(
      /:host\(\[tone="neutral"\]\) \{[^}]*--_badge-on: var\(--helix-color-foreground\)/,
    )
  })

  test('the ring is a rule in the page color, so the mark stays separate from what it overlaps', () => {
    expect(rule('[part="indicator"]')).toContain(
      'box-shadow: 0 0 0 var(--helix-border-thick) var(--badge-ring-color, var(--helix-color-background))',
    )
    // An annotation is not a target: the press belongs to what it is pinned to.
    expect(rule('[part="indicator"]')).toContain('pointer-events: none')
  })

  /* The count's ink had no hook, so a page that lightened the fill could not
     darken the count to keep it readable. */
  test('the count takes its color from a hook, on every fill', () => {
    expect(rule('[part="indicator"]')).toContain('color: var(--badge-color, var(--_badge-on))')
    /* Neutral's ink goes through the same hook, as `--_badge-on`. */
    expect(sheet()).not.toMatch(/:host\(\[tone="neutral"\]\) \[part="indicator"\]/)
  })

  /* wa-badge has an appearance axis and an attention effect; this had
     neither. */
  test('emphasis draws the fill as a ring or a tint, and attention moves the mark', () => {
    expect(rule(':host([emphasis="outlined"]) [part="indicator"]')).toContain(
      'inset 0 0 0 var(--helix-border-thick) var(--_badge-fill)',
    )
    expect(rule(':host([emphasis="subtle"]) [part="indicator"]')).toContain('color-mix(')
    expect(sheet()).toContain('@keyframes badge-pulse')
    expect(sheet()).toContain('@keyframes badge-bounce')
    expect(sheet()).toMatch(/prefers-reduced-motion: reduce[^}]*\{[^}]*animation: none/)
  })

  /* The attention kept moving on a page whose reader had paused its motion:
     the sheet stopped it for reduced motion alone. */
  test('attention holds still while the page has paused its motion', async () => {
    const badge = await mount(
      '<helix-badge attention="pulse" value="3"><span>x</span></helix-badge>',
    )
    expect(hasState(badge as HTMLElement, 'paused')).toBe(false)
    pauseMotion()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(hasState(badge as HTMLElement, 'paused')).toBe(true)
    pauseMotion(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(hasState(badge as HTMLElement, 'paused')).toBe(false)

    pauseMotion()
    const late = await mount(
      '<helix-badge attention="bounce" value="3"><span>x</span></helix-badge>',
    )
    expect(hasState(late as HTMLElement, 'paused')).toBe(true)
    expect(rule(':host(:state(paused)[attention]) [part="indicator"]:not([data-blank])')).toContain(
      'animation: none',
    )
  })

  test('the hooks the docs name are what the sheet reads', () => {
    for (const hook of [
      '--badge-background-color',
      '--badge-color',
      '--badge-offset',
      '--badge-ring-color',
    ]) {
      expect(sheet()).toMatch(new RegExp(`var\\(\\s*${hook},`))
    }
  })
})

/* wa-badge sits inside a button; Helix's sat in one corner only. */
describe('placement', () => {
  test('moves the mark to another corner, mirrored on the axis that moved', () => {
    expect(sheet()).toMatch(
      /\[placement="top-start"\]\) \[part="indicator"\] \{\s*translate: -50% -50%/,
    )
    expect(sheet()).toMatch(
      /\[placement="bottom-end"\]\) \[part="indicator"\] \{\s*translate: 50% 50%/,
    )
    expect(sheet()).toMatch(
      /\[placement="bottom-start"\]\) \[part="indicator"\] \{\s*translate: -50% 50%/,
    )
  })

  test('or into the line, with no ring and nothing pinned', () => {
    const inline = rule(':host([placement="inline"]) [part="indicator"]')
    expect(inline).toContain('position: static')
    expect(inline).toContain('box-shadow: none')
  })

  test('reflects, so the sheet can reach it from a script', async () => {
    const badge = (await mount('<helix-badge value="2"></helix-badge>')) as Updatable & {
      placement?: string
    }
    badge.placement = 'inline'
    await badge.updateComplete
    expect(badge.getAttribute('placement')).toBe('inline')
  })
})

/* Every visual decision is a hook named after the family, defaulting to what
   was drawn before the hook existed. */
describe("the badge's hooks", () => {
  test('are read by the sheet, each with the old value as its fallback', () => {
    const declared = (customElements.get('helix-badge') as unknown as { styles: unknown }).styles
    const text = (Array.isArray(declared) ? declared : [declared])
      .flat(Number.POSITIVE_INFINITY)
      .map((one) => {
        const sheet = one as { cssRules?: ArrayLike<{ cssText: string }>; cssText?: string }
        return sheet.cssText ?? Array.from(sheet.cssRules ?? [], (rule) => rule.cssText).join('\n')
      })
      .join('\n')
      /* A formatter breaks a long fallback after `var(`. */
      .replace(/\(\s+/g, '(')
    for (const hook of ['--badge-font-weight', '--badge-radius']) {
      expect(text).toContain(`var(${hook},`)
    }
  })
})
