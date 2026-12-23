import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasState, internalsOf, mount, registerDom } from '@fusion.dev/helix-testing/dom'
import { MarkdownWriter } from '../writer.js'
import type { HelixHeadlessMarkdown } from './markdown-root.js'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/**
 * Streams `text` into the element a few characters at a time, as a reply
 * arrives, from the end of what it already holds.
 */
const stream = async (element: HelixHeadlessMarkdown, text: string, step = 3): Promise<void> => {
  element.streaming = true
  for (let at = element.text.length + step; at < text.length + step; at += step) {
    element.text = text.slice(0, at)
    await element.updateComplete
  }
}

/** Every node under the element, so a spec can tell which survived a write. */
const nodesOf = (root: Node): Node[] => {
  const all: Node[] = []
  const walker = root.ownerDocument?.createTreeWalker(root, 0xffffffff)
  let node = walker?.nextNode()
  while (node) {
    all.push(node)
    node = walker?.nextNode()
  }
  return all
}

const fresh = async (): Promise<HelixHeadlessMarkdown> =>
  (await mount('<helix-headless-markdown></helix-headless-markdown>')) as HelixHeadlessMarkdown

describe('markdown', () => {
  test('draws the document into its own children', async () => {
    const element = await fresh()
    element.text = '# Title\n\nSome *text*.'
    await element.updateComplete
    expect(element.innerHTML).toBe('<h1>Title</h1><p>Some <em>text</em>.</p>')
  })

  test('never redraws a block that has ended while the rest streams in', async () => {
    const element = await fresh()
    await stream(element, '# Title\n\nFirst paragraph.\n\n')
    const before = nodesOf(element)
    await stream(
      element,
      '# Title\n\nFirst paragraph.\n\nSecond paragraph, arriving word by word, with **bold** text.',
    )
    const after = nodesOf(element)
    for (const node of before) {
      expect(after).toContain(node)
    }
  })

  test('adds each word to the text node it ends', async () => {
    const element = await fresh()
    element.streaming = true
    element.text = 'One two'
    await element.updateComplete
    const line = element.querySelector('p')?.firstChild
    element.text = 'One two three'
    await element.updateComplete
    expect(element.querySelector('p')?.firstChild).toBe(line as ChildNode)
    expect(line?.textContent).toBe('One two three')
  })

  test('draws bold at once and keeps the element when the closing pair arrives', async () => {
    const element = await fresh()
    element.streaming = true
    element.text = 'Some **bo'
    await element.updateComplete
    const strong = element.querySelector('strong')
    expect(strong?.textContent).toBe('bo')
    element.text = 'Some **bold** text'
    await element.updateComplete
    expect(element.querySelector('strong')).toBe(strong)
    expect(element.innerHTML).toBe('<p>Some <strong>bold</strong> text</p>')
  })

  test('grows a code block in place, as one element with one text node', async () => {
    const element = await fresh()
    await stream(element, '```js\nlet a = 1\n')
    const block = element.querySelector('helix-headless-code-block')
    const text = block?.firstChild
    await stream(element, '```js\nlet a = 1\nlet b = 2\nlet c = 3\n```\n\nAfter.')
    expect(element.querySelector('helix-headless-code-block')).toBe(block)
    expect(block?.firstChild).toBe(text as ChildNode)
    expect(block?.textContent).toBe('let a = 1\nlet b = 2\nlet c = 3')
    expect(block?.getAttribute('language')).toBe('js')
  })

  test('keeps a table and its columns as its rows arrive', async () => {
    const element = await fresh()
    const table = '| Name | Description |\n| --- | --- |\n| one | the first |\n'
    await stream(element, table)
    const drawn = element.querySelector('table')
    const widths = [...(drawn?.querySelectorAll('col') ?? [])].map((col) =>
      col.getAttribute('width'),
    )
    await stream(
      element,
      `${table}| two | the second, which is a much longer description than the first |\n`,
    )
    expect(element.querySelector('table')).toBe(drawn)
    expect(
      [...(drawn?.querySelectorAll('col') ?? [])].map((col) => col.getAttribute('width')),
    ).toEqual(widths)
    expect(drawn?.querySelectorAll('tbody tr').length).toBe(2)
  })

  test('never shows a table header as a paragraph first', async () => {
    const element = await fresh()
    element.streaming = true
    for (const text of [
      'Intro.\n\n| a',
      'Intro.\n\n| a | b |',
      'Intro.\n\n| a | b |\n|',
      'Intro.\n\n| a | b |\n| - | - |\n',
    ]) {
      element.text = text
      await element.updateComplete
      expect(element.querySelectorAll('p').length).toBe(1)
    }
    expect(element.querySelector('th')?.textContent).toBe('a')
  })

  test('keeps a list item when a blank line makes the list loose', async () => {
    const element = await fresh()
    await stream(element, '- one\n')
    const item = element.querySelector('li')
    await stream(element, '- one\n\n- two\n')
    expect(element.querySelector('li')).toBe(item)
    expect(item?.innerHTML).toBe('one')
  })

  test('draws the held end once the reply ends', async () => {
    const element = await fresh()
    element.streaming = true
    element.text = 'Text\n#'
    await element.updateComplete
    expect(element.innerHTML).toBe('<p>Text</p>')
    element.streaming = false
    await element.updateComplete
    expect(element.innerHTML).toBe('<p>Text</p><h1></h1>')
  })

  test('reads an unclosed mark as its characters once the reply ends', async () => {
    const element = await fresh()
    element.streaming = true
    element.text = 'Not **closed'
    await element.updateComplete
    element.streaming = false
    await element.updateComplete
    expect(element.innerHTML).toBe('<p>Not **closed</p>')
  })

  test('starts over on a text that does not extend the last', async () => {
    const element = await fresh()
    element.text = '# One'
    await element.updateComplete
    element.text = 'Two'
    await element.updateComplete
    expect(element.innerHTML).toBe('<p>Two</p>')
  })

  test('appends a chunk to its text', async () => {
    const element = await fresh()
    element.appendText('a ')
    element.appendText('b')
    await element.updateComplete
    expect(element.text).toBe('a b')
    expect(element.innerHTML).toBe('<p>a b</p>')
  })

  test('takes over what a server drew for the same text, and redraws anything else', async () => {
    const served = (await mount(
      '<helix-headless-markdown text="# Served"><h1>Served</h1></helix-headless-markdown>',
    )) as HelixHeadlessMarkdown
    expect(served.innerHTML).toBe('<h1>Served</h1>')
    const stale = (await mount(
      '<helix-headless-markdown text="# New"><h1>Old</h1></helix-headless-markdown>',
    )) as HelixHeadlessMarkdown
    expect(stale.innerHTML).toBe('<h1>New</h1>')
  })

  test('draws text added to a finished document, streaming or not', async () => {
    const element = await fresh()
    element.text = '# a\n\nb'
    await element.updateComplete
    const heading = element.firstElementChild
    element.text = '# a\n\nb and *more*'
    await element.updateComplete
    expect(element.innerHTML).toBe('<h1>a</h1><p>b and <em>more</em></p>')
    element.streaming = true
    element.text = '# a\n\nb and *more*\n\nc'
    await element.updateComplete
    expect(element.innerHTML).toBe('<h1>a</h1><p>b and <em>more</em></p><p>c</p>')
    expect(element.firstElementChild === heading).toBe(true)
  })

  test('takes over served text that lies side by side, and keeps its nodes as it changes', async () => {
    const { markdownToHtml } = await import('@fusion.dev/helix-core/markdown')
    const tags = {
      callout: 'helix-headless-callout',
      checkbox: 'helix-headless-checkbox',
      codeBlock: 'helix-headless-code-block',
    }
    for (const text of ['- [ ] a *b*', 'a [b](javascript:x) *c*', '- [x] a\n- [ ] b `c`']) {
      const html = markdownToHtml(text, { tags })
      const host = document.createElement('div')
      host.innerHTML = html
      const first = host.firstElementChild
      const writer = new MarkdownWriter(host, { tags })
      writer.write(text, true)
      expect(host.firstElementChild === first).toBe(true)
      expect(host.innerHTML).toBe(html)
      writer.write(`${text} and *more*`, true)
      expect(host.firstElementChild === first).toBe(true)
      expect(host.innerHTML).toBe(markdownToHtml(`${text} and *more*`, { tags }))
    }
  })

  test('draws again where the markup was served as text or in a comment', () => {
    for (const served of [
      document.createTextNode('<p>a</p>'),
      document.createComment('<p>a</p>'),
    ]) {
      const host = document.createElement('div')
      host.append(served)
      new MarkdownWriter(host).write('a', true)
      expect(host.innerHTML).toBe('<p>a</p>')
      expect(host.children.length).toBe(1)
    }
  })

  /* WebKit's parser cuts a text this long in two. Cut by hand as well, since
     nothing else here does. */
  test('takes over a served text a browser split, and adds to its end', async () => {
    const { markdownToHtml } = await import('@fusion.dev/helix-core/markdown')
    const long = 'x'.repeat(70_000)
    for (const text of [`${long} *em* tail`, `\`\`\`\n${long}\n\`\`\``]) {
      const host = document.createElement('div')
      host.innerHTML = markdownToHtml(text)
      const block = host.firstElementChild as Element
      const first = block.firstChild as Text
      if (first.length > 65_536) {
        first.splitText(65_536)
      }
      const writer = new MarkdownWriter(host)
      writer.write(text, true)
      expect(host.firstElementChild === block).toBe(true)
      const longer = text.endsWith('tail') ? `${text} end` : text.replace(/\n```$/, ' end\n```')
      writer.write(longer, true)
      expect(host.innerHTML === markdownToHtml(longer)).toBe(true)
      expect(host.firstElementChild === block).toBe(true)
    }
  })

  test("keeps a task's box named by its words as they arrive", async () => {
    const element = await fresh()
    element.streaming = true
    element.text = '- [ ] Write'
    await element.updateComplete
    const box = element.querySelector('helix-headless-checkbox')
    expect(box?.getAttribute('aria-label')).toBe('Write')
    element.text = '- [ ] Write the *plan*'
    await element.updateComplete
    expect(element.querySelector('helix-headless-checkbox')).toBe(box)
    expect(box?.getAttribute('aria-label')).toBe('Write the plan')
  })

  test('draws a line of thousands of quote marks', async () => {
    const element = await fresh()
    element.text = `${'>'.repeat(5000)} deep`
    await element.updateComplete
    expect(element.textContent).toContain('deep')
  })

  test('is busy while streaming, and says so through a state', async () => {
    const element = await fresh()
    element.streaming = true
    await element.updateComplete
    const internals = internalsOf(element)
    expect(internals.ariaBusy).toBe('true')
    expect(hasState(element, 'streaming')).toBe(true)
    element.streaming = false
    await element.updateComplete
    expect(internals.ariaBusy).toBeNull()
  })

  test('names an alert in the words it is given', async () => {
    const element = await fresh()
    element.noteHeading = 'Hinweis'
    element.text = '> [!NOTE]\n> Text'
    await element.updateComplete
    expect(element.querySelector('[slot="heading"]')?.textContent).toBe('Hinweis')
  })
})

describe('markdown streamed one character at a time', () => {
  const REPLY = [
    '## Plan',
    '',
    'We change **three things**, in order. See [the guide](https://fusion.dev/design) first.',
    '',
    '1. Read the `config` file.',
    '2. Update the *schema*:',
    '   - add a column',
    '   - [x] keep the old one',
    '',
    '> [!WARNING]',
    '> Back up the database before you start.',
    '',
    '```ts',
    'const table = await db.table("users")',
    'await table.addColumn("plan", "text")',
    '```',
    '',
    '| Step | What happens |',
    '| :-- | --: |',
    '| 1 | The file is read |',
    '| 2 | The schema is changed, and every row gains the new column |',
    '',
    '---',
    '',
    'That is all ~~for now~~.',
  ].join('\n')

  /* A page translated while a reply streams. The end was drawn as finished, so
     bold text went back to its asterisks until the next word. */
  test('keeps reading its end as still arriving when its words change', async () => {
    const element = await fresh()
    element.streaming = true
    element.text = 'Some **bold'
    await element.updateComplete
    element.noteHeading = 'Hinweis'
    await element.updateComplete
    expect(element.innerHTML).toBe('<p>Some <strong>bold</strong></p>')
  })

  test('changes nothing in the items and rows above the one arriving', async () => {
    for (const [head, piece] of [
      ['', '- an **item**\n'],
      ['| a |\n| - |\n', '| a **cell** |\n'],
    ]) {
      const element = await fresh()
      element.streaming = true
      element.text = head + (piece ?? '').repeat(20)
      await element.updateComplete
      const seen: MutationRecord[] = []
      const observer = new MutationObserver((records) => seen.push(...records))
      observer.observe(element, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      })
      element.text += (piece ?? '').slice(0, 5)
      await element.updateComplete
      seen.push(...observer.takeRecords())
      observer.disconnect()
      expect(seen.map(({ addedNodes, type }) => [type, addedNodes.length])).toEqual([
        ['childList', 1],
      ])
    }
  })

  test('replaces no top-level block, and ends as the finished document draws', async () => {
    const element = await fresh()
    element.streaming = true
    let previous: Element[] = []
    let replaced = 0
    for (let at = 1; at <= REPLY.length; at += 1) {
      element.text = REPLY.slice(0, at)
      await element.updateComplete
      const now = [...element.children]
      /* Not even the open block: what was drawn stays drawn. */
      previous.forEach((block, index) => {
        if (now[index] !== block) {
          replaced += 1
        }
      })
      previous = now
    }
    element.streaming = false
    await element.updateComplete
    expect(replaced).toBe(0)
    const { markdownToHtml } = await import('@fusion.dev/helix-core/markdown')
    expect(element.innerHTML).toBe(
      markdownToHtml(REPLY, {
        tags: {
          callout: 'helix-headless-callout',
          checkbox: 'helix-headless-checkbox',
          codeBlock: 'helix-headless-code-block',
        },
      }),
    )
  })
})
