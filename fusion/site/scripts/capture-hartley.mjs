#!/usr/bin/env bun
/**
 * Pictures the Hartley desktop app for the site, in light and dark, at twice
 * the pixels of the layout that shows them.
 *
 * ```sh
 * bun fusion/site/scripts/capture-hartley.mjs [--app http://localhost:4191] [--keep]
 * ```
 *
 * **The real app against a real host, with nothing of yours in it.** The
 * script makes a scratch home under the system's temporary folder, with its
 * own `XDG_DATA_HOME` and `XDG_CONFIG_HOME`, writes the invented workspace in
 * `capture-hartley.seed.mjs` into it, and serves a scripted model on
 * localhost in place of Anthropic's API. Each seeded session runs through
 * `hartley run`, so the traces the app opens are ones Hartley wrote. Then it
 * starts `hartley host` on a socket of its own and the desktop app's bridge on
 * a free port, and drives the interface with Playwright.
 *
 * **The interface is the desktop app's development server**, its `ui`
 * script, on 4191, and the script uses the one already running there. `--app`
 * names another. The binary is this checkout's `target/debug/hartley`, or
 * `HARTLEY_BIN`, and the browser is Playwright's Chromium, or `CHROMIUM` where
 * the installed one is another version's.
 *
 * **Never the person's own Hartley.** The host listens on a socket in the
 * scratch home, the bridge on a free port that is never 4192, and nothing
 * reads or writes `~/.config/hartley` or `~/.local/share/hartley`.
 *
 * **Voice mode needs the desktop app's shell**, which holds the microphone. A
 * page in a browser has none, so for that one picture the script stands in for
 * the shell's native layer: the host's lines go over the bridge as the app's
 * would, and the voice session reports that it is listening.
 *
 * It writes `public/media/hartley/<shot>-<mode>.webp`, and leaves the scratch
 * home behind only with `--keep`.
 */
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { FILES, HEARD, LIVE, QUERY, SESSIONS } from './capture-hartley.seed.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..', '..')
const OUT = join(HERE, '..', 'public', 'media', 'hartley')

const { values } = parseArgs({
  options: {
    app: { default: 'http://localhost:4191', type: 'string' },
    keep: { default: false, type: 'boolean' },
  },
})
const BINARY = process.env.HARTLEY_BIN ?? join(ROOT, 'target', 'debug', 'hartley')
/** The key the scripted model is sent, which it ignores. It opens nothing. */
const KEY = 'capture-not-a-key'

/** The window the app is pictured in, in CSS pixels. */
const WINDOW = { height: 800, width: 1280 }

/* ── The scripted model ─────────────────────────────────────────────── */

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (content ?? [])
        .map((block) => block.text ?? (typeof block.content === 'string' ? block.content : ''))
        .join('\n')

/** The streamed Anthropic response for one turn. */
function stream(turn) {
  const events = [
    [
      'message_start',
      {
        message: {
          content: [],
          id: `msg_${crypto.randomUUID()}`,
          model: 'claude-sonnet-5-5',
          role: 'assistant',
          type: 'message',
          usage: { input_tokens: 1840, output_tokens: 1 },
        },
        type: 'message_start',
      },
    ],
  ]
  const blocks = [
    ...(turn.text ? [{ text: turn.text, type: 'text' }] : []),
    ...(turn.tools ?? []).map(([name, input]) => ({ input, name, type: 'tool_use' })),
  ]
  blocks.forEach((block, index) => {
    if (block.type === 'text') {
      events.push([
        'content_block_start',
        { content_block: { text: '', type: 'text' }, index, type: 'content_block_start' },
      ])
      events.push([
        'content_block_delta',
        { delta: { text: block.text, type: 'text_delta' }, index, type: 'content_block_delta' },
      ])
    } else {
      events.push([
        'content_block_start',
        {
          content_block: {
            id: `toolu_${crypto.randomUUID().replaceAll('-', '')}`,
            input: {},
            name: block.name,
            type: 'tool_use',
          },
          index,
          type: 'content_block_start',
        },
      ])
      events.push([
        'content_block_delta',
        {
          delta: { partial_json: JSON.stringify(block.input), type: 'input_json_delta' },
          index,
          type: 'content_block_delta',
        },
      ])
    }
    events.push(['content_block_stop', { index, type: 'content_block_stop' }])
  })
  const tools = (turn.tools ?? []).length > 0
  events.push([
    'message_delta',
    {
      delta: { stop_reason: tools ? 'tool_use' : 'end_turn' },
      type: 'message_delta',
      usage: { output_tokens: 160 },
    },
  ])
  events.push(['message_stop', { type: 'message_stop' }])
  return events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('')
}

const SCRIPTED = [...SESSIONS, LIVE]

/**
 * Answers each request from the seed: a naming request with the session's
 * title and summary, and a turn of the agent loop with the next turn of its
 * session, counted by the model turns already in the request.
 */
function answer(body) {
  const system = textOf(body.system)
  const said = (body.messages ?? []).map((message) => textOf(message.content)).join('\n')
  const session = SCRIPTED.find((one) => `${system}\n${said}`.includes(one.task))
  if (system.includes('You name a coding session')) {
    return { text: session ? `${session.title}\n${session.summary}` : 'Session\nA session.' }
  }
  if (!session || !(body.tools?.length > 0)) {
    return { text: 'Noted.' }
  }
  const step = (body.messages ?? []).filter((message) => message.role === 'assistant').length
  return session.turns[step] ?? { text: 'Done.' }
}

function serveModel() {
  return Bun.serve({
    async fetch(request) {
      const body = await request.json().catch(() => ({}))
      return new Response(stream(answer(body)), {
        headers: { 'content-type': 'text/event-stream' },
      })
    },
    hostname: '127.0.0.1',
    port: 0,
  })
}

/* ── The scratch home ───────────────────────────────────────────────── */

/** A port nothing listens on. Never 4192, which is the person's own bridge. */
async function freePort() {
  for (;;) {
    const port = await new Promise((done, fail) => {
      const server = createServer()
      server.once('error', fail)
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address()
        server.close(() => done(port))
      })
    })
    if (port !== 4192) {
      return port
    }
  }
}

async function home(modelBase) {
  /* Short, because a socket's path may be no longer than about 100 bytes. */
  const root = await mkdtemp(join(tmpdir(), 'hartley-shots-'))
  const project = join(root, 'larkspur')
  for (const [path, text] of Object.entries(FILES)) {
    await mkdir(dirname(join(project, path)), { recursive: true })
    await writeFile(join(project, path), text)
  }
  const git = (...args) =>
    spawnSync('git', args, {
      cwd: project,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-10-12T09:00:00',
        GIT_AUTHOR_EMAIL: 'dev@larkspur.example',
        GIT_AUTHOR_NAME: 'Larkspur',
        GIT_COMMITTER_DATE: '2026-10-12T09:00:00',
        GIT_COMMITTER_EMAIL: 'dev@larkspur.example',
        GIT_COMMITTER_NAME: 'Larkspur',
      },
    })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-q', '-m', 'Storefront')
  await mkdir(join(root, 'config', 'hartley'), { recursive: true })
  await writeFile(
    join(root, 'config', 'hartley', 'config.toml'),
    [
      'model = "claude-sonnet-5-5"',
      '',
      '[providers.anthropic]',
      `base = "${modelBase}"`,
      '',
      '[tools]',
      'shell = true',
      '',
      /* Commands may reach the network, so a shell call cannot be undone
         and Ask holds it for the person: the approval the tray shows. */
      '[sandbox]',
      'network = true',
      '',
      /* Helix's plugin starts its MCP server with npx, which a scratch home
         has no cache for, and a session would open with a note saying so. */
      '[plugins.builtin]',
      'helix = false',
      '',
      /* A local model and another maker's, as a person adds their own, so
         the model picker lists more than the catalog. */
      '[models.qwen3-coder]',
      'api = "ollama"',
      'id = "qwen3-coder:30b"',
      'name = "Qwen3 Coder 30B"',
      'reasoning = false',
      '',
      '[models.gpt-oss]',
      'api = "ollama"',
      'id = "gpt-oss:20b"',
      'name = "gpt-oss 20B"',
      'reasoning = true',
      '',
      '[models.gemini-pro]',
      'api = "gemini"',
      'id = "gemini-2.5-pro"',
      'name = "Gemini 2.5 Pro"',
      '',
      '[onboarding]',
      'dismissed = true',
      'done = ["tour", "task", "voice"]',
      '',
    ].join('\n'),
  )
  const env = {
    ...process.env,
    ANTHROPIC_API_KEY: KEY,
    HOME: root,
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_DATA_HOME: join(root, 'data'),
  }
  return { env, project, root }
}

/**
 * Runs `hartley` in the scratch home and answers what it printed. Never
 * synchronous: the scripted model is served from this process, so blocking it
 * would leave the run waiting on a model that cannot answer.
 */
async function hartley(scratch, args) {
  const child = Bun.spawn([BINARY, ...args, '--project', scratch.project], {
    env: scratch.env,
    stderr: 'pipe',
    stdout: 'pipe',
  })
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (status !== 0) {
    throw new Error(`hartley ${args.join(' ')} failed:\n${stdout}${stderr}`)
  }
  return stdout
}

/** Runs each seeded session, oldest first, and names it as the app would. */
async function seed(scratch) {
  await hartley(scratch, ['trust'])
  const ids = {}
  for (const session of SESSIONS) {
    const report = JSON.parse(await hartley(scratch, ['run', session.task, '--json']))
    if (report.finish !== 'done') {
      throw new Error(`the seeded session "${session.title}" ended ${report.finish}`)
    }
    ids[session.title] = report.session
    const names = join(scratch.env.XDG_DATA_HOME, 'hartley', 'names')
    await mkdir(names, { recursive: true })
    await writeFile(
      join(names, `${report.session}.json`),
      JSON.stringify({ byPerson: false, summary: session.summary, title: session.title }),
    )
    /* A second apart, so the list orders them as they were run. */
    await Bun.sleep(1100)
  }
  return ids
}

/** Starts the host on a socket of its own and the bridge in front of it. */
async function serve(scratch) {
  const socket = join(scratch.root, 'h.sock')
  const log = Bun.file(join(scratch.root, 'host.log')).writer()
  const host = Bun.spawn([BINARY, 'host', '--socket', socket, '--project', scratch.project], {
    env: scratch.env,
    stderr: 'pipe',
    stdout: 'ignore',
  })
  void (async () => {
    for await (const chunk of host.stderr) {
      log.write(chunk)
      log.flush()
    }
  })()
  for (let tries = 0; tries < 100; tries += 1) {
    const ready = await Bun.connect({ socket: { data() {} }, unix: socket }).then(
      (connection) => {
        connection.end()
        return true
      },
      () => false,
    )
    if (ready) {
      break
    }
    await Bun.sleep(100)
  }
  /* The bridge asks `hartley host --where` for the socket, so a script of
     ours names it: the scratch home's own, never the person's. */
  const shim = join(scratch.root, 'hartley-where')
  await writeFile(
    shim,
    `#!/bin/sh\nif [ "$1" = host ] && [ "$2" = --where ]; then echo '${socket}'; exit 0; fi\nexec '${BINARY}' "$@"\n`,
    { mode: 0o755 },
  )
  const port = await freePort()
  const bridge = Bun.spawn(
    ['bun', join(ROOT, 'hartley', 'desktop', 'scripts', 'bridge.mjs'), '--port', String(port)],
    { env: { ...scratch.env, HARTLEY_BIN: shim }, stderr: 'ignore', stdout: 'ignore' },
  )
  await Bun.sleep(800)
  return { bridge, host, url: `ws://127.0.0.1:${port}` }
}

/* ── The pictures ───────────────────────────────────────────────────── */

/**
 * The shell's native layer, for the voice picture: the host's lines over the
 * bridge, as the shell carries them, and a voice session that hears `heard`.
 * Run in the page before it loads, so the app finds itself in its window.
 */
function shell({ bridge, heard, project }) {
  let next = 1
  let socket
  window.isTauri = true
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
  const answers = {
    host_close: () => socket?.close(),
    host_open: ({ closed, lines }) =>
      new Promise((done, fail) => {
        socket = new WebSocket(bridge)
        socket.onmessage = (event) => lines.onmessage(event.data)
        socket.onclose = () => closed.onmessage(null)
        socket.onopen = () => done(1)
        socket.onerror = fail
      }),
    host_send: ({ line }) => socket.send(line),
    project: () => project,
    voice_microphone: () => 'granted',
    voice_needed: () => [],
    voice_open: ({ events }) => {
      const say = (event) => events.onmessage(event)
      setTimeout(() => say({ kind: 'phase', phase: 'hearing' }), 200)
      let tick = 0
      setInterval(() => {
        tick += 1
        const bands = Array.from(
          { length: 16 },
          (_, at) => 0.25 + 0.6 * Math.abs(Math.sin(at * 0.7 + tick * 0.35)),
        )
        say({ bands, kind: 'level', level: 0.55 })
      }, 80)
      setTimeout(() => say({ kind: 'partial', text: heard }), 600)
      return 1
    },
    voice_status: () => ({
      echoCancellation: true,
      engines: [],
      keySources: { assemblyai: null, deepgram: null, elevenlabs: null, openai: null },
      keys: { assemblyai: false, deepgram: false, elevenlabs: false, openai: false },
      microphone: true,
      models: [],
      speakers: true,
      systemVoices: true,
    }),
    voice_voices: () => [],
  }
  window.__TAURI_INTERNALS__ = {
    convertFileSrc: (path) => path,
    invoke: async (command, args) =>
      answers[command]
        ? answers[command](args ?? {})
        : command.startsWith('plugin:event')
          ? next++
          : null,
    metadata: {
      currentWebview: { label: 'main', windowLabel: 'main' },
      currentWindow: { label: 'main' },
    },
    transformCallback: () => next++,
    unregisterCallback: () => undefined,
  }
}

/** Somewhere the pointer hovers nothing, so no tooltip or row lights up. */
const rest = (page) => page.mouse.move(WINDOW.width - 4, WINDOW.height - 4)

/** Opens the app on the scratch host, through the bridge or the stand-in shell. */
async function open(context, up, scratch, inShell) {
  const page = await context.newPage()
  if (inShell) {
    await page.addInitScript(shell, { bridge: up.url, heard: HEARD, project: scratch.project })
    await page.goto(`${values.app}/`)
  } else {
    const asked = new URLSearchParams({ host: up.url, project: scratch.project })
    await page.goto(`${values.app}/?${asked}`)
  }
  return page
}

/** Opens the discount session with its steps unfolded. */
async function conversation(page) {
  await page.getByText('Discount applied twice').first().click()
  await page.getByText('Fixed.').first().waitFor()
  for (const steps of await page.getByText(/^\d+ steps$/).all()) {
    await steps.click()
  }
  await rest(page)
  await page.waitForTimeout(800)
}

/**
 * The transcript's column, and a margin either side: from where `reply`
 * starts to where the person's message `asked` ends, which is as wide as the
 * composer.
 */
async function column(page, reply, asked) {
  const start = await page.getByText(reply).first().boundingBox()
  const end = await page.getByText(asked).last().boundingBox()
  return { left: start.x - 24, right: end.x + end.width + 36 }
}

const DISCOUNT = ['I added a test', 'The cart total is wrong']

const below = async (page, top, [reply, asked] = DISCOUNT) => {
  const { left, right } = await column(page, reply, asked)
  return { height: WINDOW.height - top, width: right - left, x: left, y: top }
}

/**
 * Each picture: how to reach it, and the part of the window it keeps, or the
 * whole window where it keeps everything.
 */
const SHOTS = {
  approval: {
    async take(page) {
      await page.locator('helix-chat-composer').first().click()
      await page.keyboard.type(LIVE.task)
      await page.keyboard.press('Enter')
      await page.getByText('Allow once').first().waitFor({ timeout: 60_000 })
      await rest(page)
      await page.waitForTimeout(800)
      const asked = await page.getByText(LIVE.task).last().boundingBox()
      return below(page, asked.y - 24, ['The notes are in', LIVE.task])
    },
  },
  conversation: {
    /* In the stand-in shell, so the header leaves the window controls their
       place, as the desktop window does, and the site draws them there. */
    inShell: true,
    async take(page) {
      await conversation(page)
      return undefined
    },
  },
  models: {
    async take(page) {
      await conversation(page)
      await page.locator('#hartley-model').click()
      const subscriptions = page.getByText('Your subscriptions')
      await subscriptions.waitFor()
      await rest(page)
      await page.waitForTimeout(600)
      return below(page, (await subscriptions.boundingBox()).y - 300)
    },
  },
  search: {
    async take(page) {
      await conversation(page)
      await page.keyboard.press('ControlOrMeta+k')
      await page.keyboard.type(QUERY)
      await page
        .getByText(/\d+ matches/)
        .first()
        .waitFor()
      await rest(page)
      await page.waitForTimeout(600)
      const palette = await page.getByRole('dialog', { name: 'Commands' }).boundingBox()
      /* The palette alone: the page dimmed behind it is a session cut
         through, and the site's frame rounds the corners. */
      return palette
    },
  },
  voice: {
    inShell: true,
    async take(page) {
      await conversation(page)
      await page.keyboard.press('ControlOrMeta+Shift+d')
      await page.getByText(HEARD).waitFor()
      await rest(page)
      await page.waitForTimeout(800)
      /* From the second group of steps, which sits over the last reply, so
         the picture opens on a whole row. */
      const fixed = await page.getByText('Fixed.').first().boundingBox()
      return below(page, fixed.y - 140)
    },
  },
}

/**
 * The widest each picture is written, in pixels: twice the widest the site
 * shows it. The window in the page's hero, and a detail of it beside a
 * section's words.
 */
const WIDTHS = { approval: 1440, conversation: 2240, models: 1440, search: 1440, voice: 1440 }

async function picture(browser, up, scratch, name, mode) {
  const context = await browser.newContext({
    colorScheme: mode,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    viewport: WINDOW,
  })
  const page = await open(context, up, scratch, SHOTS[name].inShell)
  const clip = await SHOTS[name].take(page)
  const shot = await page.screenshot(clip ? { clip } : {})
  const file = join(OUT, `${name}-${mode}.webp`)
  const { width } = await sharp(shot).metadata()
  await sharp(shot)
    .resize(Math.min(width, WIDTHS[name]))
    .webp({ quality: 82, smartSubsample: true })
    .toFile(file)
  console.log(`hartley shots: wrote ${file}`)
  await context.close()
}

{
  const model = serveModel()
  const scratch = await home(`http://127.0.0.1:${model.port}`)
  let up
  let browser
  try {
    await seed(scratch)
    up = await serve(scratch)
    await mkdir(OUT, { recursive: true })
    browser = await chromium.launch(
      process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
    )
    /* The approval runs a task of its own, which joins the sessions list, so
       it comes last in both modes and no other picture shows it. */
    for (const name of ['conversation', 'models', 'search', 'voice', 'approval']) {
      for (const mode of ['light', 'dark']) {
        await picture(browser, up, scratch, name, mode)
      }
    }
  } finally {
    await browser?.close()
    up?.bridge.kill()
    up?.host.kill()
    model.stop(true)
    if (values.keep) {
      console.log(`hartley shots: kept ${scratch.root}`)
    } else {
      await rm(scratch.root, { force: true, recursive: true })
    }
  }
}
