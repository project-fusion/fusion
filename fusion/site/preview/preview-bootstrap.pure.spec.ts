import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { bootstrap } from './preview-bootstrap'

const SITE = 'https://site.test'
const CONFIG = {
  fonts: [],
  patience: 15_000,
  script: './frame.js?v=1',
  scriptPatience: 60_000,
  styles: './frame.css?v=1',
  stylesPatience: 3000,
}

interface Asked {
  as: string
  id: string
  path: string
}

interface Script {
  onerror?: () => void
  onload?: () => void
  remove: () => void
  src?: string
  textContent?: string
}

/** The frame's document, its page, and what passes between them. */
const frame = ({
  ancestor = SITE,
  styled = true,
}: {
  ancestor?: string
  /** Whether the stylesheet is there at once. */
  styled?: boolean
} = {}) => {
  const asked: Asked[] = []
  const kept: Script[] = []
  const appended: Script[] = []
  const sheets: Script[] = []
  const heard: ((event: unknown) => void)[] = []
  const parent = { postMessage: (message: Asked) => asked.push(message) }
  const window = {
    addEventListener: (_: string, listener: (event: unknown) => void) => heard.push(listener),
    fetch: () => Promise.reject(new TypeError('offline')),
    parent,
    setTimeout: (run: () => void, wait: number) => setTimeout(run, wait),
  } as { helixPreviewLoad?: (src: string) => Promise<void> } & Record<string, unknown>
  const document = {
    createElement: (): Script => {
      const element: Script = {
        remove: () => {
          const at = kept.indexOf(element)
          if (at >= 0) {
            kept.splice(at, 1)
          }
        },
      }
      return element
    },
    documentElement: { style: {} as { colorScheme?: string } },
    head: {
      append: (element: Script) => {
        appended.push(element)
        kept.push(element)
      },
      prepend: (element: Script) => {
        sheets.push(element)
        if (styled) {
          element.onload?.()
        }
      },
    },
  }
  const location = { ancestorOrigins: [ancestor], href: `${SITE}/sandbox/frame.html` }
  /* Run as the page runs it: from its source, with its configuration. */
  new Function(
    'self',
    'window',
    'document',
    'location',
    `(${bootstrap})(${JSON.stringify(CONFIG)})`,
  )({ origin: 'null' }, window, document, location)
  const say = (data: unknown, { origin = SITE, source = parent as unknown } = {}) => {
    for (const listener of heard) {
      listener({ data, origin, source })
    }
  }
  const answer = (at: number, more: object, from = {}) =>
    say({ id: asked[at]?.id, type: 'helix-preview-fetched', ...more }, from)
  return {
    answer,
    appended,
    asked,
    direct: () => appended.filter((script) => script.src),
    document,
    kept,
    ran: () => appended.filter((script) => script.textContent),
    say,
    sheets,
    window,
  }
}

const SCRIPT = { body: 'run()', contentType: 'text/javascript; charset=utf-8', ok: true }

/** Lets the promises that are ready run. */
const settle = async () => {
  for (let turn = 0; turn < 12; turn++) {
    await Promise.resolve()
  }
}

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  jest.useRealTimers()
})

describe('the preview document’s script', () => {
  test('waits for the stylesheet, and downloads beside it', async () => {
    const page = frame({ styled: false })
    page.answer(0, { ok: false })
    await settle()
    page.answer(1, SCRIPT)
    await settle()
    expect(page.ran()).toEqual([])
    page.sheets[0]?.onload?.()
    await settle()
    expect(page.ran()).toHaveLength(1)
  })

  test('runs without a stylesheet that neither way brought', async () => {
    const page = frame({ styled: false })
    page.answer(0, { ok: false })
    await settle()
    page.answer(1, SCRIPT)
    page.sheets[0]?.onerror?.()
    await settle()
    expect(page.ran()).toEqual([])
    const said = jest.spyOn(console, 'error').mockImplementation(() => {})
    page.answer(2, { ok: false })
    await settle()
    expect(page.ran()).toHaveLength(1)
    said.mockRestore()
  })

  test('waits three seconds for the stylesheet, counted from when it is ready', async () => {
    const page = frame({ styled: false })
    page.answer(0, { ok: false })
    await settle()
    jest.advanceTimersByTime(10_000)
    page.answer(1, SCRIPT)
    await settle()
    jest.advanceTimersByTime(CONFIG.stylesPatience - 1)
    await settle()
    expect(page.ran()).toEqual([])
    jest.advanceTimersByTime(1)
    await settle()
    expect(page.ran()).toHaveLength(1)
  })

  test('comes through a page that answers, runs once, and leaves no copy of its text', async () => {
    const page = frame()
    expect(page.asked.map(({ path }) => path)).toEqual([''])
    page.answer(0, { ok: false })
    await settle()
    expect(page.asked.map(({ path }) => path)).toEqual(['', CONFIG.script])
    page.answer(1, SCRIPT)
    /* A second answer to the same request. */
    page.answer(1, SCRIPT)
    await settle()
    expect(page.ran()).toHaveLength(1)
    expect(page.ran()[0]?.textContent).toStartWith('run()\n')
    expect(page.kept).toEqual([])
    expect(page.direct()).toEqual([])
  })

  test('is loaded directly after two seconds of silence, and a late answer runs nothing', async () => {
    const page = frame()
    jest.advanceTimersByTime(1999)
    await settle()
    expect(page.direct()).toEqual([])
    jest.advanceTimersByTime(1)
    await settle()
    expect(page.direct().map(({ src }) => src)).toEqual([CONFIG.script])
    page.answer(0, SCRIPT)
    await settle()
    expect(page.ran()).toEqual([])
  })

  test('is asked for again where the direct load fails after silence', async () => {
    const page = frame()
    jest.advanceTimersByTime(2000)
    await settle()
    page.direct()[0]?.onerror?.()
    await settle()
    expect(page.asked.map(({ path }) => path)).toEqual(['', CONFIG.script])
    page.answer(1, SCRIPT)
    await settle()
    expect(page.ran()).toHaveLength(1)
  })

  test('is loaded directly where the page refuses it, or sends what is not a script', async () => {
    for (const answer of [{ ok: false }, { ...SCRIPT, contentType: 'text/css' }]) {
      const page = frame()
      page.answer(0, { ok: false })
      await settle()
      page.answer(1, answer)
      await settle()
      expect(page.ran()).toEqual([])
      expect(page.direct()).toHaveLength(1)
    }
  })

  test('is taken from no other window and no other origin', async () => {
    const page = frame()
    page.answer(0, { ok: false })
    await settle()
    page.answer(1, SCRIPT, { origin: 'https://evil.example' })
    page.answer(1, SCRIPT, { source: {} })
    await settle()
    expect(page.ran()).toEqual([])
    page.answer(1, SCRIPT)
    await settle()
    expect(page.ran()).toHaveLength(1)
  })

  test('is loaded directly at once inside another preview, whose page is not the site', async () => {
    const page = frame({ ancestor: 'null' })
    await settle()
    expect(page.asked).toEqual([])
    expect(page.direct()).toHaveLength(1)
  })

  test('a later script asks again after silence', async () => {
    const page = frame()
    jest.advanceTimersByTime(2000)
    await settle()
    page.direct()[0]?.onload?.()
    void page.window.helixPreviewLoad?.('./graph.js')
    await settle()
    expect(page.asked.map(({ path }) => path)).toEqual(['', ''])
    page.answer(1, { ok: false })
    await settle()
    expect(page.asked.at(-1)?.path).toBe('./graph.js')
  })
})

test('the document takes the page’s color mode from its parent alone', () => {
  const page = frame()
  page.say({ colorMode: 'light', type: 'helix-preview-render' }, { source: {} })
  expect(page.document.documentElement.style.colorScheme).toBeUndefined()
  page.say({ colorMode: 'dark', type: 'helix-preview-render' })
  expect(page.document.documentElement.style.colorScheme).toBe('dark')
})
