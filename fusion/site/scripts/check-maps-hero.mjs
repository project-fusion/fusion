#!/usr/bin/env bun
/**
 * Loads `/maps` at nine widths and two heights each in Chromium, and fails
 * when the streets move as the live map takes over from the server's picture.
 *
 * **It measures what a reader sees.** The browser's tiles are held back, so
 * the picture stays, and the hero is photographed; then they are let through,
 * and it is photographed again once the map has drawn. Patches of the first
 * are looked for in the second, and how far each has moved is the answer. The
 * markers are measured as well, before and after.
 *
 * **It also fails where the picture ends short** of the hero, except behind
 * the words, where the page's own ground covers the map.
 *
 * It needs the network, since both drawings are of real tiles, so it is run
 * by hand and not in CI; `hero.pure.spec.ts` holds the cameras there. Run it
 * after a change to the hero's cameras, its layout, or Helix's snapshot, with
 * `SITE_ORIGIN` naming a server that is up:
 *
 *     SITE_ORIGIN=http://127.0.0.1:3000 bun run maps-hero
 *
 * `SITE_CHROMIUM=chrome` uses the Chrome you have, `SITE_DARK=1` checks the
 * dark theme, `SITE_THEME` is a query the theme builder sent, `SITE_SIZES`
 * is the sizes to check, as `1440x900,390x844`, and `SITE_PICTURES` is a
 * folder to keep both photographs of each size in.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const origin = process.env.SITE_ORIGIN ?? 'http://127.0.0.1:3000'
const query = process.env.SITE_THEME ? `?${process.env.SITE_THEME}` : ''
const folder = process.env.SITE_PICTURES

/** How far a street or a marker may move, in pixels. */
const ALLOWED = 2

/**
 * How many of the patches must be within that. **Not every one**: a map that
 * shifts moves them all, and one alone is a match slid along a highway, which
 * the picture draws in pieces. The farthest is printed either way.
 */
const HELD = 0.95

/** How much of the hero, from its start, the page's ground covers behind the words. */
const COVERED = 0.26

const SIZES = process.env.SITE_SIZES?.split(',').map((size) => size.split('x').map(Number)) ?? [
  [390, 844],
  [390, 664],
  [430, 932],
  [430, 740],
  [768, 1024],
  [768, 700],
  [1024, 768],
  [1024, 1366],
  [1280, 720],
  [1280, 1000],
  [1440, 900],
  [1440, 700],
  [1728, 1000],
  [1728, 800],
  [1920, 1080],
  [1920, 800],
  [2560, 1300],
  [2560, 900],
]

/** Leaves the map alone in the frame, so a photograph holds nothing but streets. */
const ALONE = `
  helix-app-header { display: none !important }
  [class*="mapsIntro"], [class*="mapsIntro"] *, [class*="mapsTry"], [class*="mapsTry"] *,
  [class*="mapsWash"], helix-map > :is(helix-map-marker, helix-map-position),
  nextjs-portal { visibility: hidden !important }
  helix-map::part(controls) { visibility: hidden !important }`

/** How far patches of one photograph have moved in another, in the page, which can read a PNG. */
const compare = async ([before, after]) => {
  const gray = async (png) => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), {
      height: image.height,
      width: image.width,
    })
    const pen = canvas.getContext('2d')
    pen.drawImage(image, 0, 0)
    const { data } = pen.getImageData(0, 0, image.width, image.height)
    /* How strong the color is, which is the water, the parks, and the
       highways in any theme, and not the gray names and buildings that only
       the live map draws. */
    const values = new Float32Array(image.width * image.height)
    for (let at = 0; at < values.length; at++) {
      const color = data.subarray(at * 4, at * 4 + 3)
      values[at] = Math.max(...color) - Math.min(...color)
    }
    return { height: image.height, values, width: image.width }
  }
  const [one, two] = [await gray(before), await gray(after)]
  const SIDE = 96
  const REACH = 24
  /** How alike a patch of the first is to the one `dx`, `dy` away in the second, from -1 to 1. */
  const alike = (x, y, dx, dy, step) => {
    let [n, a, b, aa, bb, ab] = [0, 0, 0, 0, 0, 0]
    for (let row = 0; row < SIDE; row += step) {
      for (let column = 0; column < SIDE; column += step) {
        const p = one.values[(y + row) * one.width + x + column]
        const q = two.values[(y + dy + row) * two.width + x + dx + column]
        n++
        a += p
        b += q
        aa += p * p
        bb += q * q
        ab += p * q
      }
    }
    const spread = Math.sqrt((aa - (a * a) / n) * (bb - (b * b) / n))
    return {
      busy: Math.sqrt((aa - (a * a) / n) / n),
      like: spread ? (ab - (a * b) / n) / spread : 0,
    }
  }
  const moved = []
  for (let y = REACH; y + SIDE + REACH < one.height; y += SIDE / 2) {
    for (let x = REACH; x + SIDE + REACH < one.width; x += SIDE) {
      if (alike(x, y, 0, 0, 3).busy < 4) {
        continue
      }
      let best = { like: -1 }
      const far = []
      for (let dy = -REACH; dy <= REACH; dy++) {
        for (let dx = -REACH; dx <= REACH; dx++) {
          const { like } = alike(x, y, dx, dy, 3)
          far.push([dx, dy, like])
          if (like > best.like) {
            best = { dx, dy, like }
          }
        }
      }
      /* Only a patch found for certain: like enough, which leaves out one the
         live map draws a sign across, and like nothing else
         near it. A straight road alone looks the same all along itself. */
      const next = Math.max(
        ...far
          .filter(([dx, dy]) => Math.hypot(dx - best.dx, dy - best.dy) > 5)
          .map(([, , like]) => like),
      )
      if (best.like > 0.7 && best.like - next > 0.12) {
        moved.push({
          by: Math.hypot(best.dx, best.dy),
          dx: best.dx,
          dy: best.dy,
          like: best.like,
          x,
          y,
        })
      }
    }
  }
  return moved
}

const markers = () =>
  [...document.querySelectorAll('[class*="mapsHero"] helix-map-marker')].map((marker) => {
    const box = marker.getBoundingClientRect()
    return [box.x + box.width / 2, box.y + box.height / 2]
  })

const browser = await chromium.launch({ channel: process.env.SITE_CHROMIUM })
const failures = []
for (const [width, height] of SIZES) {
  const context = await browser.newContext({
    colorScheme: process.env.SITE_DARK ? 'dark' : 'light',
    reducedMotion: 'reduce',
    viewport: { height, width },
  })
  const page = await context.newPage()
  let release = () => undefined
  const held = new Promise((done) => {
    release = done
  })
  await page.route(/\.(pbf|mvt)(\?|$)/, async (route) => {
    await held
    await route.continue().catch(() => undefined)
  })
  await page.goto(`${origin}/maps${query}`, { waitUntil: 'load' })
  await page.addStyleTag({ content: ALONE })
  const box = page.locator('[class*="mapsHeroFrame"] [class*="mapsCanvas"]')
  await page.waitForSelector('[class*="mapsHeroFrame"] canvas', { state: 'attached' })
  await page.waitForTimeout(1500)
  /* Without the walk, which a highway beside it was taken for. */
  await page.evaluate(() => {
    for (const line of document.querySelectorAll(
      '[class*="mapsHero"] :is(helix-map-route, [data-walk])',
    )) {
      line.remove()
    }
  })
  await box.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(200)
  const clip = await box.boundingBox()
  /* On the screen, so a short window is photographed as far as it shows. */
  clip.height = Math.min(clip.height, height - clip.y)
  const picture = await page.evaluate(() => {
    const svg = [
      ...document.querySelectorAll('[class*="mapsHeroFrame"] [data-helix-map-snapshot] svg'),
    ].find((one) => one.getBoundingClientRect().width > 0)
    const at = svg?.getBoundingClientRect()
    /* Its streets run from one of these to the other. */
    const edge = (name) =>
      at.left + (at.width * Number.parseFloat(getComputedStyle(svg).getPropertyValue(name))) / 100
    return at && { left: edge('--_maps-from') || at.left, right: edge('--_maps-to') || at.right }
  })
  if (!picture) {
    failures.push(`${width}x${height}: the page has no picture`)
    await context.close()
    continue
  }
  const [before, stood] = [await page.screenshot({ clip }), await page.evaluate(markers)]
  release()
  await page.waitForFunction(() =>
    document.querySelector('[class*="mapsHeroFrame"]')?.matches(':state(ready)'),
  )
  await page.waitForTimeout(1500)
  const [after, stand] = [await page.screenshot({ clip }), await page.evaluate(markers)]
  if (folder) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, `${width}x${height}-picture.png`), before)
    writeFileSync(join(folder, `${width}x${height}-live.png`), after)
  }
  const moved = await page.evaluate(compare, [before.toString('base64'), after.toString('base64')])
  const by = moved.map((patch) => patch.by).sort((one, two) => one - two)
  const farthest = by.at(-1) ?? 0
  const middle = by[Math.floor(by.length / 2)] ?? 0
  const strayed = by.filter((one) => one > ALLOWED).length
  const marked = Math.max(
    0,
    ...stood.map(([x, y], at) => Math.hypot(stand[at][0] - x, stand[at][1] - y)),
  )
  const left = Math.max(0, picture.left)
  const said = `${width}x${height}: ${by.length} patches, the middle one moved ${middle.toFixed(1)} px and the farthest ${farthest.toFixed(1)}, ${strayed} past ${ALLOWED} px, markers ${marked.toFixed(1)} px, picture from ${Math.round(left)} to ${Math.round(Math.min(picture.right, width))}`
  console.log(said)
  if (process.env.SITE_VERBOSE) {
    console.log(moved.filter((patch) => patch.by > ALLOWED))
  }
  if (moved.length < 3) {
    failures.push(
      `${width}x${height}: only ${moved.length} patches of the picture are in the live map within 24 px`,
    )
  }
  if (strayed > by.length * (1 - HELD) || marked > ALLOWED) {
    failures.push(said)
  }
  if (picture.right < width || (width > 768 ? left > width * COVERED : left > 0)) {
    failures.push(
      `${width}x${height}: the picture ends short, from ${Math.round(picture.left)} to ${Math.round(picture.right)}`,
    )
  }
  await context.close()
}
await browser.close()
if (failures.length > 0) {
  console.error(`\nThe hero moves as the map loads:\n${failures.join('\n')}`)
  process.exit(1)
}
