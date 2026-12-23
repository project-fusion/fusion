import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import type { LogGroup, LogLine, LogParser } from '@fusion.dev/helix-core/log'
import { hasLayout, hasState, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'
import type { LogSource } from './log-root.js'

/* A log handed text: what it draws, what it keeps, and what it says. */

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

interface Log extends HTMLElement {
  clear(): void
  done: boolean
  groups: readonly LogGroup[]
  limit: number
  lineNumbers: boolean
  lines: readonly LogLine[]
  parse: LogParser | undefined
  collapse: boolean
  level: string | undefined
  query: string
  source: LogSource | null
  text: string
  updateComplete: Promise<unknown>
  write(chunk: string): void
  writeLine(line: LogLine): void
}

type Drawn = HTMLElement & { updateComplete: Promise<unknown> }

const ESC = '\x1b'

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

const settle = async (element: Log): Promise<void> => {
  await Promise.resolve()
  await element.updateComplete
  await element.updateComplete
  await Promise.all(rows(element).map((row) => (row.firstElementChild as Drawn).updateComplete))
}

const rows = (element: Log): HTMLElement[] => [
  ...(element.shadowRoot?.querySelectorAll<HTMLElement>('[part="row"]') ?? []),
]

/** Each drawn row as a short string: a line's number and text, or a group's heading. */
const shape = (element: Log): string[] =>
  rows(element).map((row) => {
    const child = row.firstElementChild as Drawn
    if (child.localName === 'helix-headless-log-group') {
      const open = part(child, 'summary')?.getAttribute('aria-expanded') === 'true'
      return `[${child.getAttribute('heading')}${open ? '' : ' shut'}]`
    }
    const number = part(child, 'number')?.textContent
    const text = part(child, 'text')?.textContent ?? ''
    return number ? `${number} ${text}` : text
  })

const said = (element: Log): string => part(element, 'live')?.textContent?.trim() ?? ''

/* A box to window, which headless leaves to the consumer. */
const opened = async (attributes = ''): Promise<Log> => {
  const element = (await mount(
    `<helix-headless-log label="Build" ${attributes}></helix-headless-log>
    <style>helix-headless-log::part(log) { block-size: 20rem }</style>`,
  )) as Log
  await frame()
  await settle(element)
  return element
}

describe('text written to the log', () => {
  test('is drawn a line to a row, the line still being written last', async () => {
    const element = await opened('line-numbers')
    element.write('Installing dependencies\nCompiling 214 mod')
    await settle(element)
    expect(shape(element)).toEqual(['1 Installing dependencies', '2 Compiling 214 mod'])
    element.write('ules\n')
    await settle(element)
    expect(shape(element)).toEqual(['1 Installing dependencies', '2 Compiling 214 modules'])
  })

  test('starts a line over at a carriage return, so a progress bar is one row', async () => {
    const element = await opened()
    element.write('Uploading 10%\rUploading 80%\rUploading 100%')
    await settle(element)
    expect(shape(element)).toEqual(['Uploading 100%'])
  })

  test('draws ANSI colors as runs, through the stylesheet’s sixteen', async () => {
    const element = await opened()
    element.write(`${ESC}[1;31mFAIL${ESC}[0m styled/button\n`)
    await settle(element)
    const line = rows(element)[0]?.firstElementChild as Drawn
    const run = part(line, 'run') as HTMLElement
    expect(run.getAttribute('part')).toBe('run run-bold')
    expect(run.getAttribute('style')?.trim()).toBe('--log-run-color: var(--log-ansi-red);')
    expect(part(line, 'text')?.textContent).toBe('FAIL styled/button')
  })

  test('forwards a drawn line’s parts, so a page can style them', async () => {
    const element = await opened()
    element.write('ok\n')
    await settle(element)
    const line = rows(element)[0]?.firstElementChild as HTMLElement
    expect(line.getAttribute('exportparts')).toContain('number: line-number')
    expect(line.getAttribute('exportparts')).toContain('run-bold: line-run-bold')
  })

  test('reads each finished line with parse', async () => {
    const element = await opened()
    element.parse = (text) =>
      text.startsWith('::error::') ? { level: 'error', text: text.slice(9) } : undefined
    element.write('::error::Process completed with exit code 1\n')
    await settle(element)
    expect(element.lines).toEqual([{ level: 'error', text: 'Process completed with exit code 1' }])
    const line = rows(element)[0]?.firstElementChild as Drawn
    expect(part(line, 'line')?.getAttribute('part')).toBe('line line-error')
  })

  test('keeps only the newest lines past the limit, numbered as they were written', async () => {
    const element = await opened('line-numbers limit="2"')
    element.write('a\nb\nc\nd\n')
    await settle(element)
    expect(shape(element)).toEqual(['3 c', '4 d'])
    expect(part(element, 'dropped')?.textContent?.trim()).toBe('2 earlier lines are not kept')
    expect(part(element, 'dropped')?.hasAttribute('hidden')).toBe(false)
  })

  test('reads as plain text, the escape codes taken out', async () => {
    const element = await opened()
    element.write(`${ESC}[32mok${ESC}[0m\nstill going`)
    expect(element.text).toBe('ok\nstill going')
  })

  test('starts over on clear', async () => {
    const element = await opened()
    element.write('a\nb\n')
    await settle(element)
    element.clear()
    await settle(element)
    expect(rows(element)).toEqual([])
    expect(hasState(element, 'empty')).toBe(true)
  })
})

describe('a source', () => {
  test('is read to its end, bytes as UTF-8, and sets done', async () => {
    const element = await opened()
    const bytes = new TextEncoder().encode('Ready ✓\n')
    element.source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 7))
        controller.enqueue(bytes.slice(7))
        controller.close()
      },
    })
    const log = part(element, 'log') as HTMLElement
    await element.updateComplete
    expect(log.getAttribute('aria-busy')).toBe('true')
    for (let tries = 0; tries < 20 && !element.done; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await settle(element)
    expect(element.done).toBe(true)
    expect(shape(element)).toEqual(['Ready ✓'])
    expect(log.hasAttribute('aria-busy')).toBe(false)
    expect(said(element)).toBe('Finished')
  })

  test('can be an async iterable, and a new one stops reading the last', async () => {
    const element = await opened()
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    element.source = (async function* () {
      yield 'first\n'
      await held
      yield 'never\n'
    })()
    await new Promise((resolve) => setTimeout(resolve, 0))
    element.source = (async function* () {
      yield 'second\n'
    })()
    release()
    for (let tries = 0; tries < 20 && !element.done; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await settle(element)
    expect(element.lines.map((line) => line.text)).toEqual(['first', 'second'])
  })

  /* A keyed list reordering its elements moves them by taking each out and
     putting it back, in one task. */
  test('is read on when the log is moved in the page, and not read twice', async () => {
    const element = await opened()
    let writer: ReadableStreamDefaultController<string> | undefined
    let canceled = false
    element.source = new ReadableStream<string>({
      cancel() {
        canceled = true
      },
      start(controller) {
        writer = controller
      },
    })
    const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))
    const move = (): void => {
      const box = document.createElement('div')
      document.body.append(box)
      box.append(element)
    }
    writer?.enqueue('one\n')
    await wait()
    move()
    await wait()
    expect(canceled).toBe(false)
    writer?.enqueue('two\n')
    writer?.close()
    await wait()
    expect(element.lines.map((line) => line.text)).toEqual(['one', 'two'])
    expect(element.done).toBe(true)
    move()
    await wait()
    expect(element.lines).toHaveLength(2)
  })

  test('from an async iterable loses no text when the log is moved', async () => {
    const element = await opened()
    const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))
    element.source = (async function* () {
      for (const text of ['one', 'two', 'three', 'four']) {
        yield `${text}\n`
        await wait()
      }
    })()
    await wait()
    document.body.append(document.createElement('div'))
    document.body.lastElementChild?.append(element)
    for (let tries = 0; tries < 40 && !element.done; tries += 1) {
      await wait()
    }
    expect(element.lines.map((line) => line.text)).toEqual(['one', 'two', 'three', 'four'])
  })

  test('is canceled once the log has left the page', async () => {
    const element = await opened()
    let canceled = false
    element.source = new ReadableStream<string>({
      cancel() {
        canceled = true
      },
    })
    element.remove()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(canceled).toBe(true)
  })
})

describe('groups', () => {
  const groups: LogGroup[] = [
    { duration: '4s', heading: 'Install', id: 'install', status: 'done' },
    { heading: 'Test', id: 'test', open: true, status: 'running' },
  ]
  const lines: LogLine[] = [
    { group: 'install', text: 'added 214 packages' },
    { group: 'test', text: 'PASS core' },
  ]

  test('stand before their first line, shut unless they open', async () => {
    const element = await opened()
    element.groups = groups
    element.lines = lines
    await settle(element)
    expect(shape(element)).toEqual(['[Install shut]', '[Test]', 'PASS core'])
    const group = rows(element)[0]?.firstElementChild as HTMLElement
    expect(group.getAttribute('exportparts')).toContain('summary: group-summary-done')
  })

  test('open when pressed, and say which are open', async () => {
    const element = await opened()
    element.groups = groups
    element.lines = lines
    await settle(element)
    const expanded: string[] = []
    element.addEventListener('helix-expand', (event) =>
      expanded.push((event as CustomEvent<{ value: string }>).detail.value),
    )
    const group = rows(element)[0]?.firstElementChild as Drawn
    ;(part(group, 'summary') as HTMLButtonElement).click()
    await settle(element)
    expect(shape(element)).toEqual(['[Install]', 'added 214 packages', '[Test]', 'PASS core'])
    expect(expanded).toEqual(['install,test'])
  })

  test('are said when they finish or fail', async () => {
    const element = await opened()
    element.groups = groups
    element.lines = lines
    await settle(element)
    await frame()
    element.groups = [groups[0] as LogGroup, { ...(groups[1] as LogGroup), status: 'failed' }]
    await settle(element)
    expect(said(element)).toBe('Test failed')
  })
})

describe('a query', () => {
  test('shows only matching lines, marks each match, and opens their groups', async () => {
    const element = await opened()
    element.groups = [{ heading: 'Install', id: 'install' }]
    element.lines = [
      { text: 'Run started' },
      { group: 'install', text: 'added 214 packages' },
      { group: 'install', text: 'audited 215 Packages' },
    ]
    await settle(element)
    await frame()
    element.query = 'package'
    await settle(element)
    expect(shape(element)).toEqual(['[Install]', 'added 214 packages', 'audited 215 Packages'])
    const line = rows(element)[2]?.firstElementChild as Drawn
    expect(part(line, 'match')?.textContent).toBe('Package')
    expect(said(element)).toBe('2 lines match')
  })
})

describe('a level and collapse', () => {
  test('folds the lines written after `collapse` is set on a running log', async () => {
    const element = await opened()
    element.write('same\nsame\n')
    await settle(element)
    element.collapse = true
    element.write('same\nsame\n')
    expect(element.lines.map((line) => line.count ?? 1)).toEqual([1, 3])
  })

  test('folds lines set just before it, since a framework sets either first', async () => {
    const element = await opened()
    element.lines = [{ text: 'same' }, { text: 'same' }, { text: 'other' }]
    element.collapse = true
    await settle(element)
    expect(element.lines.map((line) => line.count ?? 1)).toEqual([2, 1])
  })

  test('folds repeats into one numbered line with its count, and shows only the lines loud enough', async () => {
    const element = await opened('collapse line-numbers')
    element.lines = [
      { level: 'log', text: 'render' },
      { level: 'log', text: 'render' },
      { level: 'warn', text: 'slow' },
      { level: 'log', text: 'idle' },
    ]
    await settle(element)
    await frame()
    await settle(element)
    expect(shape(element)).toEqual(['1 render', '2 slow', '3 idle'])
    const first = rows(element)[0]?.firstElementChild as Drawn
    expect(part(first, 'count-label')?.textContent?.trim()).toBe('2 times')
    element.level = 'warn'
    await settle(element)
    expect(shape(element)).toEqual(['2 slow'])
    expect(hasState(element, 'filtered')).toBe(true)
  })

  test('takes a line at a time as data, folding a repeat and letting the oldest go past the limit', async () => {
    const element = await opened('collapse limit="2"')
    element.writeLine({ level: 'warn', text: 'slow' })
    element.writeLine({ level: 'warn', text: 'slow' })
    element.writeLine({ level: 'log', text: 'idle' })
    await settle(element)
    await frame()
    await settle(element)
    expect(shape(element)).toEqual(['slow', 'idle'])
    expect(element.lines[0]?.count).toBe(2)
    element.writeLine({ level: 'error', text: 'Boom' })
    await settle(element)
    expect(element.lines.map((line) => line.text)).toEqual(['idle', 'Boom'])
  })
})

/* Every claim is about a box, so every one is the browser's. A real `scroll`
   event is needed: the browser runs an update between two listeners of one, and
   an event sent by a script does not. Setting `scrollTop` sends a real one. */
const browser = hasLayout() ? test : (): void => {}

describe('a log at its newest line', () => {
  interface Followed extends Log {
    pinned: boolean
  }

  const box = (element: Log): HTMLElement => part(element, 'log') as HTMLElement
  const fromEnd = (element: Log): number =>
    box(element).scrollHeight - box(element).clientHeight - box(element).scrollTop
  const frames = async (count = 4): Promise<void> => {
    for (let pass = 0; pass < count; pass += 1) {
      await frame()
    }
  }
  const long = async (): Promise<Followed> => {
    const element = (await opened()) as Followed
    box(element).style.overflow = 'auto'
    element.lines = Array.from({ length: 300 }, (_, at) => ({ text: `Line ${at}` }))
    await frames(8)
    return element
  }

  browser('shows a line as soon as it is written', async () => {
    const element = await long()
    expect(fromEnd(element)).toBeLessThan(2)
    element.write('one\ntwo\nthree\n')
    await frames()
    expect(fromEnd(element)).toBeLessThan(2)
    expect(element.pinned).toBe(true)
  })

  browser('lets the reader scroll up, and moves by what they scrolled', async () => {
    const element = await long()
    box(element).scrollTop -= 120
    await frames()
    expect(element.pinned).toBe(false)
    expect(Math.abs(fromEnd(element) - 120)).toBeLessThan(2)
  })

  browser('lets them go in small steps while lines arrive, and follows them back', async () => {
    const element = await long()
    for (let step = 0; step < 8; step += 1) {
      box(element).scrollTop -= 8
      await frames(2)
      element.write('more\n')
      await frames(2)
    }
    expect(element.pinned).toBe(false)
    expect(fromEnd(element)).toBeGreaterThan(64)
    box(element).scrollTop = box(element).scrollHeight
    await frames()
    element.write('last\n')
    await frames()
    expect(element.pinned).toBe(true)
    expect(fromEnd(element)).toBeLessThan(2)
  })

  browser('still follows after it is moved in the page', async () => {
    const element = await long()
    document.body.append(document.createElement('div'))
    document.body.lastElementChild?.append(element)
    await frames()
    expect(element.pinned).toBe(true)
    expect(fromEnd(element)).toBeLessThan(2)
  })

  browser('gives focus to the lines when the way back hides', async () => {
    const element = await long()
    box(element).scrollTop -= 200
    await frames()
    const back = part(element, 'resume-button') as HTMLElement
    back.focus()
    back.click()
    await frames()
    expect(element.shadowRoot?.activeElement).toBe(box(element))
  })
})
