/**
 * What `scan-issue.sh` asks `gh` for, against a stand-in `gh` that records each
 * call and runs the script's own `--jq` over the open issues.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const SCRIPT = join(import.meta.dirname, '../../.github/scripts/scan-issue.sh')
const RUN = 'https://github.test/runs/1'
const TITLE = 'The weekly security scan fails'

const at = mkdtempSync(join(tmpdir(), 'fusion-scan-issue-'))
afterAll(() => rmSync(at, { force: true, recursive: true }))
writeFileSync(
  join(at, 'gh'),
  `#!/usr/bin/env bash
if [ "$1" = api ]; then
  while [ "$1" != --jq ]; do shift; done
  jq -r "$2" <<<"$ISSUES"
else
  printf '%s\\n' "$*" >> "$CALLS"
fi
`,
)
chmodSync(join(at, 'gh'), 0o755)

const issue = (number, login = 'github-actions[bot]', more = {}) => ({
  number,
  title: TITLE,
  user: { login },
  ...more,
})

const calls = (passed, issues = []) => {
  const log = join(at, 'calls')
  writeFileSync(log, '')
  const { exitCode, stderr } = Bun.spawnSync([SCRIPT, passed, RUN], {
    env: {
      ...process.env,
      ASSIGNEE: 'someone',
      CALLS: log,
      GH_REPO: 'owner/repo',
      ISSUES: JSON.stringify(issues),
      PATH: `${at}${delimiter}${process.env.PATH}`,
    },
  })
  expect(stderr.toString()).toBe('')
  expect(exitCode).toBe(0)
  return readFileSync(log, 'utf8')
}

describe('the issue for the weekly security scan', () => {
  test('is opened and assigned by a first failure', () => {
    const made = calls('false')
    expect(made).toStartWith(`issue create --title ${TITLE} --assignee someone`)
    expect(made).toContain(RUN)
  })

  test('takes a comment from the next failure, and no second issue opens', () => {
    expect(calls('false', [issue(7)])).toBe(
      `issue comment 7 --body The scan failed again: ${RUN}\n`,
    )
  })

  test('is closed by a scan that passes', () => {
    expect(calls('true', [issue(7)])).toStartWith('issue close 7')
  })

  test('is left alone by a pass when none is open', () => {
    expect(calls('true')).toBe('')
  })

  test.each([
    ['a stranger’s with the same title', issue(3, 'someone')],
    ['the bot’s about something else', issue(3, undefined, { title: 'Another' })],
    ['a pull request', issue(3, undefined, { pull_request: {} })],
  ])('is not %s', (_, other) => {
    expect(calls('false', [other])).toStartWith('issue create')
    expect(calls('true', [other])).toBe('')
    expect(calls('false', [other, issue(7)])).toStartWith('issue comment 7')
  })
})
