import { afterAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')

/* The scripts as they ship, read out of the Action and the two comment
   workflows, and run by bash against a `gh` that answers what a test says. It
   keeps what it was asked, one call a line. */
const bin = mkdtempSync(join(tmpdir(), 'helix-visual-action-'))
afterAll(() => rmSync(bin, { force: true, recursive: true }))
writeFileSync(
  join(bin, 'gh'),
  `#!/usr/bin/env bash
echo "$*" >> "$ASKED"
query=''
while [ $# -gt 0 ]; do
  case "$1" in
    --jq) query=$2; shift ;;
    */issues/comments/*) answer=$COMMENT ;;
    */issues/*/comments*) answer=$COMMENTS ;;
    */permission) answer=$PERMISSION ;;
    */pulls/*) answer=$PULL ;;
    */actions/runs/*) answer=$RUN_SAYS ;;
    */actions/workflows/*) answer=$RUNS ;;
    list) answer=$LIST ;;
  esac
  shift
done
if [ -n "$query" ]; then jq -r "$query" <<<"$answer"; else echo "$answer"; fi
`,
)
chmodSync(join(bin, 'gh'), 0o755)

const run = (script, env = {}) => {
  const asked = join(bin, 'asked')
  writeFileSync(asked, '')
  const { status, stderr, stdout } = spawnSync('bash', ['-e', '-c', script], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      ASKED: asked,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_SERVER_URL: 'https://github.com',
      LIST: '[]',
      PATH: `${bin}:${process.env.PATH}`,
      ...env,
    },
  })
  return { asked: readFileSync(asked, 'utf8'), said: `${stdout}${stderr}`, status }
}

const { steps } = Bun.YAML.parse(read('helix/visual/action/action.yml')).runs
const step = (name) => steps.find((one) => one.name.startsWith(name)).run

describe('the event the Action runs on', () => {
  const guard = (event, { from = '', via = '' } = {}) =>
    run(step('Refuse an unknown mode'), {
      FROM: from,
      GITHUB_EVENT_NAME: event,
      MODE: 'check',
      VIA: via,
    }).status

  test.each(['merge_group', 'pull_request', 'push', 'schedule', 'workflow_dispatch'])(
    'is let through as %s',
    (event) => {
      expect(guard(event, { from: 'fork/repo' })).toBe(0)
    },
  )

  test.each(['issue_comment', 'repository_dispatch', 'deployment_status', 'an_event_of_next_year'])(
    'is refused as %s',
    (event) => {
      expect(guard(event, { from: 'owner/repo' })).toBe(1)
    },
  )

  test.each([
    ['pull_request_target', ''],
    ['workflow_run', 'pull_request'],
  ])('is let through as %s only from the repository itself', (event, via) => {
    expect(guard(event, { from: 'owner/repo', via })).toBe(0)
    expect(guard(event, { from: 'fork/repo', via })).toBe(1)
    expect(guard(event, { via })).toBe(1)
  })

  test.each(['workflow_run', 'issue_comment', 'pull_request_target'])(
    'is refused as a workflow_run that %s started',
    (via) => {
      expect(guard('workflow_run', { from: 'owner/repo', via })).toBe(1)
    },
  )
})

describe('the run an accept takes', () => {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).stdout.trim()
  const accept = (says = {}, given = '12') =>
    run(step('Accept the captures'), {
      HELIX: 'echo ran',
      RUN: given,
      RUN_SAYS: JSON.stringify({
        event: 'pull_request',
        head_repository: { full_name: 'owner/repo' },
        head_sha: head,
        run_attempt: 1,
        status: 'completed',
        ...says,
      }),
    })

  test('is one of this repository and this commit, by its ID or its page', () => {
    expect(accept().said).toBe('ran visual accept --run 12\n')
    expect(accept({}, 'https://github.com/Owner/Repo/actions/runs/12/job/3').status).toBe(0)
  })

  test.each([
    ['a fork', { head_repository: { full_name: 'fork/repo' } }],
    ['a deleted fork', { head_repository: null }],
    ['another commit', { head_sha: 'abc' }],
    ['pull_request_target', { event: 'pull_request_target' }],
    ['workflow_run', { event: 'workflow_run' }],
    ['repository_dispatch', { event: 'repository_dispatch' }],
    ['a run that is being run again', { run_attempt: 2, status: 'in_progress' }],
  ])('is refused from %s', (_, says) => {
    const { said, status } = accept(says)
    expect(status).toBe(1)
    expect(said).not.toContain('ran visual')
  })
})

test('the push is said on the pull request of the repository, and not of a fork', () => {
  const line = step('Push onto the branch')
    .split('\n')
    .find((one) => one.includes('number=$('))
  const find = (list) =>
    run(`${line}\necho "$number"`, {
      GITHUB_REF_NAME: 'fix',
      LIST: JSON.stringify(list),
    }).said.trim()
  const fork = { isCrossRepository: true, number: 7 }
  expect(find([fork, { isCrossRepository: false, number: 8 }])).toBe('8')
  expect(find([fork])).toBe('')
})

test('the history is read from runs of the repository, and not of a fork', () => {
  const at = mkdtempSync(join(tmpdir(), 'helix-visual-history-'))
  const ran = (id, name) => ({ head_repository: name && { full_name: name }, id })
  const { asked, status } = run(
    'bash helix/visual/action/history.sh 30 "$AT" visual-run- one.yml',
    {
      AT: at,
      GITHUB_RUN_ID: '4',
      RUN_SAYS: JSON.stringify({ artifacts: [{ expired: false, id: 9, name: 'visual-run-a' }] }),
      RUNS: JSON.stringify({
        workflow_runs: [
          ran(1, 'fork/repo'),
          ran(2, null),
          ran(3, 'owner/repo'),
          ran(4, 'owner/repo'),
        ],
      }),
    },
  )
  expect(status).toBe(0)
  expect([...asked.matchAll(/actions\/runs\/(\d+)/g)].map(([, id]) => id)).toEqual(['3'])
  expect(readdirSync(at)).toEqual(['3-visual-run-a'])
  rmSync(at, { force: true, recursive: true })
})

const documented = read('helix/cli/npm/visual/README.md').match(
  /```yaml\n(name: Baselines on request[\s\S]*?)```/,
)[1]

describe.each([
  ['ours', read('.github/workflows/visual-retake-command.yml')],
  ['the documented one', documented],
])('a comment that asks for baselines, %s', (_, workflow) => {
  const [job] = Object.values(Bun.YAML.parse(workflow).jobs)
  const [{ env, run: script }] = job.steps
  const comment = (
    permission,
    { body = '/retake styled/badge', from = 'owner/repo', runs = [] } = {},
  ) =>
    run(script, {
      BODY: body,
      COMMENTER: 'someone',
      NUMBER: '5',
      PERMISSION: JSON.stringify({ permission }),
      PULL: JSON.stringify({ head: { ref: 'fix', repo: { full_name: from }, sha: 'abc' } }),
      RUNS: JSON.stringify({ workflow_runs: runs }),
    }).asked

  test('is heard from someone who can write, and from no one else', () => {
    expect(env.COMMENTER).toContain('github.event.comment.user.login')
    expect(comment('admin')).toContain('workflow run')
    expect(comment('write')).toContain('workflow run')
    expect(comment('read')).not.toContain('workflow run')
    expect(comment('none')).not.toContain('workflow run')
  })

  test('is not heard on the pull request of a fork', () => {
    expect(comment('write', { from: 'fork/repo' })).not.toContain('workflow run')
  })

  test('accepts the run of the repository where a fork ran the same commit', () => {
    const ran = (id, name) => ({
      head_repository: name && { full_name: name },
      head_sha: 'abc',
      id,
      status: 'completed',
    })
    const accept = (runs) => comment('write', { body: '/accept', runs })
    expect(accept([ran(1, 'fork/repo'), ran(2, null), ran(3, 'owner/repo')])).toContain('run=3')
    expect(accept([ran(1, 'fork/repo')])).not.toContain('workflow run')
  })
})

describe('the files a retake or an accept commits', () => {
  test('are named as they are on the disk, whatever is in the name', () => {
    const at = mkdtempSync(join(tmpdir(), 'helix-visual-names-'))
    const git = (...args) => spawnSync('git', args, { cwd: at, encoding: 'utf8' }).stdout
    git('init', '-q')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'a')
    const names = [':(top)a.png', 'a b.png', 'café.png', 'new\nline.png']
    for (const name of names) {
      writeFileSync(join(at, name), '')
    }
    const lines = step('Push onto the branch').split('\n')
    const upTo = lines.findIndex((line) => line.includes('add -- '))
    const { status } = run(`cd "$AT"\n${lines.slice(0, upTo + 1).join('\n')}`, {
      AT: at,
      PATHS: '*.png',
    })
    expect(status).toBe(0)
    expect(git('ls-files', '-z').split('\0').filter(Boolean).sort()).toEqual(names.sort())
    rmSync(at, { force: true, recursive: true })
  })
})

describe('a run whose jobs were run again', () => {
  test('keeps the report of a shard until a later attempt runs that shard', () => {
    const at = mkdtempSync(join(tmpdir(), 'helix-visual-standing-'))
    for (const name of [
      'visual-diffs-visual-1-of-14-attempt-1',
      'visual-diffs-visual-11-of-14-attempt-1',
      'visual-diffs-visual-2-of-14-attempt-9',
      'visual-diffs-visual-2-of-14-attempt-10',
      /* The second attempt died before it wrote its record. */
      'visual-diffs-visual-3-of-14-attempt-1',
      'visual-diffs-visual-3-of-14-attempt-2',
      'visual-run-visual-1-of-14-attempt-1',
      'visual-run-visual-1-of-14-attempt-2',
      'visual-run-visual-11-of-14-attempt-1',
      'visual-run-visual-2-of-14-attempt-9',
      'visual-run-visual-2-of-14-attempt-10',
    ]) {
      mkdirSync(join(at, name))
    }
    expect(run('.github/scripts/visual-standing.sh "$AT"', { AT: at }).status).toBe(0)
    expect(
      readdirSync(at)
        .filter((name) => name.startsWith('visual-diffs-'))
        .sort(),
    ).toEqual([
      'visual-diffs-visual-11-of-14-attempt-1',
      'visual-diffs-visual-2-of-14-attempt-10',
      'visual-diffs-visual-3-of-14-attempt-2',
    ])
    rmSync(at, { force: true, recursive: true })
  })

  test('is previewed with the command an accept runs, and its failure is not hidden', () => {
    const at = mkdtempSync(join(tmpdir(), 'helix-visual-preview-'))
    spawnSync('git', ['init', '-q'], { cwd: at })
    writeFileSync(join(at, 'bun'), '#!/usr/bin/env bash\necho "bun $*" >> "$ASKED"\nexit 3\n')
    chmodSync(join(at, 'bun'), 0o755)
    const { asked, said } = run(
      `PATH="$AT:$PATH"; cd "$AT"; bash "${ROOT}/.github/scripts/visual-preview.sh" publish`,
      { AT: at, GH_REPO: 'owner/repo', HEAD_SHA: 'abc', NUMBER: '5', RUN: '12' },
    )
    expect(asked).toContain('visual accept --run 12')
    expect(asked).toContain('-X DELETE repos/owner/repo/git/refs/heads/visual-preview/5')
    expect(said).toContain('::warning::')
    rmSync(at, { force: true, recursive: true })
  })
})

describe('the comment a report is written into', () => {
  const said = (id, login, marker) => ({ body: `${marker}\nWords`, id, user: { login } })
  const { jobs } = Bun.YAML.parse(read('.github/workflows/verify.yml'))
  const summary = Object.values(jobs)
    .flatMap((job) => job.steps ?? [])
    .find((one) => one.name === 'Say it on the pull request').run
  const intent = read('.github/scripts/report-intent.sh')

  test.each([
    [
      'the visual summary',
      '<!-- helix-visual -->',
      `echo Words > "$RUNNER_TEMP/summary.md"\n${summary}`,
    ],
    [
      'the link to the pictures',
      '<!-- helix-visual -->',
      '.github/scripts/visual-preview.sh remove',
    ],
    ['what merging releases', '<!-- release-intent -->', intent.slice(intent.indexOf('marker='))],
  ])('is the one the bot wrote, for %s', (_, marker, script) => {
    const at = mkdtempSync(join(tmpdir(), 'helix-visual-comment-'))
    const asked = (comments) =>
      run(script, {
        COMMENT: JSON.stringify({ body: `${marker}\nWords` }),
        COMMENTS: JSON.stringify(comments),
        GH_REPO: 'owner/repo',
        NUMBER: '5',
        REPO: 'owner/repo',
        RUNNER_TEMP: at,
        report: 'Words',
        resolved: '[]',
      }).asked
    const stranger = said(1, 'someone', marker)
    const both = asked([stranger, said(2, 'github-actions[bot]', marker)])
    expect(both).toContain('-X PATCH repos/owner/repo/issues/comments/2')
    expect(both).not.toContain('issues/comments/1')
    expect(asked([stranger])).not.toContain('issues/comments/1')
    rmSync(at, { force: true, recursive: true })
  })
})

describe('the run that proves a tree', () => {
  const proven = (says, env) => {
    const at = mkdtempSync(join(tmpdir(), 'helix-visual-proven-'))
    const output = join(at, 'output')
    writeFileSync(output, '')
    run('.github/scripts/proven.sh', {
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(at, 'summary'),
      REPOSITORY: 'owner/repo',
      RUNS: JSON.stringify({
        workflow_runs: [
          {
            conclusion: 'success',
            event: 'push',
            head_branch: 'main',
            head_commit: { tree_id: 'abc' },
            head_repository: { full_name: 'owner/repo' },
            id: 12,
            ...says,
          },
        ],
      }),
      TREE: 'abc',
      ...env,
    })
    const wrote = readFileSync(output, 'utf8')
    rmSync(at, { force: true, recursive: true })
    return wrote
  }

  test('is a run of this repository on main that passed', () => {
    expect(proven({})).toBe('proven=true\n')
    expect(proven({ event: 'workflow_dispatch' })).toBe('proven=true\n')
  })

  test('is looked for only where the push names a tree and the lookup answers', () => {
    expect(proven({}, { TREE: '' })).toBe('proven=false\n')
    expect(proven({}, { RUNS: 'down' })).toBe('proven=false\n')
  })

  test.each([
    ['a fork', { head_repository: { full_name: 'fork/repo' } }],
    ['a deleted fork', { head_repository: null }],
    ['a pull request', { event: 'pull_request' }],
    ['another branch', { head_branch: 'fix/one' }],
    ['another tree', { head_commit: { tree_id: 'def' } }],
    ['a run with no commit', { head_commit: null }],
    ['a run that failed', { conclusion: 'failure' }],
  ])('is not one of %s', (_, says) => {
    expect(proven(says)).toBe('proven=false\n')
  })
})
