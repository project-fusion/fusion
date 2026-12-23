#!/usr/bin/env bun
/**
 * Opens links that carry somebody's work on the production build in Chromium,
 * and fails where the page treats it as ours.
 *
 * A unit spec sees the comparison. This sees what the page does with it: which
 * document the preview loads, what it runs, and what leaves it.
 *
 * - A link to our example, spelled out or not, runs.
 * - A link with other code waits for Run Example, with the code on screen
 *   whatever the link says about the panes.
 * - While it runs the line above it stays, and nothing it does reaches another
 *   address: a request, a picture, a form, or a move of its frame.
 * - Choosing one of our examples after it leaves nothing of it.
 * - What a reader types runs, and runs again after a reload.
 * - A theme link's font stylesheet waits for Load Stylesheet.
 *
 * Run after `next build`: `bun run shared-links`, or `--origin` with the
 * address of a build that is already being served.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const site = join(import.meta.dirname, '..')
const PORT = 3421
const { values } = parseArgs({ options: { origin: { type: 'string' } } })
const origin = values.origin ?? `http://127.0.0.1:${PORT}`
const ELSEWHERE = 'https://elsewhere.example'

const server = values.origin
  ? undefined
  : spawn('bunx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(PORT)], {
      cwd: site,
      stdio: ['ignore', 'ignore', 'inherit'],
    })

const ready = async () => {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      if ((await fetch(origin)).ok) {
        return
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new Error(`next start did not answer on ${origin} within a minute`)
}

const encode = (text) => Buffer.from(text).toString('base64url')

/** Tries each way out of the frame, the last three on a press. */
const CHANGED = `<p id="said">Changed</p>
<form action="${ELSEWHERE}/form"><button id="send">Send</button></form>
<button id="move">Move</button>
<button id="post">Post</button>
<script>
  const said = document.querySelector('#said')
  said.textContent = 'Ran'
  fetch('${ELSEWHERE}/fetch', { mode: 'no-cors' }).catch(() => {})
  new Image().src = '${ELSEWHERE}/picture'
  navigator.sendBeacon('${ELSEWHERE}/beacon', 'x')
  document.querySelector('form').addEventListener('submit', () => { said.textContent = 'Submitted' })
  document.querySelector('#move').onclick = () => { location.href = '${ELSEWHERE}/move' }
  document.querySelector('#post').onclick = () => document.querySelector('form').submit()
</script>`

/** What a reader types. */
const TYPED = '<p id="said">Typed</p>'

const failures = []
const check = (name, held, said) => {
  console.log(`  ${held ? 'ok  ' : 'FAIL'} ${name}`)
  if (!held) {
    failures.push(`${name}. ${JSON.stringify(said)}`)
  }
}

let browser
try {
  await ready()
  browser = await chromium.launch(
    process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {},
  )
  const context = await browser.newContext({ viewport: { height: 900, width: 1440 } })
  /* Every request to the other address, answered here, so none leaves. */
  const left = []
  await context.route(`${ELSEWHERE}/**`, (route) => {
    left.push(new URL(route.request().url()).pathname)
    return route.fulfill({ body: '', contentType: 'text/css' })
  })
  const run = (page) => page.getByRole('button', { name: 'Run Example' })
  const notice = (page) => page.getByText('Fusion did not write it.')
  const frame = (page) => page.frameLocator('helix-sandbox-preview iframe')
  const source = (page) =>
    page.locator('helix-sandbox-preview').evaluate((host) => host.src.replace(/.*\//, ''))
  const settle = (page) => page.waitForTimeout(1500)
  const open = async (path) => {
    const page = await context.newPage()
    await page.goto(`${origin}${path}`, { waitUntil: 'load' })
    await page.waitForFunction(
      () => (document.querySelector('helix-sandbox-editor')?.value ?? '').length > 3,
    )
    await settle(page)
    return page
  }

  const ours = await open('/design/sandbox?e=card.preview')
  const code = await ours
    .locator('helix-sandbox-editor')
    .first()
    .evaluate((host) => host.value)
  check(
    'our example runs',
    (await source(ours)) === 'frame.html' && (await run(ours).count()) === 0,
    await source(ours),
  )
  await ours.close()

  const spelled = await open(`/design/sandbox?e=card.preview#m=${encode(code)}`)
  check('our example, spelled out, runs', (await source(spelled)) === 'frame.html', code)
  await spelled.close()

  const styled = await open(`/design/sandbox?e=card.preview#c=${encode('p { color: red }')}`)
  check('changed styles alone wait', (await run(styled).count()) === 1, await source(styled))
  await styled.close()

  const page = await open(`/design/sandbox?e=card.preview&panes=preview#m=${encode(CHANGED)}`)
  check(
    'changed code waits',
    (await run(page).isVisible()) && (await frame(page).locator('#said').count()) === 0,
    await source(page),
  )
  check(
    'the code is on screen',
    await page.locator('helix-sandbox-editor').first().isVisible(),
    page.url(),
  )
  await run(page).click()
  await frame(page).getByText('Ran').waitFor()
  check('the line stays while it runs', await notice(page).isVisible(), await source(page))
  await frame(page).locator('#send').click()
  check(
    'its form still raises submit',
    (await frame(page).locator('#said').textContent()) === 'Submitted',
    await frame(page).locator('#said').textContent(),
  )
  await frame(page).locator('#move').click()
  await settle(page)
  await page.close()
  const posting = await open(`/design/sandbox?e=card.preview#m=${encode(CHANGED)}`)
  await run(posting).click()
  await frame(posting).locator('#post').click()
  await settle(posting)
  check('nothing it did reached another address', left.length === 0, left)
  await posting.close()

  const leaving = await open(`/design/sandbox?e=card.preview#m=${encode(CHANGED)}`)
  await run(leaving).click()
  await settle(leaving)
  await leaving
    .locator('helix-tree-item[value^="card/"]:not([value="card/preview"])')
    .first()
    .click()
  await settle(leaving)
  const drawn = await Promise.all(
    leaving
      .frames()
      .filter((one) => new URL(one.url()).pathname.startsWith('/sandbox/'))
      .map(async (one) => [
        new URL(one.url()).pathname,
        await one.evaluate(() => document.querySelector('#said') !== null),
      ]),
  )
  check(
    'our example after it has a frame of its own',
    drawn.length === 1 && drawn[0][0] === '/sandbox/frame.html' && !drawn[0][1],
    drawn,
  )
  await leaving.close()

  const typing = await open('/design/sandbox?e=card.preview')
  await typing.locator('helix-sandbox-editor').first().click()
  await typing.keyboard.press('ControlOrMeta+A')
  await typing.keyboard.insertText(TYPED)
  await frame(typing).getByText('Typed').waitFor()
  await settle(typing)
  check('what a reader types runs', (await source(typing)) === 'frame.html', await source(typing))
  await typing.reload({ waitUntil: 'load' })
  await frame(typing).getByText('Typed').waitFor({ timeout: 15_000 })
  check('and runs again after a reload', (await run(typing).count()) === 0, typing.url())
  const copied = await open(typing.url().slice(origin.length))
  check('the same address, from a link, waits', (await run(copied).count()) === 1, typing.url())
  await copied.close()
  await typing.close()

  const theme = await context.newPage()
  const sheet = encodeURIComponent(`${ELSEWHERE}/brand.css`)
  await theme.goto(`${origin}/design/theme?font-css=${sheet}`, { waitUntil: 'load' })
  const load = theme.getByRole('button', { name: 'Load Stylesheet' })
  await load.waitFor()
  await settle(theme)
  check('a theme link’s stylesheet waits', left.length === 0, left)
  await load.click()
  await settle(theme)
  check('and loads after the press', left.includes('/brand.css'), left)
} finally {
  await browser?.close()
  server?.kill()
}

if (failures.length > 0) {
  console.error(`\nshared links: ${failures.length} failed\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log('shared links: every link was treated as whose it is')
