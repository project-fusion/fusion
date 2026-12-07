#!/usr/bin/env bun
/**
 * How many jobs each browser check takes in `verify`, and what each one runs.
 *
 *   bun fusion/scripts/plan-browser.mjs [--changed <ref>]
 *
 * Prints the `browser` matrix as one JSON array on stdout, and what it decided,
 * check by check, on stderr for the run's log. `plan` runs it and hands the
 * array to the matrix, so the number of jobs is written in one place and the
 * workflow names none of them.
 *
 * **A check gets as many shards as its share of the corpus needs to finish in
 * `TARGET` seconds.** The shard count is its cost over the target, and the cost
 * is what `@fusion.dev/scripts/cost` measured each family to take, which is the
 * same function the check itself packs its shards by. Parity and hydration are
 * scoped by the rule `@fusion.dev/scripts/scope` gives them, with the same files
 * named as their own, so a change to one family plans a shard or two and a
 * change to `helix/core` plans the whole corpus. The rest read every example
 * whatever changed, so their count holds still.
 *
 * **The cost decides how many shards, and never which families.** Each check
 * splits its own corpus with `@fusion.dev/scripts/shard` when it runs, so a
 * wrong number here costs a slower or a costlier run and never a family nobody
 * looked at: the shards of a check are its whole corpus whatever `n` is.
 *
 * **The target is set by how a runner is billed**, which is by the minute and
 * rounded up per job, and the arithmetic has to count the jobs as well as the
 * minute each one crosses into. A job is its setup and its share, and the setup
 * is 39 seconds measured on run 35040430279: 16 of checkout and dependencies,
 * 23 restoring the browser.
 *
 * A share of 70 keeps a job inside two minutes and plans 29 of them, which
 * billed 63. A share of 90 plans 23 and bills each three, which is 69 and worse
 * for twenty seconds of saving, and that pair is what the first target was
 * chosen from. It is the wrong pair: past the two-minute boundary the count
 * keeps falling, and at 125 the corpus plans 16 jobs of three minutes, which is
 * 48. The count stops falling there until 150, where a job bills four, so 125
 * is the knee with 16 seconds of margin before the boundary rather than the one
 * second a share of 140 leaves.
 *
 * **The headroom that trade was made against is gone.** The browser matrix
 * finished 72 seconds before the run did on 35040430279, behind `warm` and then
 * the Rust job; with both off the critical path the matrix is the critical path,
 * and on 35052888764 the gate waited on the longest shard while `warm` had been
 * done for two minutes. So a target moved up now buys money with wall clock
 * rather than with slack, and moved down it buys wall clock with money: 70 plans
 * 29 jobs and bills 63.
 *
 * **110, once the costs were measured, for a shard to end inside five minutes
 * of a run.** With every family weighed by what it took on run 37557109520, a
 * shard of 125 seconds of work took 150 to 182 seconds as a job, and on a run
 * that rebuilds the components it starts about 95 seconds in. At 110 the
 * slowest check plans seven jobs where it planned six, and the corpus plans 32
 * jobs where it planned 28, each still billed three minutes.
 *
 * **What the target cannot fix is a shard that is not the share it was sized
 * for**, which is `@fusion.dev/scripts/cost`'s half of this. A target of 125 and
 * four contrast shards of 118, 43, 40 and 43 seconds is the right count spent
 * on the wrong partition.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { argument } from '@fusion.dev/scripts/argv'
import { costOf, costOver } from '@fusion.dev/scripts/cost'
import { OWN, scopeFor } from '@fusion.dev/scripts/scope'
import { root, SOURCE } from '@fusion.dev/scripts/workspace'

/**
 * **Stdout carries the matrix and nothing else, whoever does the printing.**
 * The workflow captures this file's stdout into a step output, so any other
 * line written there becomes part of the value: `scopeFor` announces on stdout
 * which changed file pulled the whole corpus in, and the step died with
 * `Invalid format 'plan (dsd): fusion/scripts/check-dsd.mjs is read by every
 * example, comparing the whole corpus.'` on the first real run, before the
 * matrix it was planning had run once.
 *
 * Bound here rather than fixed in `scope.mjs`, because stdout is where that
 * line belongs for the two checks that also call it and print their findings
 * there. This says what *this* caller needs, and it covers the lines the
 * modules below have not been written to print yet.
 */
console.log = console.error

/** The seconds of work a shard is sized to, before setup. */
const TARGET = 110

/**
 * **Two pages at once, on a runner of two cores.** Every check here takes
 * every core but one when not told, which on these runners is one page at a
 * time while the browser waits on settling and fonts as often as it computes.
 * The site's suite went from 60 seconds to 41 on two, on run 38066396425, with
 * every picture matching its baseline at the first take.
 *
 * `TARGET` is still seconds of one worker's work, because that is what the
 * costs were measured as, so a shard sized to it now finishes sooner than it.
 *
 * **The specs keep one**, `workers` on their entry below. They hold the
 * harness's own timeouts of two seconds, and a graph spec drawing WebGL in
 * software ran out of one beside a second worker on run 38084266625. Their
 * shards finished a minute before the visual ones, so the second worker
 * bought them no wall time.
 */
const WORKERS = 2

const TIERS = [
  { name: 'headless', source: join(root, SOURCE.headless) },
  { name: 'styled', source: join(root, SOURCE.styled) },
]

/** A family's example files in one tier, or none. */
const examples = (tier, family) => {
  const dir = join(tier.source, family, '.examples')
  return existsSync(dir) ? readdirSync(dir) : []
}

/** Every family folder in a tier. */
const families = (tier) =>
  readdirSync(tier.source, { withFileTypes: true })
    .filter((one) => one.isDirectory())
    .map((one) => one.name)

/** Every family in either tier, each once. */
const every = [...new Set(TIERS.flatMap(families))].sort()

/** `family -> units` over every family, dropping the ones with none. */
const tally = (count) =>
  new Map(every.map((family) => [family, count(family)]).filter(([, units]) => units > 0))

const paired = tally((family) =>
  TIERS.reduce((sum, tier) => {
    const files = examples(tier, family)
    return (
      sum +
      files.filter((one) => one.endsWith('.html') && files.includes(one.replace(/\.html$/, '.tsx')))
        .length
    )
  }, 0),
)
const markup = tally((family) =>
  TIERS.reduce(
    (sum, tier) => sum + examples(tier, family).filter((one) => one.endsWith('.html')).length,
    0,
  ),
)
const styled = tally(
  (family) => examples(TIERS[1], family).filter((one) => one.endsWith('.html')).length,
)
const pictured = tally(
  (family) =>
    3 *
    (TIERS.filter((tier) => examples(tier, family).includes('preview.html')).length +
      (examples(TIERS[1], family).includes('focused.html') ? 1 : 0) +
      (examples(TIERS[1], family).includes('material.html') ? 1 : 0)),
)
const specced = tally((family) =>
  TIERS.some((tier) => {
    const dir = join(tier.source, family)
    return (
      existsSync(dir) &&
      readdirSync(dir, { withFileTypes: true })
        .filter((one) => one.isDirectory())
        .some((part) =>
          readdirSync(join(dir, part.name)).some((file) => file.endsWith('.dom.spec.ts')),
        )
    )
  })
    ? 1
    : 0,
)

const changed = argument('changed')
/** The families a scoped check reaches, or every one of them. */
const reach = (label, units) => {
  if (changed === undefined) {
    return units
  }
  const scope = scopeFor(changed, { label: `plan (${label})`, own: OWN[label], root, tiers: TIERS })
  return scope === null ? units : new Map([...units].filter(([family]) => scope.has(family)))
}

/**
 * Each check, what it renders per family, and what runs it. What a family costs
 * is `@fusion.dev/scripts/cost`'s to say: measured where it has a measurement
 * and `units` times a per-unit estimate where it has none.
 */
const CHECKS = [
  {
    scoped: true,
    script: 'check:spec:visual-parity',
    task: 'parity',
    units: reach('parity', paired),
  },
  {
    scoped: true,
    script: 'check:spec:dsd',
    task: 'dsd',
    units: reach('dsd', markup),
  },
  /* **The faults a run must not pass over ride with the first shard of the
     pictures**, for the reason the specs' hexes do below, and because this job
     has built the binary they drive. */
  {
    also: ['check:spec:visual-run'],
    script: 'check:spec:visual',
    task: 'visual',
    units: pictured,
  },
  { script: 'smoke:examples', task: 'smoke', units: styled },
  /* **Hexes and diagnostics ride with the first shard of the specs**, because
     each is about ten seconds of checking behind a job's worth of setup, and a
     job of their own was billed a minute apiece to say so. */
  {
    also: ['check:css:hexes', 'check:spec:diagnostics'],
    script: 'specs:browser',
    task: 'specs',
    units: specced,
    workers: 1,
  },
  /* **The same specs again in WebKit**, the engine of Safari and of a Tauri
     app on macOS and Linux. Every family, whatever changed, as the specs in
     Chromium run, and in shards of their own, because a job installs one
     browser: `.github/actions/browser` says why. The pictures stay
     Chromium's. */
  {
    browser: 'webkit',
    script: 'specs:browser',
    task: 'specs-webkit',
    units: specced,
    workers: 1,
  },
]

const matrix = []
const said = []
for (const check of CHECKS) {
  const weigh = (family) => check.units.get(family) ?? 0
  const cost = costOver(check.task, weigh, check.units.keys())
  /* **Never more shards than the heaviest family allows.** A shard holds whole
     families, so a check with one big enough cannot be split into shards that
     finish together whatever the target says: aura is 78 seconds of contrast's
     215 on run 35052371545, a third of the check, and four shards of 54 would
     be three jobs billed to finish early while the fourth ran longer than any
     of them. The cap is where the arithmetic stops helping, not a target of
     its own. */
  const seconds = costOf(check.task, weigh)
  const heaviest = Math.max(0, ...[...check.units.keys()].map(seconds))
  const most = heaviest > 0 ? Math.ceil(cost / heaviest) : check.units.size
  const of = Math.max(1, Math.min(check.units.size, most, Math.ceil(cost / TARGET)))
  said.push(
    check.units.size === 0
      ? `${check.task}: no family in scope, one job to say so`
      : `${check.task}: ${check.units.size} ${check.units.size === 1 ? 'family' : 'families'}, ` +
          `about ${Math.round(cost)} seconds, ${of} ${of === 1 ? 'job' : 'jobs'}`,
  )
  for (let index = 0; index < of; index += 1) {
    const commands = [
      [
        `bun run ${check.script}`,
        check.browser ? `--browser ${check.browser}` : '',
        /* The base is the job's own `$BASE`, set once where the workflow knows
           which event it is, rather than written into every entry here. */
        check.scoped ? '--changed "$BASE"' : '',
        of > 1 ? `--shard ${index} --of ${of}` : '',
        `--workers ${check.workers ?? WORKERS}`,
      ]
        .filter(Boolean)
        .join(' '),
      ...(index === 0 ? (check.also ?? []).map((one) => `bun run ${one}`) : []),
    ]
    matrix.push({
      /* The browser the job installs, which is Chromium for every check but
         one. */
      browser: check.browser ?? 'chromium',
      id: of > 1 ? `${check.task}-${index + 1}-of-${of}` : check.task,
      label:
        (of > 1 ? `${check.task} ${index + 1}/${of}` : check.task) +
        (index === 0 && check.also
          ? `, ${check.also.map((one) => one.split(':').at(-1)).join(', ')}`
          : ''),
      /* **Every command runs and the job fails if any did**, rather than `&&`
         stopping at the first, for the reason `run-checks.mjs` accumulates: a
         failure that hides the one behind it costs a second run to find. */
      run:
        commands.length === 1
          ? commands[0]
          : `status=0; ${commands.map((one) => `${one} || status=1`).join('; ')}; exit $status`,
      task: check.task,
    })
  }
}

console.error(`plan: ${matrix.length} browser jobs, each sized to ${TARGET} seconds of work.`)
for (const line of said) {
  console.error(`  ${line}`)
}
process.stdout.write(`${JSON.stringify(matrix)}\n`)
