import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '@fusion.dev/scripts/workspace'

/* **A command we tell somebody to run names its package in full**, such as
   `npx @fusion.dev/helix-cli scan`. The full name always finds ours, whether or
   not the project has installed it. `--no-install` runs only what is installed,
   so the short name is right after it. */
const SHORT =
  /\b(?:npx|bunx|pnpx|(?:pnpm|yarn) dlx|npm exec|bun x)\s+(?:(?!--no-install)-[\w-]+\s+)*(?:helix(?:-icons|-cli)?|cortex(?:-cli)?)(?![\w/-]|\.\w)/

/* What people and their agents read: the guides, the skills, the READMEs, and
   the CLI's own messages. `turbo.json` lists the same files as this task's
   inputs. */
const READ = [
  'README.md',
  'cortex/**/*.md',
  'cortex/**/*.mdx',
  'helix/**/*.md',
  'helix/**/*.mdx',
  'helix/cli/src/**',
]

const listed = spawnSync(
  'git',
  ['ls-files', '--', ...READ.map((path) => `:(glob)${path}`), ':(exclude)*CHANGELOG.md'],
  { cwd: root, encoding: 'utf8' },
)
const files = listed.stdout.split('\n').filter(Boolean)

test('the short form is what the pattern finds', () => {
  for (const line of [
    'npx helix scan',
    '`npx helix`',
    'npx -y helix-icons build',
    'bunx cortex',
    'npx helix-cli scan',
    'npx cortex-cli',
    'Run npx helix.',
  ]) {
    expect(line).toMatch(SHORT)
  }
  for (const line of [
    'npx @fusion.dev/helix-cli scan',
    'npx --no-install helix',
    'npm create @fusion.dev/helix-app',
  ]) {
    expect(line).not.toMatch(SHORT)
  }
})

test('every guide, skill, README, and CLI message names the package in full', () => {
  expect(files).toContain('helix/docs/skill/SKILL.md')
  expect(files).toContain('helix/plugin/skills/helix/SKILL.md')
  expect(files).toContain('helix/docs/content/diagnostics.mdx')
  const short = files.flatMap((file) =>
    readFileSync(join(root, file), 'utf8')
      .split('\n')
      .flatMap((line, index) => (SHORT.test(line) ? [`${file}:${index + 1}`] : [])),
  )
  expect(short).toEqual([])
})
