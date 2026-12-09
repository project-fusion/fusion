// Captures the web gallery in light and dark mode, and runs the frame bench.
// `node capture.mjs <out dir> [bench counts...]`, after `bun build`, from
// this folder, with `node_modules` linked to a checkout that has Playwright.

import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'

const [out = '.', ...counts] = process.argv.slice(2)
const root = new URL('./dist/', import.meta.url).pathname
const types = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript' }
const server = createServer(async (request, response) => {
  const path = join(root, new URL(request.url, 'http://x').pathname)
  let body
  try {
    body = await readFile(path)
  } catch {
    response.writeHead(404).end()
    return
  }
  response.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain' })
  response.end(body)
}).listen(0)
const port = server.address().port

const browser = await chromium.launch({
  args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'],
  channel: 'chrome',
})
for (const mode of ['light', 'dark']) {
  const page = await browser.newPage({
    deviceScaleFactor: 2,
    viewport: { height: 1000, width: 1200 },
  })
  await page.goto(`http://localhost:${port}/gallery.html?mode=${mode}`)
  await page.waitForFunction(() => customElements.get('helix-card'))
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/web-${mode}.png` })
  await page.close()
}
for (const count of counts) {
  const page = await browser.newPage({ viewport: { height: 1000, width: 1200 } })
  await page.goto(`http://localhost:${port}/gallery.html?bench=${count}`)
  await page.waitForFunction(() => window.result, null, { timeout: 120000 })
  const result = await page.evaluate(() => window.result)
  console.log(
    `web bench ${count}: ${JSON.stringify(result, (_k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))}`,
  )
  await page.close()
}
await browser.close()
server.close()
