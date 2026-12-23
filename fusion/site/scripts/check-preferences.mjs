#!/usr/bin/env bun
/**
 * Moves Preferences on the production build in Chromium, and fails where a
 * control changes a token it does not name.
 *
 * **What this guards is the page's own colors.** On December 22, 2026 the live
 * site turned every ink button blue when a reader moved Corner radius: the
 * panel derived a whole palette from a blue nobody had picked. A unit spec sees
 * what is written and not what the page resolves it to, so this reads every
 * color token the page's stylesheets declare, as the browser computes it.
 *
 * In light and in dark:
 *
 * - Corner radius, at both ends, changes the radii and no color.
 * - Reset puts every token back and forgets the theme.
 * - A theme kept from before, with only its radius moved, comes back without
 *   the blue it was saved with.
 * - The brand field shows Fusion's blue, and showing it is not a pick.
 * - A half-typed brand changes nothing, and a whole one does.
 * - That same blue can be picked: typed, pasted over itself, or from its preset.
 * - Emptied and left, the field shows the blue again, unpicked.
 * - A saved color mode, API tier, and theme apply before any script loads.
 *
 * Run after `next build`: `bun run preferences`, or `--origin` with the address
 * of a build that is already being served.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const site = join(import.meta.dirname, '..')
const PORT = 3419
const { values } = parseArgs({ options: { origin: { type: 'string' } } })
const origin = values.origin ?? `http://127.0.0.1:${PORT}`
const KEY = 'fusion-site-theme'
/** `SITE_BRAND`, which the brand field rests on. */
const BLUE = '#3b82f6'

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

/** Every color and radius token the page's stylesheets declare, as computed at the root. */
const tokens = () => {
  const names = new Set()
  const walk = (rules) => {
    for (const rule of rules) {
      for (const name of rule.style ?? []) {
        if (/^--helix-(color|radii)-/.test(name)) {
          names.add(name)
        }
      }
      if (rule.cssRules) {
        walk(rule.cssRules)
      }
    }
  }
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules)
    } catch {
      // Another origin's sheet, which holds none of these.
    }
  }
  const probe = document.createElement('i')
  /* The page eases its color changes, and an eased probe answers every token
     with the first one's color. */
  probe.style.setProperty('transition', 'none', 'important')
  document.body.append(probe)
  const read = [...names].sort().map((name) => {
    if (name.startsWith('--helix-radii-')) {
      probe.style.borderTopLeftRadius = `var(${name})`
      return [name, getComputedStyle(probe).borderTopLeftRadius]
    }
    probe.style.color = `var(${name})`
    return [name, getComputedStyle(probe).color]
  })
  probe.remove()
  return Object.fromEntries(read)
}

/** The tokens that differ between two readings. */
const moved = (before, after) =>
  Object.keys({ ...before, ...after }).filter((name) => before[name] !== after[name])

const failures = []
const lines = []
let browser
try {
  await ready()
  browser = await chromium.launch(
    process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {},
  )
  for (const colorScheme of ['light', 'dark']) {
    const check = (name, held, said) => {
      lines.push(`  ${held ? 'ok  ' : 'FAIL'} ${colorScheme}: ${name}`)
      if (!held) {
        failures.push(`${colorScheme}: ${name}. ${said}`)
      }
    }
    const context = await browser.newContext({
      colorScheme,
      viewport: { height: 900, width: 1440 },
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const settle = () => page.waitForTimeout(400)
    const open = async () => {
      await page.goto(origin, { waitUntil: 'load' })
      await page.evaluate(() =>
        Promise.all(
          ['helix-slider', 'helix-color-input', 'helix-drawer', 'helix-icon-button'].map((tag) =>
            customElements.whenDefined(tag),
          ),
        ),
      )
      await settle()
    }
    const drawer = async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('fusion-preferences-open')))
      await page.locator('helix-slider[name="radius"] input').waitFor()
      await settle()
    }

    await open()
    const shipped = await page.evaluate(tokens)
    const colors = Object.keys(shipped).filter((name) => name.startsWith('--helix-color-'))
    check(
      `the page declares ${colors.length} color tokens`,
      colors.length > 60,
      'The reader found too few to compare.',
    )
    const distinct = new Set(colors.map((name) => shipped[name])).size
    check(
      `and they resolve to ${distinct} different colors`,
      distinct > 30,
      'The reader gave many tokens one color, so it would miss a change.',
    )
    await drawer()
    const brand = () =>
      page.evaluate((key) => {
        const kept = JSON.parse(localStorage.getItem(key) ?? 'null')
        return {
          field: document.querySelector('helix-color-input').value,
          hint: document.querySelector('helix-color-input').hint,
          picked: kept?.settings.brand ?? '',
        }
      }, KEY)
    const resting = async () => {
      const now = await brand()
      return now.field === BLUE && now.picked === '' && now.hint.startsWith('Fusion’s own color.')
    }
    check(
      "the brand field shows Fusion's blue, unpicked, and the page keeps its colors",
      (await resting()) && moved(shipped, await page.evaluate(tokens)).length === 0,
      `It had ${JSON.stringify(await brand())}.`,
    )
    const radius = page.locator('helix-slider[name="radius"] input')
    for (const key of ['End', 'Home']) {
      await radius.press(key)
      await settle()
      const now = moved(shipped, await page.evaluate(tokens))
      const others = now.filter((name) => !name.startsWith('--helix-radii-'))
      check(
        `Corner radius at its ${key === 'End' ? 'most' : 'least'} changes no color`,
        now.length > 0 && others.length === 0,
        `Changed: ${others.join(', ') || 'nothing at all'}.`,
      )
    }
    const reset = page.locator('helix-button', { hasText: 'Reset' })
    await reset.click()
    await settle()
    const left = moved(shipped, await page.evaluate(tokens))
    const kept = await page.evaluate((key) => localStorage.getItem(key), KEY)
    check('Reset puts the site back', left.length === 0 && kept === null, `Left: ${left}, ${kept}.`)

    const field = page.locator('helix-color-input input').first()
    await field.fill('')
    await field.pressSequentially('#0b6')
    await settle()
    check(
      'a half-typed brand changes nothing',
      moved(shipped, await page.evaluate(tokens)).length === 0,
      'The page took a color before it was whole.',
    )
    await field.pressSequentially('e4f')
    await page
      .waitForFunction(() => document.documentElement.hasAttribute('data-helix-theme'), undefined, {
        timeout: 5000,
      })
      .catch(() => undefined)
    await settle()
    check(
      'a whole brand changes the primary',
      moved(shipped, await page.evaluate(tokens)).includes('--helix-color-primary'),
      'The page kept its ink.',
    )
    await reset.click()
    await settle()
    check(
      'Reset puts the blue back in the field, unpicked, and takes focus to it',
      (await resting()) &&
        (await page.evaluate(
          () => document.activeElement === document.querySelector('helix-color-input'),
        )),
      `It had ${JSON.stringify(await brand())}, or focus went elsewhere.`,
    )
    check(
      'and leaves no color behind',
      moved(shipped, await page.evaluate(tokens)).length === 0,
      `Left: ${moved(shipped, await page.evaluate(tokens))}.`,
    )

    const picks = {
      'from its preset': async () => {
        await page.locator('helix-color-input [part~="trigger"]').click()
        await settle()
        await page.locator('helix-color-input [part~="swatch"]').first().click()
        await page.keyboard.press('Escape')
      },
      'pasted over itself': async () => {
        await field.fill(BLUE)
      },
      typed: async () => {
        await field.fill('')
        await field.pressSequentially(BLUE)
      },
    }
    for (const [way, pick] of Object.entries(picks)) {
      await pick()
      await settle()
      const now = await brand()
      check(
        `Fusion's own blue can be picked, ${way}`,
        now.picked === BLUE &&
          !now.hint.startsWith('Fusion’s') &&
          moved(shipped, await page.evaluate(tokens)).includes('--helix-color-primary'),
        `It had ${JSON.stringify(now)}.`,
      )
      if (way !== 'typed') {
        await reset.click()
        await settle()
      }
    }
    await field.fill('')
    await field.blur()
    await settle()
    check(
      'emptied and left, the field shows the blue, unpicked, and the page is as it ships',
      (await resting()) && moved(shipped, await page.evaluate(tokens)).length === 0,
      `It had ${JSON.stringify(await brand())}.`,
    )

    await page.evaluate((key) => {
      const settings = {
        accentHue: 0,
        brand: '#3b82f6',
        chromaScale: 100,
        density: 100,
        radius: 150,
      }
      const css = ':root[data-helix-theme] { --helix-color-primary: #1e65d7; }'
      localStorage.setItem(key, JSON.stringify({ css, settings, version: 3 }))
    }, KEY)
    await open()
    const old = moved(shipped, await page.evaluate(tokens))
    check(
      'an old theme with only its radius moved keeps the radius and no color',
      old.length > 0 && old.every((name) => name.startsWith('--helix-radii-')),
      `Changed: ${old.join(', ') || 'nothing at all'}.`,
    )
    check('no page error', errors.length === 0, errors.join(' / '))

    const other = colorScheme === 'light' ? 'dark' : 'light'
    const early = await context.newPage()
    await early.route('**/_next/**/*.js', (route) => route.abort())
    await early.addInitScript((mode) => {
      localStorage.setItem('fusion-color-mode', mode)
      localStorage.setItem('fusion-api-tier', 'headless')
    }, other)
    await early.goto(origin, { waitUntil: 'load' })
    const drawn = await early.evaluate(() => ({ ...document.documentElement.dataset }))
    check(
      "a saved mode, tier, and theme apply with none of the site's scripts loaded",
      drawn.colorMode === other &&
        drawn.apiTier === 'headless' &&
        (await early.locator('#site-theme').count()) === 1,
      `The page had ${JSON.stringify(drawn)}, so it paints before it knows them.`,
    )
    await context.close()
  }
} finally {
  await browser?.close()
  server?.kill()
}

console.log(`preferences: the production build, on Chromium\n${lines.join('\n')}`)
if (failures.length > 0) {
  console.error(`\npreferences: ${failures.length} failed\n  ${failures.join('\n  ')}`)
  process.exitCode = 1
}
