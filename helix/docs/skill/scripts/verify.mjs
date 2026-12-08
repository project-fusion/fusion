#!/usr/bin/env node
/**
 * Verifies a page built with Helix: the code, the running page, and pictures
 * of it at desktop and phone widths in light and dark. Prints one JSON summary
 * and exits 1 when any check fails, so an agent cannot read a pass into it.
 *
 *   node verify.mjs --url http://localhost:5173 --start "npm run dev" [--route /settings]
 *
 * **`warn` fails the scan.** `helix scan` exits 1 only at `error`, and a
 * missing import or a native element Helix has a family for is a `warn`. Both
 * break the page a user sees, so this exits 1 on either.
 *
 * **A scan that read no file fails.** A project inside a folder `.gitignore`
 * leaves out is read as empty, and an empty scan finds nothing.
 *
 * **The pictures are taken with `update` and judged with `test`.** `update`
 * writes them and exits 0 when a page check fails; `test` exits 1 on the same
 * finding. Everything lands in `.helix/skill/`, which is for looking at and is
 * never a baseline the project keeps.
 *
 * Exit codes: 0 every check passed, 1 a check failed, 2 the check could not
 * run (no `helix`, no Playwright, no server).
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

const WIDTHS = [
  { name: 'wide', scheme: 'light', width: 1440 },
  { name: 'wide-dark', scheme: 'dark', width: 1440 },
  { name: 'phone', scheme: 'light', width: 390 },
  { name: 'phone-dark', scheme: 'dark', width: 390 },
]

const argv = process.argv.slice(2)
const option = (name) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? undefined : argv[at + 1]
}
const options = (name) => argv.flatMap((one, at) => (one === `--${name}` ? [argv[at + 1]] : []))

const root = resolve(option('root') ?? '.')
const url = option('url')?.replace(/\/$/, '')
const start = option('start')
const routes = options('route').length > 0 ? options('route') : ['/']
const folder = join(root, '.helix', 'skill')

/** Stops the run before any check, with what to do. */
const cannot = (why) => {
  console.log(JSON.stringify({ error: why, passed: false }, null, 2))
  process.exit(2)
}

if (url === undefined) {
  cannot('Pass --url with the address the dev server serves, such as http://localhost:5173.')
}

/** The project's own `helix`, found up the tree as `npx` finds it. */
const helixBinary = (() => {
  for (let dir = root; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', '.bin', 'helix')
    if (existsSync(candidate)) {
      return candidate
    }
    if (dirname(dir) === dir) {
      return undefined
    }
  }
})()
if (helixBinary === undefined) {
  cannot(
    'No `helix` in node_modules. Install it with `npm install --save-dev @fusion.dev/helix-cli`.',
  )
}
try {
  createRequire(join(root, 'package.json')).resolve('playwright')
} catch {
  cannot(
    'Playwright is not installed. Install it with `npm install --save-dev playwright`, then its browser with `npx playwright install chromium`.',
  )
}

const helix = (args) =>
  spawnSync(helixBinary, ['--json', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
  })

/** Each line of output that parses as JSON. */
const lines = (text) =>
  (text ?? '')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })

const summary = { page: {}, passed: false, scan: {}, visual: {} }

/* 1. The code. */
{
  const ran = helix(['scan', '.'])
  const run = lines(ran.stdout).at(-1) ?? JSON.parse(ran.stdout || '{}')
  const findings = (run.findings ?? [])
    .filter((one) => one.severity === 'error' || one.severity === 'warn')
    .map((one) => ({
      at: `${one.origin?.sheet ?? '?'}:${one.origin?.line ?? '?'}`,
      kind: one.kind,
      message: one.message,
      severity: one.severity,
    }))
  const files = run.coverage?.files ?? 0
  summary.scan = {
    files,
    findings,
    passed: findings.length === 0 && files > 0 && (ran.status === 0 || ran.status === 1),
  }
  if (files === 0) {
    summary.scan.why =
      'The scan read no file. A project inside a folder `.gitignore` leaves out is read as empty: run it from the project root, and make the project its own repository if it sits in an ignored folder.'
  }
}

/* The dev server, started when nothing answers at the address. */
const answers = async () => {
  try {
    const response = await fetch(url)
    return response.status < 500
  } catch {
    return false
  }
}
let server
if (!(await answers())) {
  if (start === undefined) {
    cannot(`Nothing answers at ${url}. Start the dev server, or pass --start with its command.`)
  }
  server = spawn(start, { cwd: root, detached: true, shell: true, stdio: 'ignore' })
  const until = Date.now() + 60_000
  while (!(await answers())) {
    if (Date.now() > until) {
      process.kill(-server.pid)
      cannot(`\`${start}\` did not answer at ${url} within 60 seconds.`)
    }
    await new Promise((done) => setTimeout(done, 500))
  }
}

try {
  /* 2. The running page. */
  {
    const pages = routes.flatMap((route) => ['--once', `${url}${route}`])
    const ran = helix(['diagnostics', ...pages])
    const findings = lines(ran.stdout).flatMap((page) =>
      page.error
        ? [{ kind: 'open', message: page.error, page: page.page, severity: 'error' }]
        : (page.findings ?? [])
            .filter((one) => one.severity === 'error')
            .map((one) => ({
              kind: one.kind,
              message: one.message,
              page: page.page,
              severity: one.severity,
            })),
    )
    summary.page = { findings, passed: ran.status === 0 && findings.length === 0 }
  }

  /* 3. The pictures, and the page checks on them. */
  {
    mkdirSync(folder, { recursive: true })
    const config = join(folder, 'visual.config.mjs')
    writeFileSync(
      config,
      `// Written by the Helix skill's verify.mjs on every run.\nexport default ${JSON.stringify(
        {
          aria: true,
          checks: { clipped: true, contrast: true, overlap: true },
          platform: 'any',
          report: 'report',
          shots: WIDTHS,
          sources: [{ baselines: 'baselines', kind: 'server', name: 'page', routes, url }],
        },
        null,
        2,
      )}\n`,
    )
    const taken = helix(['visual', 'update', '--config', config])
    const judged = helix(['visual', 'test', '--config', config])
    const report = join(folder, 'report', 'run.json')
    const run = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : {}
    const baselines = join(folder, 'baselines')
    const pictures = existsSync(baselines)
      ? readdirSync(baselines)
          .filter((one) => one.endsWith('.png'))
          .sort()
          .map((one) => join(baselines, one))
      : []
    const unmatched = (run.shots ?? [])
      .filter((shot) => shot.result !== 'matched')
      .map((shot) => `${shot.entry}, ${shot.shot}: ${shot.detail}`)
    summary.visual = {
      findings: [...(run.findings ?? []), ...unmatched],
      passed:
        taken.status === 0 &&
        judged.status === 0 &&
        pictures.length >= WIDTHS.length * routes.length,
      pictures,
    }
    if (taken.status !== 0 && summary.visual.findings.length === 0) {
      summary.visual.findings.push(
        (taken.stderr || taken.stdout || 'helix visual update failed').trim().slice(-1200),
      )
    }
  }
} finally {
  if (server !== undefined) {
    process.kill(-server.pid)
  }
}

summary.passed = summary.scan.passed && summary.page.passed && summary.visual.passed
console.log(JSON.stringify(summary, null, 2))
process.exit(summary.passed ? 0 : 1)
