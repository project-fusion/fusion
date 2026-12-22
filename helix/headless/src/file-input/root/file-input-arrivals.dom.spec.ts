import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Field = HTMLElement & {
  clear(): void
  files: File[]
  formResetCallback(): void
  removeAt(at: number): void
  transformFiles?: (files: File[]) => Promise<File[]>
  updateComplete: Promise<unknown>
}

/** A field whose `transformFiles` waits for each file to be let go by name. */
const field = async (
  attributes = 'multiple',
): Promise<{ finish: (name: string) => Promise<void>; host: Field }> => {
  const host = (await mount(
    `<helix-headless-file-input label="L" ${attributes}></helix-headless-file-input>`,
  )) as Field
  await settle(host)
  const waiting = new Map<string, () => void>()
  const done = new Set<string>()
  host.transformFiles = async (files) => {
    const name = files[0]?.name ?? ''
    if (!done.has(name)) {
      await new Promise<void>((resolve) => waiting.set(name, resolve))
    }
    return files
  }
  const finish = async (name: string): Promise<void> => {
    done.add(name)
    waiting.get(name)?.()
    await new Promise((resolve) => setTimeout(resolve))
    await settle(host)
  }
  return { finish, host }
}

const drop = (host: Field, name: string): void => {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { files: [new File(['x'], name)] } })
  part(host, 'field')?.dispatchEvent(event)
}

const names = (host: Field): string[] => host.files.map((file) => file.name)

/* The files to keep were settled as a drop arrived, so of two drops the one
   whose work ended last wrote over the other. */
describe('files that arrive while others are being worked on', () => {
  test('are all held, in the order they arrived', async () => {
    const { finish, host } = await field()
    drop(host, 'a.txt')
    drop(host, 'b.txt')
    await finish('b.txt')
    await finish('a.txt')
    expect(names(host)).toEqual(['a.txt', 'b.txt'])
  })

  test('do not bring back one removed meanwhile', async () => {
    const { finish, host } = await field()
    drop(host, 'a.txt')
    await finish('a.txt')
    drop(host, 'b.txt')
    host.removeAt(0)
    await finish('b.txt')
    expect(names(host)).toEqual(['b.txt'])
  })

  test.each([
    ['a form reset', (host: Field) => host.formResetCallback()],
    ['`clear()`', (host: Field) => host.clear()],
  ])('are dropped by %s, and the next is taken', async (_name, empty) => {
    const { finish, host } = await field()
    drop(host, 'a.txt')
    drop(host, 'b.txt')
    empty(host)
    await finish('a.txt')
    await finish('b.txt')
    expect(names(host)).toEqual([])
    drop(host, 'c.txt')
    await finish('c.txt')
    expect(names(host)).toEqual(['c.txt'])
  })

  test('leave a field for one file holding its own where the work fails', async () => {
    const { finish, host } = await field('')
    drop(host, 'a.txt')
    await finish('a.txt')
    host.transformFiles = () => Promise.reject(new Error('Too large'))
    drop(host, 'b.txt')
    await finish('b.txt')
    expect(names(host)).toEqual(['a.txt'])
  })
})
