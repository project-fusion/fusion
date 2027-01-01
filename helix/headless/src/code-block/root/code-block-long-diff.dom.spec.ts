import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* A diff past 1,000 rows draws those at once and the rest in steps, each after
   the page has had a turn. */

type Block = Updatable & { layout?: string }

const COUNT = 1800

const lines = (word: string, count = COUNT): string[] =>
  Array.from({ length: count }, (_, at) => `${word} ${at + 1}`)

const patch = (name: string, text: string[]): string =>
  `--- a/${name}\n+++ b/${name}\n@@ -0,0 +1,${text.length} @@\n${text.map((line) => `+${line}`).join('\n')}\n`

const block = async (content: string, attrs = 'diff'): Promise<Block> => {
  const host = (await mount(
    `<helix-headless-code-block ${attrs}>${content}</helix-headless-code-block>`,
  )) as Block
  await host.updateComplete
  await host.updateComplete
  return host
}

/** The parts drawn for the reader, without the line that only holds the width. */
const parts = (host: HTMLElement, name: string): HTMLElement[] =>
  [...(host.shadowRoot?.querySelectorAll<HTMLElement>(`[part="${name}"]`) ?? [])].filter(
    (one) => !one.parentElement?.closest('[part="rest"]'),
  )

const text = (host: HTMLElement): string[] =>
  parts(host, 'text').map((line) => (line.textContent ?? '').trimEnd())

const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

/** Waits until every line is drawn, and counts the turns the page had meanwhile. */
const whole = async (host: HTMLElement): Promise<number> => {
  let turns = 0
  while (parts(host, 'rest').length > 0) {
    turns += 1
    if (turns > 2000) {
      throw new Error('the diff never finished drawing')
    }
    await turn()
  }
  return turns
}

describe('a very long diff', () => {
  test('draws its first rows at once and the rest in order, a step at a time', async () => {
    const host = await block(patch('a.ts', lines('line')))
    expect(text(host)).toEqual(lines('line', 999))
    expect(await whole(host)).toBeGreaterThan(1)
    expect(text(host)).toEqual(lines('line'))
  })

  test('draws a diff of 1,000 rows whole, with no group and no room kept', async () => {
    const host = await block(patch('a.ts', lines('line', 999)))
    expect(text(host)).toHaveLength(999)
    expect(parts(host, 'lines')).toHaveLength(0)
    expect(parts(host, 'code')[0]?.hasAttribute('data-grouped')).toBe(false)
    expect(parts(host, 'rest')).toHaveLength(0)
  })

  test('leaves the lines already drawn as they are', async () => {
    const host = await block(patch('a.ts', lines('line')))
    const before = parts(host, 'added')
    await whole(host)
    expect(parts(host, 'added').slice(0, before.length)).toEqual(before)
  })

  test('keeps room for the rows still to come', async () => {
    const host = await block(patch('a.ts', lines('line')))
    const [rest] = parts(host, 'rest')
    expect(rest?.style.getPropertyValue('--code-block-rest-lines').trim()).toBe('801')
    expect(rest?.getAttribute('aria-hidden')).toBe('true')
  })

  test('holds the width of its longest line from the first draw', async () => {
    const text = lines('line')
    text[1500] = 'w'.repeat(300)
    const host = await block(patch('a.ts', text))
    expect(parts(host, 'rest')[0]?.querySelector('[part="text"]')?.textContent?.trimEnd()).toBe(
      text[1500],
    )
  })

  test('pads its first numbers to the widest in the file', async () => {
    const host = await block(patch('a.ts', lines('line')))
    expect(parts(host, 'number')[1]?.textContent).toBe('   1 ')
  })

  test('draws every line before the page is printed', async () => {
    const host = await block(patch('a.ts', lines('line')))
    window.dispatchEvent(new Event('beforeprint'))
    expect(text(host)).toEqual(lines('line'))
  })

  test('keeps what is drawn when the same file is edited, and starts over for another', async () => {
    const host = await block(patch('a.ts', lines('line')))
    await whole(host)
    host.textContent = patch('a.ts', lines('edit'))
    await turn()
    expect(text(host)).toEqual(lines('edit'))
    host.textContent = patch('b.ts', lines('other'))
    await turn()
    expect(text(host).length).toBeLessThan(COUNT)
    await whole(host)
    expect(text(host)).toEqual(lines('other'))
  })

  test('goes on after it is moved part way through', async () => {
    const host = await block(patch('a.ts', lines('line')))
    const box = document.createElement('div')
    document.body.append(box)
    host.remove()
    await turn()
    const held = text(host).length
    await turn()
    expect(text(host)).toHaveLength(held)
    box.append(host)
    await whole(host)
    expect(text(host)).toEqual(lines('line'))
  })

  test('draws both sides of a split diff level', async () => {
    const host = await block(patch('a.ts', lines('line')), 'diff layout="split"')
    const rows = (side: string): number =>
      parts(host, side)[0]?.querySelectorAll(
        ':not([part="rest"]) > :is([part="hunk"], [part="added"], [part="filler"])',
      ).length ?? 0
    expect(rows('old')).toBe(1000)
    expect(rows('new')).toBe(1000)
    await whole(host)
    expect(rows('old')).toBe(COUNT + 1)
    expect(rows('new')).toBe(COUNT + 1)
  })

  test('opens a fold in a group already drawn', async () => {
    const same = lines('same', 50).map((line) => ` ${line}`)
    const host = await block(
      `--- a/a.ts\n+++ b/a.ts\n@@ -1,50 +1,1850 @@\n${same.join('\n')}\n${lines('line')
        .map((line) => `+${line}`)
        .join('\n')}\n`,
      'diff context-lines="3"',
    )
    await whole(host)
    ;(parts(host, 'fold')[0] as HTMLButtonElement).click()
    await host.updateComplete
    expect(parts(host, 'context')).toHaveLength(50)
    expect(parts(host, 'fold')[0]?.getAttribute('aria-expanded')).toBe('true')
  })
})
