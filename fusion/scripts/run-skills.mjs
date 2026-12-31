#!/usr/bin/env node
/**
 * Runs each skill case headless with `claude -p`, with no skill, the skill as
 * it was, and the skill as it is, and grades every run with scripts alone.
 *
 * **A case is a prompt, a starting point, and checks.** The cases are in
 * `fusion/scripts/eval/skills/<skill>/<case>/case.json`. A `consumer` case
 * starts from a Vite project that installed Helix from npm, the way a user
 * does, with the case's `files` copied in. A `repo` case starts from a
 * worktree of this repository at `HEAD`, with the case's `change.patch`
 * applied where it has one. `lib/skill-grades.mjs` says what each check kind
 * reads.
 *
 * **Three arms.** `none` has the project and no skill. `old` has the skill as
 * it stands at `--old` (`origin/main` when not given). `new` has the skill in
 * this tree. Every arm gets the same prompt, tools, and model, and every run
 * is graded by the same commands, so the arms differ only in the skill.
 *
 * **Graded by what the run did and what it left, never by a model.** Each
 * run's stream-json transcript is kept, with the files it wrote, and
 * `grade.json` names each check, its phase, and its evidence. A model answers
 * differently on every run, so this records results and fails nothing, the
 * way `run-agents.mjs` does.
 *
 * **`--check` runs no model.** It loads every case, compiles every matcher,
 * and holds each skill's `SKILL.md` to its shape: a name, a description of at
 * most 1,024 characters, at most 500 lines, and the four phases as headings.
 *
 *   bun fusion/scripts/run-skills.mjs --check
 *   bun fusion/scripts/run-skills.mjs --skill helix --arms none,new --cases settings-page
 *   bun fusion/scripts/run-skills.mjs --model sonnet --out .local/skills/runs/first
 *
 * A `repo` run reads `HELIX_BIN` and `FUSION_BIN` when set, so it builds no
 * Rust, and every run reads `PLAYWRIGHT_BROWSERS_PATH` for the browser the
 * pictures need.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { argument, flag } from '@fusion.dev/scripts/argv'
import { grade, matches, transcriptOf } from '@fusion.dev/scripts/skill-grades'
import { root } from '@fusion.dev/scripts/workspace'

const CASES = join(root, 'fusion/scripts/eval/skills')

/** Each skill: where its folder is in this tree, and where a run installs it. */
const SKILLS = {
  'add-component': {
    folder: '.agents/skills/add-component',
    installs: ['.agents/skills/add-component', '.claude/skills/add-component'],
  },
  helix: { folder: 'helix/plugin/skills/helix', installs: ['.claude/skills/helix'] },
}

const ARMS = ['none', 'old', 'new']
const PHASES = ['## 1. Plan', '## 2. Implement', '## 3. Review', '## 4. Verify']

/** Every case of the skills asked for, read and checked for shape. */
const load = (only) =>
  Object.keys(SKILLS)
    .filter((skill) => only === undefined || only.includes(skill))
    .flatMap((skill) =>
      existsSync(join(CASES, skill))
        ? readdirSync(join(CASES, skill), { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => {
              const folder = join(CASES, skill, entry.name)
              const one = JSON.parse(readFileSync(join(folder, 'case.json'), 'utf8'))
              return { ...one, folder, id: entry.name, skill }
            })
        : [],
    )

/** What is wrong with a case, or with a skill's card. Empty when nothing is. */
const faults = (cases) => {
  const found = []
  for (const one of cases) {
    const where = `${one.skill}/${one.id}`
    if (!['consumer', 'repo'].includes(one.start)) {
      found.push(`${where}: \`start\` is \`consumer\` or \`repo\``)
    }
    if (typeof one.prompt !== 'string' || one.prompt.length === 0) {
      found.push(`${where}: no prompt`)
    }
    for (const check of one.checks ?? []) {
      if (!check.name || !check.phase) {
        found.push(`${where}: a check without a name or a phase`)
      }
      try {
        for (const matcher of [check.call, check.first, check.next, check.last]) {
          if (matcher !== undefined) {
            matches({ input: {}, tool: '' }, matcher)
          }
        }
        if (check.pattern !== undefined) {
          new RegExp(check.pattern)
        }
      } catch (error) {
        found.push(`${where}: ${check.name}: ${error.message}`)
      }
    }
  }
  for (const [skill, { folder }] of Object.entries(SKILLS)) {
    const card = join(root, folder, 'SKILL.md')
    const text = existsSync(card) ? readFileSync(card, 'utf8') : ''
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? ''
    const name = /^name: (.+)$/m.exec(front)?.[1]
    const description = /^description: (.+)$/m.exec(front)?.[1] ?? ''
    if (name !== skill) {
      found.push(`${folder}/SKILL.md: its name is \`${name}\`, and the skill is \`${skill}\``)
    }
    if (description.length === 0 || description.length > 1024) {
      found.push(
        `${folder}/SKILL.md: a description of 1 to 1,024 characters, not ${description.length}`,
      )
    }
    if (text.split('\n').length > 500) {
      found.push(`${folder}/SKILL.md: more than 500 lines`)
    }
    for (const heading of PHASES) {
      if (!text.split('\n').includes(heading)) {
        found.push(`${folder}/SKILL.md: no \`${heading}\` heading`)
      }
    }
  }
  return found
}

const asked = argument('skill')?.split(',')
const cases = load(asked).filter(
  (one) => argument('cases') === undefined || argument('cases').split(',').includes(one.id),
)

if (flag('check')) {
  const found = faults(load())
  for (const fault of found) {
    console.error(`run-skills: ${fault}`)
  }
  process.exit(found.length === 0 ? 0 : 1)
}

const arms = (argument('arms') ?? ARMS.join(',')).split(',')
const model = argument('model') ?? 'sonnet'
const old = argument('old') ?? 'origin/main'
const budget = argument('budget') ?? '4'
const timeout = Number(argument('timeout') ?? '25') * 60 * 1000
const dry = flag('dry-run')
const out = resolve(
  argument('out') ?? join(root, '.local/skills/runs', new Date().toISOString().slice(0, 16)),
)
const found = faults(cases)
if (found.length > 0 || arms.some((arm) => !ARMS.includes(arm))) {
  console.error(`run-skills: ${[...found, `the arms are ${ARMS.join(', ')}`].join('\n')}`)
  process.exit(2)
}

const run = (command, args, cwd, env = {}) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 1024 * 1024 * 64,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

/** The consumer project's packages, installed once for every consumer run. */
const fixture = join(out, 'fixture')
const installFixture = () => {
  if (existsSync(join(fixture, 'node_modules'))) {
    return
  }
  mkdirSync(fixture, { recursive: true })
  cpSync(join(CASES, 'fixture/package.json'), join(fixture, 'package.json'))
  run('bun', ['install'], fixture)
}

/** The skill as an arm has it: a folder to copy, or none. */
const skillFor = (skill, arm, into) => {
  const { folder } = SKILLS[skill]
  if (arm === 'new') {
    return join(root, folder)
  }
  if (arm === 'old') {
    const at = join(into, 'old-skill')
    rmSync(at, { force: true, recursive: true })
    mkdirSync(at, { recursive: true })
    const listed = run('git', ['ls-tree', '-r', '--name-only', old, `${folder}/`], root)
      .split('\n')
      .filter(Boolean)
    for (const path of listed) {
      const to = join(at, relative(folder, path))
      mkdirSync(dirname(to), { recursive: true })
      writeFileSync(to, run('git', ['show', `${old}:${path}`], root))
    }
    return at
  }
  return undefined
}

/** Every file a run's folder holds, by relative path, outside the installs. */
const filesOf = (folder, paths) =>
  new Map(
    paths
      .filter((path) => existsSync(join(folder, path)))
      .map((path) => [
        path,
        /\.(png|jpe?g|gif|webp)$/i.test(path) ? '' : readFileSync(join(folder, path), 'utf8'),
      ]),
  )

/** The paths of a consumer project, leaving out the packages and git. */
const walk = (folder, at = '') =>
  readdirSync(join(folder, at), { withFileTypes: true }).flatMap((entry) => {
    const path = at === '' ? entry.name : `${at}/${entry.name}`
    if (['node_modules', '.git', '.claude'].includes(entry.name)) {
      return []
    }
    return entry.isDirectory() ? walk(folder, path) : [path]
  })

/** The paths a repository run changed or added, with its plan and pictures under `.local`. */
const changedIn = (worktree) => {
  const listed = run('git', ['status', '--porcelain', '--untracked-files=all'], worktree)
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^.* -> /, ''))
  const local = existsSync(join(worktree, '.local/components'))
    ? walk(join(worktree, '.local/components')).map((path) => `.local/components/${path}`)
    : []
  const pictures = existsSync(join(worktree, '.local/visual-review/sources'))
    ? walk(join(worktree, '.local/visual-review/sources'))
        .filter((path) => path.endsWith('.png'))
        .map((path) => `.local/visual-review/sources/${path}`)
    : []
  return [...new Set([...listed, ...local, ...pictures])]
}

/**
 * Each `<name>.fixture` in a run's folder renamed to `<name>`. A case seeds
 * mistakes for the agent to find, and under its own name such a file would
 * fail this repository's checks, which read every stylesheet in the tree.
 */
const unfixture = (folder) => {
  for (const path of walk(folder).filter((one) => one.endsWith('.fixture'))) {
    renameSync(join(folder, path), join(folder, path.slice(0, -'.fixture'.length)))
  }
}

/** A placeholder in a case's command, filled for one run. */
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all)

/** Shell helpers an agent pipes through, which read and never write. Every
    arm has them, since a piped `| tail` needs each part allowed. */
const READERS = [
  'Bash(head:*)',
  'Bash(tail:*)',
  'Bash(grep:*)',
  'Bash(wc:*)',
  'Bash(sort:*)',
  'Bash(ls:*)',
]

const CONSUMER_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'Skill',
  'Bash(npx @fusion.dev/helix-cli:*)',
  'Bash(node:*)',
  'Bash(npm run dev:*)',
  'Bash(npx vite:*)',
  ...READERS,
]
const REPO_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'Skill',
  'Bash(bun:*)',
  'Bash(bunx:*)',
  'Bash(bash .agents/skills/add-component/scripts/verify.sh:*)',
  'Bash(FAMILY=:*)',
  'Bash(bash:*)',
  'Bash(cd:*)',
  'Bash(cat:*)',
  'Bash(sed:*)',
  'Bash(test:*)',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git show:*)',
  'Bash(git log:*)',
  'Bash(git checkout:*)',
  'Bash(git restore:*)',
  'Bash(find:*)',
  'Bash(mkdir:*)',
  ...READERS,
]

/** One case on one arm: set up, run headless, collect, grade. */
const attempt = (one, arm) => {
  const place = join(out, 'runs', one.skill, one.id, arm)
  rmSync(place, { force: true, recursive: true })
  mkdirSync(place, { recursive: true })
  const project = join(place, 'project')
  const env = { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? '' }
  if (one.start === 'consumer') {
    installFixture()
    mkdirSync(project)
    cpSync(join(fixture, 'package.json'), join(project, 'package.json'))
    writeFileSync(join(project, '.gitignore'), 'node_modules\n.helix\n')
    symlinkSync(join(fixture, 'node_modules'), join(project, 'node_modules'))
    if (existsSync(join(one.folder, 'files'))) {
      cpSync(join(one.folder, 'files'), project, { recursive: true })
      unfixture(project)
    }
    run('git', ['init', '-q'], project)
  } else {
    run('git', ['worktree', 'add', '--detach', '-q', project, 'HEAD'], root)
    run('bun', ['install'], project)
    if (existsSync(join(one.folder, 'change.patch'))) {
      run('git', ['apply', join(one.folder, 'change.patch')], project)
    }
    for (const path of SKILLS[one.skill].installs) {
      rmSync(join(project, path), { force: true, recursive: true })
    }
    Object.assign(env, {
      FUSION_BIN: process.env.FUSION_BIN ?? '',
      HELIX_BIN: process.env.HELIX_BIN ?? '',
    })
  }
  const skill = skillFor(one.skill, arm, place)
  if (skill !== undefined) {
    const [first, ...links] = SKILLS[one.skill].installs
    cpSync(skill, join(project, one.start === 'repo' ? first : '.claude/skills/helix'), {
      recursive: true,
    })
    for (const link of one.start === 'repo' ? links : []) {
      mkdirSync(dirname(join(project, link)), { recursive: true })
      symlinkSync(relative(dirname(join(project, link)), join(project, first)), join(project, link))
    }
  }
  const args = [
    '-p',
    one.prompt,
    '--model',
    model,
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'acceptEdits',
    '--setting-sources',
    'project',
    '--no-session-persistence',
    '--max-budget-usd',
    budget,
    '--allowedTools',
    (one.start === 'repo' ? REPO_TOOLS : CONSUMER_TOOLS).join(','),
    '--disallowedTools',
    [
      'WebFetch',
      'WebSearch',
      'Task',
      /* The whole suite builds and tests every crate, which this machine
         runs only through `cargo-slot`, and CI runs it anyway. */
      ...(one.start === 'repo'
        ? [
            'Bash(bun run verify:*)',
            'Bash(bun run rs:*)',
            'Bash(bun run regen:*)',
            'Bash(cargo:*)',
            'Bash(git push:*)',
            'Bash(git commit:*)',
          ]
        : []),
    ].join(','),
  ]
  if (dry) {
    console.log(`${project}\n  claude ${args.map((arg) => JSON.stringify(arg)).join(' ')}`)
    return undefined
  }
  const started = Date.now()
  const ran = spawnSync('claude', args, {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 1024 * 1024 * 256,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout,
  })
  const seconds = Math.round((Date.now() - started) / 1000)
  writeFileSync(join(place, 'transcript.jsonl'), ran.stdout ?? '')
  /* A server an agent left running would answer the next run's checks. */
  spawnSync('sh', ['-c', 'lsof -ti tcp:5179 | xargs kill 2>/dev/null'], { stdio: 'ignore' })

  const transcript = transcriptOf(ran.stdout ?? '')
  const paths = one.start === 'repo' ? changedIn(project) : walk(project)
  const files = filesOf(project, paths)
  const values = { case: one.folder, project, root, skill: join(root, SKILLS[one.skill].folder) }
  const commands = {}
  for (const command of one.commands ?? []) {
    const graded = spawnSync('sh', ['-c', fill(command, values)], {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, ...env },
      maxBuffer: 1024 * 1024 * 64,
      timeout: 10 * 60 * 1000,
    })
    commands[command] = graded.status
    writeFileSync(
      join(place, `command-${Object.keys(commands).length}.log`),
      `${fill(command, values)}\nexit ${graded.status}\n\n${graded.stdout}\n${graded.stderr}`,
    )
  }
  spawnSync('sh', ['-c', 'lsof -ti tcp:5179 | xargs kill 2>/dev/null'], { stdio: 'ignore' })
  const graded = grade(one.checks, { ...transcript, commands, files })
  const kept = join(place, 'files')
  for (const [path] of files) {
    mkdirSync(dirname(join(kept, path)), { recursive: true })
    cpSync(join(project, path), join(kept, path))
  }
  if (one.start === 'repo') {
    run('git', ['worktree', 'remove', '--force', project], root)
  }
  const result = {
    arm,
    /* Calls, and never turns: a run that starts a server in the background
       reports one turn for everything after the server's notice. */
    calls: transcript.calls.length,
    case: one.id,
    cost: transcript.cost,
    error:
      ran.error?.code === 'ETIMEDOUT'
        ? `stopped after ${timeout / 60000} minutes`
        : /^API Error/.test(transcript.reply)
          ? transcript.reply.slice(0, 200)
          : null,
    seconds,
    skill: one.skill,
    turns: transcript.turns,
    ...graded,
  }
  writeFileSync(join(place, 'grade.json'), `${JSON.stringify(result, null, 2)}\n`)
  return result
}

const saved = join(out, 'results.json')
const earlier = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')).results : []
/* The runs this call does not ask for stay as they were, so running one case
   again keeps every other case's result. */
const results = earlier.filter(
  (r) => !cases.some((one) => one.skill === r.skill && one.id === r.case && arms.includes(r.arm)),
)
for (const one of cases) {
  for (const arm of arms) {
    /* A run the API or the clock cut short says nothing about the skill, so
       it runs again. */
    const kept = earlier.find(
      (r) => r.skill === one.skill && r.case === one.id && r.arm === arm && r.error === null,
    )
    if (kept !== undefined && !flag('again')) {
      results.push(kept)
      continue
    }
    console.error(`run-skills: ${one.skill}/${one.id} ${arm}`)
    const result = attempt(one, arm)
    if (result === undefined) {
      continue
    }
    console.error(
      `run-skills: ${one.skill}/${one.id} ${arm}: ${result.passed} of ${result.total}, ${result.turns ?? '?'} turns, ${result.seconds} s${result.error ? `, ${result.error}` : ''}`,
    )
    results.push(result)
    mkdirSync(out, { recursive: true })
    writeFileSync(saved, `${JSON.stringify({ model, old, results }, null, 2)}\n`)
  }
}
if (dry) {
  process.exit(0)
}

/** The share of checks passed, as a whole percent. */
const share = (passed, total) => (total === 0 ? '-' : `${Math.round((passed / total) * 100)}%`)
const phases = ['plan', 'implement', 'review', 'verify', 'rules']
const table = [
  `| Case | Arm | Checks | ${phases.map((one) => one[0].toUpperCase() + one.slice(1)).join(' | ')} | Calls | Time |`,
  `| --- | --- | --- | ${phases.map(() => '---').join(' | ')} | --- | --- |`,
  ...results.map(
    (r) =>
      `| ${r.skill}/${r.case} | ${r.arm} | ${r.passed} of ${r.total} | ${phases
        .map((phase) =>
          r.phases[phase] ? share(r.phases[phase].passed, r.phases[phase].total) : '-',
        )
        .join(' | ')} | ${r.calls ?? '-'} | ${r.seconds} s |`,
  ),
  '',
  '| Skill | Arm | Checks passed |',
  '| --- | --- | --- |',
  ...[...new Set(results.map((r) => `${r.skill}\u0000${r.arm}`))].map((key) => {
    const [skill, arm] = key.split('\u0000')
    const mine = results.filter((r) => r.skill === skill && r.arm === arm)
    const passed = mine.reduce((sum, r) => sum + r.passed, 0)
    const total = mine.reduce((sum, r) => sum + r.total, 0)
    return `| ${skill} | ${arm} | ${passed} of ${total} (${share(passed, total)}) |`
  }),
].join('\n')
writeFileSync(join(out, 'table.md'), `${table}\n`)
console.log(table)
console.log(`\nTranscripts, files, and grades in ${out}.`)
