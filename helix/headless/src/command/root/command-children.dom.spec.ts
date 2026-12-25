import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { QUIET } from '@fusion.dev/helix-core/audits/children'
import { part, registerDom, settle, type Updatable } from '@fusion.dev/helix-testing/dom'

/* A command is an option, the Option family's. The palette registers its own
   tier's option, and says so in development where a tier of a page's own
   holds one nobody registered. */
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

describe('a palette whose commands were never imported', () => {
  /* A tier of its own, with the dialog and the list the palette draws, so its
     option is one no other spec in the process registered. */
  test('is reported once, with the tag to define', async () => {
    const { HelixHeadlessCommand } = await import('../index.js')
    const { HelixHeadlessDialog } = await import('../../dialog/index.js')
    const { HelixHeadlessListbox } = await import('../../listbox/index.js')
    for (const [tag, base] of [
      ['spec-cmd-command', HelixHeadlessCommand],
      ['spec-cmd-dialog', HelixHeadlessDialog],
      ['spec-cmd-listbox', HelixHeadlessListbox],
    ] as const) {
      customElements.define(
        tag,
        class extends (base as unknown as typeof HelixHeadlessListbox) {
          static override tier = 'spec-cmd-'
        },
      )
    }
    const markup = `<spec-cmd-command inline>
      <spec-cmd-option value="new">New file</spec-cmd-option>
    </spec-cmd-command>`
    expect((await told(markup, 1)).map((one) => one.message)).toEqual([
      '<spec-cmd-option> in <spec-cmd-command> is not registered, so the palette lists no commands. Define <spec-cmd-option> as you defined <spec-cmd-command>.',
    ])
    expect(await told(markup)).toEqual([])
    /* Up to twenty quiet periods in a page that is still loading. */
  }, 15_000)

  test('and with the import, says nothing and lists them', async () => {
    await import('../../option/index.js')
    const heard = await told(`<helix-headless-command inline>
      <helix-headless-option value="new">New file</helix-headless-option>
      <helix-headless-option value="open">Open file</helix-headless-option>
    </helix-headless-command>`)
    expect(heard).toEqual([])
    const host = document.body.firstElementChild as HTMLElement
    const list = part(host, 'listbox') as HTMLElement & { options: unknown[] }
    expect(list.options).toHaveLength(2)
  })

  /* An app importing each family with `import()` registers each as its chunk
     lands: the palette can paint before its commands are defined. */
  test('with the import landing after the palette painted, says nothing', async () => {
    const { HelixHeadlessCommand } = await import('../index.js')
    const { HelixHeadlessDialog } = await import('../../dialog/index.js')
    const { HelixHeadlessListbox } = await import('../../listbox/index.js')
    const { HelixHeadlessOption } = await import('../../option/index.js')
    for (const [tag, base] of [
      ['spec-late-cmd-command', HelixHeadlessCommand],
      ['spec-late-cmd-dialog', HelixHeadlessDialog],
      ['spec-late-cmd-listbox', HelixHeadlessListbox],
    ] as const) {
      customElements.define(
        tag,
        class extends (base as unknown as typeof HelixHeadlessListbox) {
          static override tier = 'spec-late-cmd-'
        },
      )
    }
    const key = Symbol.for('fusion.dev/helix/runtime-log')
    const log = (globalThis as Record<symbol, unknown>)[key]
    /* The log keeps its first events and no more, and a run of every spec fills it. */
    if (Array.isArray(log)) {
      log.length = 0
    }
    document.body.innerHTML = `<spec-late-cmd-command inline>
      <spec-late-cmd-option value="new">New file</spec-late-cmd-option>
    </spec-late-cmd-command>`
    await settle(document.body.firstElementChild as Updatable)
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await new Promise((resolve) => setTimeout(resolve, QUIET / 2))
    customElements.define(
      'spec-late-cmd-option',
      class extends (HelixHeadlessOption as unknown as typeof HelixHeadlessListbox) {
        static override tier = 'spec-late-cmd-'
      },
    )
    await new Promise((resolve) => setTimeout(resolve, QUIET + 50))
    const after = (globalThis as Record<symbol, unknown>)[key]
    const heard = ((Array.isArray(after) ? after : []) as Report[]).filter(
      (one) => one.kind === 'unregistered-part',
    )
    expect(heard).toEqual([])
  })
})

/* A tier of your own registers the list the palette draws, as it registers
   the palette. Left out, the list is an unknown element with none of the
   list's methods: opening and shutting the palette each threw calling one. */
describe('a palette whose list was never registered', () => {
  test('opens and shuts without throwing, and names the tag to define', async () => {
    const { HelixHeadlessCommand } = await import('../index.js')
    const { HelixHeadlessDialog } = await import('../../dialog/index.js')
    for (const [tag, base] of [
      ['spec-bare-cmd-command', HelixHeadlessCommand],
      ['spec-bare-cmd-dialog', HelixHeadlessDialog],
    ] as const) {
      customElements.define(
        tag,
        class extends (base as unknown as typeof HelixHeadlessDialog) {
          static override tier = 'spec-bare-cmd-'
        },
      )
    }
    const heard = await told('<spec-bare-cmd-command></spec-bare-cmd-command>')
    const host = document.body.firstElementChild as Updatable & { open: boolean }
    host.open = true
    await settle(host)
    host.open = false
    await settle(host)
    expect(heard.map((one) => one.message)).toEqual([
      '<spec-bare-cmd-listbox> in <spec-bare-cmd-command> is not registered, so the palette has no working list. Define <spec-bare-cmd-listbox> as you defined <spec-bare-cmd-command>.',
    ])
  })
})
