import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom, unweighted } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* The stylesheet the element adopts, as text. happy-dom resolves no cascade,
   so what can be held here is that a rule exists rather than that it
   applied. */
const sheet = (): string => {
  const declared = (customElements.get('helix-image') as unknown as { styles: unknown }).styles
  return unweighted(
    (Array.isArray(declared) ? declared : [declared])
      .flat(Number.POSITIVE_INFINITY)
      .map((one) => String((one as { cssText?: string }).cssText ?? ''))
      .join('\n'),
  )
}

describe('image hooks', () => {
  /* The fade and the fallback's colors were fixed, so a page could neither
     show a picture at once nor tell a failure from a wait. */
  test('the fade and the fallback take hooks that rest on the values they had', () => {
    expect(sheet()).toMatch(
      /transition: opacity var\(--image-fade-duration, var\(--helix-duration-normal\)\)/,
    )
    expect(sheet()).toMatch(
      /color: var\(--image-fallback-color, var\(--helix-color-foreground-muted\)\)/,
    )
    expect(sheet()).toMatch(
      /--image-fallback-background-color,\s*var\(--image-placeholder-background-color, var\(--helix-color-surface-sunken\)\)/,
    )
  })

  /* From the custom state, which every browser Helix supports records, and no
     attribute: one written as a cached picture loads lands before a page
     hydrates, where the server never sent it. */
  test('the picture is shown from its state, and the sheet reads no attribute of its own', () => {
    expect(sheet()).toContain(':host(:state(loaded)) [part="image"]')
    expect(sheet()).not.toContain('data-status')
  })
})
