import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Updating = HTMLElement & { updateComplete: Promise<boolean> }

/* The stylesheet the section adopts, as text. happy-dom resolves no cascade,
   so what can be held here is that a rule exists rather than that it applied. */
const sheet = (): string => {
  const declared = (customElements.get('helix-outline-section') as unknown as { styles: unknown })
    .styles
  return (Array.isArray(declared) ? declared : [declared])
    .flat(Number.POSITIVE_INFINITY)
    .map((one) => String((one as { cssText?: string }).cssText ?? ''))
    .join('\n')
}

describe('outline section', () => {
  test('lays out what it holds as a block, where a section stood', () => {
    expect(sheet().replace(/\s+/g, ' ')).toMatch(/:host ?\{ ?display: ?block/)
  })

  test('a styled outline draws a link for each styled section', async () => {
    const root = await mount(
      '<div><helix-outline label="On this page"></helix-outline>' +
        '<helix-outline-section anchor="install" label="Install"></helix-outline-section>' +
        '<helix-outline-section anchor="usage" label="Usage" level="2"></helix-outline-section></div>',
    )
    for (const element of root.querySelectorAll<Updating>('*')) {
      await element.updateComplete
    }
    await Promise.resolve()
    const links = [...root.querySelectorAll('helix-outline a')].map(
      (link) => `${link.getAttribute('href')} ${link.textContent}`,
    )
    expect(links).toEqual(['#install Install', '#usage Usage'])
  })
})
