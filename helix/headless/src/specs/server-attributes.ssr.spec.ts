import { expect, test } from 'bun:test'
import { definedTags } from '@fusion.dev/helix-core'
import { ssr } from '@fusion.dev/helix-testing/ssr'
import { html, unsafeStatic } from 'lit/static-html.js'
import '../index.js'

/**
 * Every element, rendered on a server with each attribute a page could type.
 *
 * **A server has no `document` and nothing to measure**, and code that forgets
 * it throws only for the attribute that reaches it: Megamenu rendered closed and
 * threw with `open`, and Drilldown threw with any `page`, on December 23, 2026.
 * Each had server specs, and none typed those attributes.
 *
 * The attributes are read off Lit's own `elementProperties`, so an element that
 * gains one is covered the day it does. Each is also paired with `open`, where
 * there is one. A server is one process for every request, and `open` typed many
 * times over is what finds a record one render leaves for the next.
 */
interface Declared {
  attribute?: boolean | string
  type?: unknown
}

const attributesOf = (tag: string): string[] => {
  const { elementProperties } = customElements.get(tag) as unknown as {
    elementProperties: Map<PropertyKey, Declared>
  }
  return [...elementProperties].flatMap(([key, { attribute, type }]) => {
    if (attribute === false || typeof key !== 'string') {
      return []
    }
    const name = typeof attribute === 'string' ? attribute : key.toLowerCase()
    if (type === Boolean) {
      return [name]
    }
    return [type === Number ? `${name}="2"` : `${name}="en"`]
  })
}

const failure = (tag: string, attributes: string): string | undefined => {
  try {
    ssr(html`${unsafeStatic(`<${tag} ${attributes}></${tag}>`)}`)
    return undefined
  } catch (error) {
    return `<${tag} ${attributes}>: ${error instanceof Error ? error.message : error}`
  }
}

test('every element renders on a server with each attribute it takes', () => {
  const tags = definedTags()
  expect(tags.length).toBeGreaterThan(150)
  const failures = tags.flatMap((tag) => {
    const attributes = attributesOf(tag)
    const opened = attributes.includes('open') ? attributes.map((one) => `open ${one}`) : []
    return ['', ...attributes, ...opened].map((one) => failure(tag, one))
  })
  expect(failures.filter((one) => one !== undefined)).toEqual([])
}, 60_000)
