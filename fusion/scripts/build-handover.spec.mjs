import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const { env, jobs, permissions } = Bun.YAML.parse(read('.github/workflows/verify.yml'))
const seed = Bun.YAML.parse(read('.github/workflows/seed-build.yml'))
const TAKE = './.github/actions/build'

/* What starts turbo, by the command a step runs. A browser job's command comes
   from its matrix, and each of them builds the frame first. */
const TURBO = /turbo run|build-for-checks|run-checks|smoke:|run typecheck|matrix\.run/
const startsTurbo = ({ run = '' }) => TURBO.test(run) && !run.includes('--count')

/* The jobs that make a build, which have none to take, and the one whose matrix
   runs cargo. */
const OTHERS = ['seed-cargo', 'warm', 'warm-browser']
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
    const keeps = Object.entries({ ...jobs, ...seed.jobs }).filter(([, { steps }]) =>
      steps.some(
        ({ uses = '', with: { path } = {} }) =>
          uses.startsWith('actions/cache/save') && path === '.turbo/cache',
      ),
    )
    expect(keeps.map(([name]) => name)).toEqual(['seed-build'])
    expect(seed.jobs['seed-build'].if).toContain("github.ref == 'refs/heads/main'")
  })

  test('the build needs no key and no right', () => {
    expect(JSON.stringify([env, jobs])).not.toContain('TURBO_T')
    for (const held of [permissions, ...Object.values(jobs).map((job) => job.permissions)]) {
      expect(held ?? {}).not.toHaveProperty('id-token')
    }
  })
})

/* Runs the script against a `gh` that lists `keys`, newest first, and refuses
   to delete the ids in `refuses`. Answers with the ids it was asked to delete. */
const drop = (keys, { prefix = 'turbo-Linux-X64-', refuses = [] } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'drop-old-builds-'))
  const list = JSON.stringify({ actions_caches: keys.map((key, at) => ({ id: at + 1, key })) })
  writeFileSync(join(dir, 'list.json'), list)
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash
if [ "$2" = --method ]; then
  id="\${4##*/}"
  echo "$id" >> "${dir}/deleted"
  case " ${refuses.join(' ')} " in *" $id "*) exit 1 ;; esac
else
  echo "$2" > "${dir}/asked"
  jq -r "$4" "${dir}/list.json"
fi
`,
  )
  chmodSync(join(dir, 'gh'), 0o755)
  writeFileSync(join(dir, 'deleted'), '')
  const { status } = spawnSync('bash', [join(ROOT, '.github/scripts/drop-old-builds.sh')], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PREFIX: prefix, REPOSITORY: 'o/r' },
  })
  const said = (file) => readFileSync(join(dir, file), 'utf8').trim()
  return { asked: said('asked'), deleted: said('deleted').split('\n').filter(Boolean), status }
}

describe('the builds main keeps', () => {
  const builds = ['turbo-Linux-X64-3-1', 'turbo-Linux-X64-2-1', 'turbo-Linux-X64-1-1']

  test('all but the newest are deleted, and only from main', () => {
    const { asked, deleted, status } = drop(builds)
    expect({ deleted, status }).toEqual({ deleted: ['2', '3'], status: 0 })
    expect(asked).toContain('ref=refs/heads/main&key=turbo-Linux-X64-&sort=created_at')
    expect(asked).toContain('direction=desc')
  })

  test('one build, or none, is left alone', () => {
    expect(drop(builds.slice(0, 1))).toMatchObject({ deleted: [], status: 0 })
    expect(drop([])).toMatchObject({ deleted: [], status: 0 })
  })

  test('a cache that is not a build is never deleted', () => {
    expect(drop([builds[0], 'v1-rust-1.98-cli'])).toMatchObject({ deleted: [], status: 1 })
  })

  test('one that cannot be deleted does not keep the others', () => {
    expect(drop(builds, { refuses: ['2'] })).toMatchObject({ deleted: ['2', '3'], status: 0 })
  })

  test('the jobs that may delete a cache build nothing', () => {
    const writes = (all) =>
      Object.keys(all).filter((name) => all[name].permissions?.actions === 'write')
    expect(writes(jobs)).toEqual(['older-caches'])
    expect(jobs['older-caches'].steps.map(({ run }) => run).filter(Boolean)).toEqual([
      '.github/scripts/older-caches.sh',
    ])
    /* An action here would hold the same token. */
    const actions = jobs['older-caches'].steps.map(({ uses }) => uses).filter(Boolean)
    expect(actions.map((uses) => uses.split('@')[0])).toEqual(['actions/checkout'])
    expect(writes(seed.jobs)).toEqual(['ask', 'drop-old-builds'])
    expect(seed.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(seed)).not.toContain('secrets.')
    expect(JSON.stringify(seed)).not.toContain('id-token')
    expect(seed.jobs.ask.steps.some(({ uses }) => uses)).toBe(false)
    const { if: condition, steps } = seed.jobs['drop-old-builds']
    expect(condition).toBe("github.ref == 'refs/heads/main'")
    expect(steps.map(({ run }) => run).filter(Boolean)).toEqual([
      '.github/scripts/drop-old-builds.sh',
    ])
    const saved = seed.jobs['seed-build'].steps.find(({ uses = '' }) => uses.includes('cache/save'))
    expect(saved.with.key.startsWith(steps.at(-1).env.PREFIX)).toBe(true)
  })

  test('a build starts on a push, and again once a release has ended', () => {
    const release = read('.github/workflows/release.yml')
    expect(seed.on.push.branches).toEqual(['main'])
    expect(seed.on.workflow_run).toEqual({
      branches: ['main'],
      types: ['completed'],
      workflows: [Bun.YAML.parse(release).name],
    })
    expect(release).not.toContain('seed-build')
    /* Two builds at once could keep the older one as the newest. */
    expect(seed.concurrency['cancel-in-progress']).toBe(true)
    expect(seed.jobs['seed-build'].if).toContain("github.event_name != 'workflow_run'")
  })

  test("a release asks for a build only where main's head skipped CI", () => {
    const { if: condition, steps } = seed.jobs.ask
    expect(condition).toContain("github.event.workflow_run.event == 'push'")
    const ask = (message) => {
      const dir = mkdtempSync(join(tmpdir(), 'seed-build-'))
      writeFileSync(join(dir, 'head.json'), JSON.stringify({ commit: { message } }))
      const gh = `#!/usr/bin/env bash
if [ "$1" = api ]; then jq -r "$4" "${dir}/head.json"; else echo "$*" > "${dir}/asked"; fi
`
      writeFileSync(join(dir, 'gh'), gh)
      chmodSync(join(dir, 'gh'), 0o755)
      writeFileSync(join(dir, 'asked'), '')
      const { status } = spawnSync('bash', ['-c', steps[0].run], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPOSITORY: 'o/r' },
      })
      return { asked: readFileSync(join(dir, 'asked'), 'utf8').trim(), status }
    }
    expect(ask('fix(helix): a merge that landed after the release')).toEqual({
      asked: '',
      status: 0,
    })
    /* The subject the stamp writes, read from the script that writes it. */
    const [, subject] = read('.github/scripts/stamp-manifests.sh').match(
      /^\s*(?:git commit .*-m|subject=)\s*"?(chore: stamp [^"\n]+)/m,
    )
    expect(ask(subject)).toEqual({
      asked: 'workflow run seed-build.yml --repo o/r --ref main',
      status: 0,
    })
  })
})
