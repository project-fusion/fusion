import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { QUIET } from '@fusion.dev/helix-core/audits/children'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/* A suggestion is an option, the Option family's, and a page that writes one
   imports `@fusion.dev/helix-headless/option` beside the field. The field does
   not register it, and says so in development where it is missing. */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Report = { kind: string; message: string }

/**
 * What the runtime log heard while `markup` mounted and the page painted,
 * waiting for `expected` reports where a report is expected.
 */
const told = async (markup: string, expected = 0): Promise<Report[]> => {
  const key = Symbol.for('fusion.dev/helix/runtime-log')
  const log = (globalThis as Record<symbol, unknown>)[key]
  /* The log keeps its first events and no more, and a run of every spec fills it. */
  if (Array.isArray(log)) {
    log.length = 0
  }
  document.body.innerHTML = markup
  await settle(document.body.firstElementChild as Updatable)
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const heard = (): Report[] => {
    const after = (globalThis as Record<symbol, unknown>)[key]
    return ((Array.isArray(after) ? after : []) as Report[]).filter(
      (one) => one.kind === 'unregistered-part',
    )
  }
  /* The audit reports once the page has gone quiet for `QUIET` milliseconds.
     A page still loading, as the browser spec runner's is while it fetches
     each family's chunk, goes quiet later, after up to twenty periods: a report
     that is expected is waited for until it arrives, and only its absence is
     timed. */
  const deadline = Date.now() + QUIET * 21
  await new Promise((resolve) => setTimeout(resolve, QUIET + 50))
  while (heard().length < expected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return heard()
}

describe('a filter field whose suggestions were never imported', () => {
  /* A tier of its own, so its option is one no other spec in the process
     registered. Measured before this: the suggestions were inert, the field
     had no combobox role, and nothing was said. */
  test('is reported once, with the tag to define', async () => {
    const { HelixHeadlessFilterInput } = await import('../index.js')
    customElements.define(
      'spec-sugg-filter-input',
      class extends HelixHeadlessFilterInput {
        static override tier = 'spec-sugg-'
      },
    )
    const markup = `<spec-sugg-filter-input label="Filter">
      <spec-sugg-option slot="suggestions" value="status:">status:</spec-sugg-option>
    </spec-sugg-filter-input>`
    expect((await told(markup, 1)).map((one) => one.message)).toEqual([
      '<spec-sugg-option> in <spec-sugg-filter-input> is not registered, so the field suggests nothing. Define <spec-sugg-option> as you defined <spec-sugg-filter-input>.',
    ])
    expect(await told(markup)).toEqual([])
    /* Up to twenty quiet periods in a page that is still loading. */
  }, 15_000)

  test('and with the import, says nothing and offers them', async () => {
    await import('../../option/index.js')
    const heard = await told(`<helix-headless-filter-input label="Filter">
      <helix-headless-option slot="suggestions" value="status:">status:</helix-headless-option>
    </helix-headless-filter-input>`)
    expect(heard).toEqual([])
    const host = document.body.firstElementChild as HTMLElement
    expect(part(host, 'control')?.getAttribute('role')).toBe('combobox')
  })
})

/* The options `source` gives are the field's tier's Option, which the page
   registers. On a tier of your own the report named an import of ours, which
   cannot register `spec-src-option`. */
describe('a filter field whose source draws options nobody registered', () => {
  test('is reported with the tag to define', async () => {
    const { HelixHeadlessFilterInput } = await import('../index.js')
    customElements.define(
      'spec-src-filter-input',
      class extends HelixHeadlessFilterInput {
        static override tier = 'spec-src-'
      },
    )
    await told('<spec-src-filter-input label="Filter"></spec-src-filter-input>')
    const host = document.body.firstElementChild as Updatable & {
      source: () => readonly string[]
    }
    host.source = () => ['status:']
    await settle(host)
    const key = Symbol.for('fusion.dev/helix/runtime-log')
    /* Emptied for the same reason as in `told`. */
    ;((globalThis as Record<symbol, unknown>)[key] as Report[]).length = 0
    const control = part(host as unknown as HTMLElement, 'control') as HTMLInputElement
    control.focus()
    control.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    await settle(host)
    const heard = ((globalThis as Record<symbol, unknown>)[key] as Report[]).filter(
      (one) => one.kind === 'unregistered-part',
    )
    expect(heard.map((one) => one.message)).toEqual([
      '<spec-src-option> is not registered, so the suggestions `source` gave cannot be chosen. Define <spec-src-option> as you defined <spec-src-filter-input>.',
    ])
  })
})
