import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const { env, jobs, permissions } = Bun.YAML.parse(read('.github/workflows/verify.yml'))
const TAKE = './.github/actions/build'

/* What starts turbo, by the command a step runs. A browser job's command comes
   from its matrix, and each of them builds the frame first. */
const TURBO = /turbo run|build-for-checks|run-checks|smoke:|run typecheck|matrix\.run/
const startsTurbo = ({ run = '' }) => TURBO.test(run) && !run.includes('--count')

/* The jobs that make a build, which have none to take, and the one whose matrix
   runs cargo. */
const OTHERS = ['seed-build', 'seed-cargo', 'warm', 'warm-browser']
const readers = Object.entries(jobs).filter(
  ([name, { steps }]) => !OTHERS.includes(name) && steps.some(startsTurbo),
)
const taking = ({ steps }) => steps.find(({ uses }) => uses === TAKE)?.with ?? {}
/* The job a build comes from, out of the ID its outputs give or the name. */
const from = (job) => {
  const { id = '', name = '' } = taking(job)
  return (
    id.match(/^\$\{\{ needs\.([a-z-]+)\.outputs\.build \}\}$/)?.[1] ?? name.replace(/^turbo-/, '')
  )
}

describe('the build that verify hands from job to job', () => {
  test('every job that starts turbo takes the build first', () => {
    expect(readers.map(([name]) => name).sort()).toEqual([
      'browser',
      'checks',
      'cli',
      'floors',
      'packaging',
      'site',
      'tests',
      'types',
      'typings',
    ])
    for (const [name, { steps }] of readers) {
      const taken = steps.findIndex(({ uses }) => uses === TAKE)
      expect({ name, taken: taken !== -1 && taken < steps.findIndex(startsTurbo) }).toEqual({
        name,
        taken: true,
      })
    }
  })

  test('a job runs after the one it takes the build from', () => {
    for (const [name, job] of readers) {
      const waits =
        [job.needs].flat().includes(from(job)) ||
        job.steps.some((step) => step.name === `Wait for ${from(job)} to finish`)
      expect({ name, waits }).toEqual({ name, waits: true })
    }
  })

  test('the build is taken by its ID, and by name only where no job gives one', () => {
    expect(readers.filter(([, job]) => taking(job).name).map(([name]) => name)).toEqual(['cli'])
    for (const name of ['warm', 'warm-browser']) {
      const kept = jobs[name].steps.find(({ uses = '' }) => uses.startsWith('actions/upload'))
      expect(jobs[name].outputs.build).toBe(`\${{ steps.${kept.id}.outputs.artifact-id }}`)
      expect(kept.with.name).toBe(`turbo-${name}`)
      expect(kept.with.path).toBe('.turbo/cache')
    }
  })

  test('a build that is missing or not kept fails no job', () => {
    const { runs } = Bun.YAML.parse(read(`${TAKE}/action.yml`))
    const [download] = runs.steps
    expect(download['continue-on-error']).toBe(true)
    /* With neither, the action downloads every artifact of the run. */
    expect(download.if).toBe("inputs.id != '' || inputs.name != ''")
    expect(download.with.path).toBe('.turbo/cache')
    for (const name of ['warm', 'warm-browser']) {
      const saving = jobs[name].steps.filter(({ name }) => /^(Leave out|Keep the build)/.test(name))
      expect(saving.map((step) => step['continue-on-error'])).toEqual([true, true])
    }
  })

  test('only main keeps a build for later runs', () => {
    const keeps = Object.entries(jobs).filter(([, { steps }]) =>
      steps.some(
        ({ uses = '', with: { path } = {} }) =>
          uses.startsWith('actions/cache/save') && path === '.turbo/cache',
      ),
    )
    expect(keeps.map(([name]) => name)).toEqual(['seed-build'])
    expect(jobs['seed-build'].if).toContain("github.ref == 'refs/heads/main'")
  })

  test('the build needs no key and no right', () => {
    expect(JSON.stringify([env, jobs])).not.toContain('TURBO_T')
    for (const held of [permissions, ...Object.values(jobs).map((job) => job.permissions)]) {
      expect(held ?? {}).not.toHaveProperty('id-token')
    }
  })
})
