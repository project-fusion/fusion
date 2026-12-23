import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const workflow = readFileSync(join(ROOT, '.github/workflows/verify.yml'), 'utf8')

/* The jobs the gate waits on, read out of the workflow, so a job added to the
   gate is held to the same rule here. */
const gate = workflow.slice(workflow.indexOf('\n  verify:\n'))
const jobs = gate
  .match(/needs:\s*\[([^\]]+)\]/)[1]
  .split(',')
  .map((job) => job.trim())

/* What the script says of a run where every job passed but `skipped`. */
const judge = ({ plan = { browser: 'true', typings: 'true' }, proven = 'false', skipped = [] }) => {
  const needs = Object.fromEntries(
    jobs.map((job) => [
      job,
      { outputs: {}, result: skipped.includes(job) ? 'skipped' : 'success' },
    ]),
  )
  needs.proven.outputs = { proven }
  if (!skipped.includes('plan')) {
    needs.plan.outputs = plan
  }
  const { status, stdout } = spawnSync('bash', [join(ROOT, '.github/scripts/refuse-skips.sh')], {
    encoding: 'utf8',
    env: { ...process.env, NEEDS: JSON.stringify(needs) },
  })
  return { said: stdout, status }
}

describe('the gate and a skipped job', () => {
  test('the workflow runs the script on every job the gate waits on', () => {
    expect(jobs).toContain('site')
    expect(gate).toMatch(/NEEDS: \$\{\{ toJSON\(needs\) \}\}/)
    expect(gate).toContain('run: .github/scripts/refuse-skips.sh')
  })

  test('a run where every job passed is green', () => {
    expect(judge({}).status).toBe(0)
  })

  test('a job skipped with nothing deciding it fails the run and is named', () => {
    for (const job of jobs.filter((job) => job !== 'proven')) {
      const { said, status } = judge({ skipped: [job] })
      expect({ job, status }).toEqual({ job, status: 1 })
      expect(said).toContain(`The ${job} job was skipped`)
    }
  })

  test('a skip `plan` decided is green, and covers that job alone', () => {
    const plan = { browser: 'false', typings: 'false' }
    expect(judge({ plan, skipped: ['browser', 'typings'] }).status).toBe(0)
    expect(judge({ plan, skipped: ['browser', 'site', 'typings'] }).status).toBe(1)
  })

  test('an answer `plan` never gave explains no skip', () => {
    for (const plan of [{}, { browser: '', typings: '' }]) {
      expect(judge({ plan, skipped: ['browser'] }).status).toBe(1)
      expect(judge({ plan, skipped: ['typings'] }).status).toBe(1)
    }
  })

  test('every job may be skipped once a run verified the tree', () => {
    const skipped = jobs.filter((job) => job !== 'proven')
    expect(judge({ proven: 'true', skipped }).status).toBe(0)
    expect(judge({ skipped }).status).toBe(1)
  })
})
