#!/usr/bin/env bun
/**
 * Turns on every layer of every map on `/maps` in Chromium, and fails when
 * the site's content security policy blocks an address a layer needs.
 *
 * **What this guards is a layer that breaks without an error page.** The
 * policy was enforced on December 17, 2026 after a crawl that opened no
 * layers menu, and until December 22 choosing Satellite or Hybrid drew no
 * photographs, because the policy did not name their server.
 *
 * **The policy runs before the network.** A browser refuses a blocked address
 * before it asks, so each outside service is answered here, from a picture
 * this makes, and no run waits on one. What the policy lets through reaches
 * the answer and is counted; what it blocks never does.
 *
 * **Then the backup**: with Fusion's tile server refusing, the maps ask
 * OpenFreeMap, whose address the policy must name too.
 *
 * **And a map's first picture keeps its scale**: `mapSnapshot`'s, in a box
 * smaller than it, on a page with Helix's styles. They hold an `svg` to its
 * box's width, which drew a phone the whole view at 45%, under a map that
 * opened at full scale.
 *
 * Run after `next build`: `bun run map-layers`. It starts `next start` on its
 * own port. `SITE_ORIGIN` checks a server that is already up in its place, and
 * `SITE_CHROMIUM=chrome` uses the Chrome you have.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { mapSnapshot } from '@fusion.dev/helix-map/snapshot'
import { chromium } from 'playwright'

const site = join(import.meta.dirname, '..')
const PORT = 3419
const origin = process.env.SITE_ORIGIN ?? `http://127.0.0.1:${PORT}`

/** What the layers are drawn from: a host, or this site's own radar route. */
const PHOTOGRAPHS = 'basemap.nationalmap.gov'
const ELEVATION = 's3.amazonaws.com'
const RADAR = '/maps/radar/'
const TILES = 'tiles.fusion.dev'
const BACKUP = 'tiles.openfreemap.org'

const server = process.env.SITE_ORIGIN
  ? undefined
  : spawn('bunx', ['next', 'start', '--hostname', '127.0.0.1', '--port', String(PORT)], {
      cwd: site,
      env: { ...process.env, SITE_OFFLINE_MAPS: '1' },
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
  throw new Error(`${origin} did not answer within a minute`)
}

/** Opens `/maps` with every outside service answered here, `refused` turned away. */
async function open(browser, picture, refused) {
  const page = await browser.newPage({ viewport: { height: 900, width: 1440 } })
  const asked = new Map()
  const blocked = new Set()
  page.on('console', (message) => {
    const said = message.text()
    if (said.includes('Content Security Policy')) {
      const address = said.match(/https?:\/\/[\w.-]+/)?.[0] ?? said.slice(0, 120)
      blocked.add(`${address} (${said.match(/directive: "([\w-]+)/)?.[1] ?? 'policy'})`)
    }
  })
  const answer = async (route) => {
    const url = new URL(route.request().url())
    const name = url.pathname.startsWith(RADAR) ? RADAR : url.host
    asked.set(name, (asked.get(name) ?? 0) + 1)
    const headers = { 'access-control-allow-origin': '*' }
    if (url.host === refused) {
      await route.fulfill({ headers, status: 503 })
    } else if (name === TILES || name === BACKUP) {
      /* The basemap's description, and no streets: an empty tile is a 204. */
      await (/\.(pbf|mvt|png|webp)$/.test(url.pathname)
        ? route.fulfill({ headers, status: 204 })
        : route.fulfill({
            headers,
            json: {
              maxzoom: 14,
              minzoom: 0,
              tilejson: '3.0.0',
              tiles: [`${url.origin}/{z}/{x}/{y}.pbf`],
            },
          }))
    } else {
      await route.fulfill({ body: picture, contentType: 'image/png', headers })
    }
  }
  await page.route(
    (url) =>
      [PHOTOGRAPHS, ELEVATION, TILES, BACKUP].includes(url.host) || url.pathname.startsWith(RADAR),
    answer,
  )
  await page.goto(`${origin}/maps`, { waitUntil: 'load' })
  await page.evaluate(() => customElements.whenDefined('helix-map'))
  return { asked, blocked, page }
}

/** Waits up to 20 seconds for `name` to be asked more than `past` times. */
async function reached(asked, name, past = 0) {
  for (let tries = 0; tries < 100; tries += 1) {
    if ((asked.get(name) ?? 0) > past) {
      return true
    }
    await new Promise((done) => setTimeout(done, 200))
  }
  return false
}

/**
 * Brings a map into view until MapLibre has made it. Each map starts when it
 * is nearly in view. Scrolled by the box inside it, since `helix-map` is
 * `display: contents` and has none of its own.
 */
async function drawn(page, map) {
  for (let tries = 0; tries < 40; tries += 1) {
    await map.evaluate((element) =>
      element.firstElementChild?.scrollIntoView({ behavior: 'instant', block: 'center' }),
    )
    if ((await map.locator('canvas').count()) > 0) {
      return true
    }
    await page.waitForTimeout(500)
  }
  return false
}

/** How a snapshot of 800 by 600 is drawn in a box of 300 by 400: its size, and how far its middle is from the box's. */
async function snapshotIn(page) {
  const { picture } = await mapSnapshot(
    { center: { lat: 30.27, lng: -97.74 }, height: 600, width: 800, zoom: 12 },
    {
      fetch: async (url) =>
        String(url).endsWith('.json')
          ? Response.json({ maxzoom: 14, tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] })
          : new Response(null, { status: 204 }),
      tiles: 'https://tiles.test/tiles.json',
    },
  )
  return page.evaluate((markup) => {
    const box = document.createElement('div')
    box.style.cssText = 'block-size: 400px; inline-size: 300px; position: relative'
    box.innerHTML = markup
    document.body.append(box)
    const [inner, outer] = [box.querySelector('svg'), box].map((one) => one.getBoundingClientRect())
    box.remove()
    return {
      off: Math.hypot(
        inner.x + inner.width / 2 - outer.x - outer.width / 2,
        inner.y + inner.height / 2 - outer.y - outer.height / 2,
      ),
      size: `${Math.round(inner.width)} by ${Math.round(inner.height)}`,
    }
  }, picture)
}

/** Presses a control as a reader's click does: a map type's radio button sits under its own picture. */
const press = (element) => element.click()

const failures = []
const lines = []
const note = (ok, what) => {
  lines.push(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) {
    failures.push(what)
  }
}

let browser
try {
  await ready()
  browser = await chromium.launch({ channel: process.env.SITE_CHROMIUM })
  const painter = await browser.newPage()
  const picture = Buffer.from(
    await painter.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { height: 256, width: 256 })
      const context = canvas.getContext('2d')
      context.fillStyle = 'rgb(128 40 0)'
      context.fillRect(0, 0, 256, 256)
      return canvas.toDataURL('image/png').split(',')[1]
    }),
    'base64',
  )
  await painter.close()

  const { asked, blocked, page } = await open(browser, picture)
  const maps = page.locator('helix-map')
  const count = await maps.count()
  note(count >= 4, `the page has its maps: ${count}`)
  for (let at = 0; at < count; at += 1) {
    const map = maps.nth(at)
    const label = await map.getAttribute('label')
    if (!(await drawn(page, map))) {
      note(false, `${label} is drawn`)
      continue
    }
    if ((await map.locator('helix-map-terrain').count()) > 0) {
      note(
        await reached(asked, ELEVATION),
        `${label}: terrain and contour lines get their elevation`,
      )
    }
    if ((await map.locator('helix-map-raster[label="Weather radar"]').count()) > 0) {
      note(await reached(asked, RADAR), `${label}: the radar gets its frames`)
    }
    const menu = map.getByRole('button', { name: 'Layers' })
    if ((await menu.count()) === 0) {
      continue
    }
    /* What the maps before this one asked for, which this one's photographs come on top of. */
    const before = asked.get(PHOTOGRAPHS) ?? 0
    await menu.first().evaluate(press)
    for (const type of await map.getByRole('radio').all()) {
      const name = await type.evaluate(
        (radio) =>
          radio.getAttribute('aria-label') ?? radio.closest('label')?.textContent ?? radio.value,
      )
      await type.evaluate(press)
      if (/satellite|hybrid/i.test(name)) {
        /* The second type keeps the photographs the first one asked for. */
        note(
          await reached(asked, PHOTOGRAPHS, before),
          `${label}: ${name.trim()} asks for its photographs`,
        )
      }
    }
    for (const layer of await map.locator('[part~="layer-choice"]').all()) {
      await layer.evaluate(press)
      await layer.evaluate(press)
    }
    await page.waitForTimeout(500)
  }
  note(await reached(asked, TILES), 'the streets come from tiles.fusion.dev')
  note(blocked.size === 0, `the policy blocks nothing${blocked.size ? `: ${[...blocked]}` : ''}`)
  const snapshot = await snapshotIn(page)
  note(
    snapshot.size === '800 by 600' && snapshot.off < 1,
    `a snapshot of 800 by 600 keeps its scale and its middle in a box of 300 by 400: ${snapshot.size}, ${snapshot.off.toFixed(1)} px off`,
  )
  await page.close()

  const backup = await open(browser, picture, TILES)
  note(
    await reached(backup.asked, BACKUP),
    'with tiles.fusion.dev down, the streets come from OpenFreeMap',
  )
  note(
    backup.blocked.size === 0,
    `the policy blocks nothing of the backup${backup.blocked.size ? `: ${[...backup.blocked]}` : ''}`,
  )
} finally {
  await browser?.close()
  server?.kill()
}

console.log(`map layers: ${origin}, on Chromium\n${lines.join('\n')}`)
if (failures.length > 0) {
  console.error(`\nmap layers: ${failures.length} failed\n  ${failures.join('\n  ')}`)
  process.exitCode = 1
}
