import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

/* `data-glass="liquid"` drew liquid glass until glass took what it drew, and
   it was in the docs, so a page that still sets it is told, once. */

let auditGlass: typeof import('./audit-glass.js').auditGlass

beforeAll(async () => {
  registerDom()
  ;({ auditGlass } = await import('./audit-glass.js'))
})

const warn = console.warn
afterEach(() => {
  console.warn = warn
  document.body.replaceChildren()
})

describe('a page that asks for liquid glass', () => {
  test('says nothing where no element asks', () => {
    const said: string[] = []
    console.warn = (...words: unknown[]) => {
      said.push(words.join(' '))
    }
    document.body.innerHTML = '<div data-glass="plain"></div>'
    auditGlass()
    expect(said.filter((one) => one.includes('data-glass'))).toEqual([])
  })

  test('is told the attribute does nothing, and is told once', () => {
    const said: string[] = []
    console.warn = (...words: unknown[]) => {
      said.push(words.join(' '))
    }
    document.body.innerHTML = '<main data-glass="liquid"></main>'
    auditGlass()
    auditGlass()
    const told = said.filter((one) => one.includes('data-glass="liquid"'))
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('no longer does anything')
    expect(told[0]).toContain('--helix-material-rim-width')
  })
})

describe('a text surface given clear', () => {
  test('is told once for each tag, naming the fallback', async () => {
    const { auditClear } = await import('./audit-glass.js')
    const said: string[] = []
    console.warn = (...words: unknown[]) => {
      said.push(words.join(' '))
    }
    auditClear('helix-spec-surface')
    auditClear('helix-spec-surface')
    const told = said.filter((one) => one.includes('helix-spec-surface'))
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('glass')
  })
})
