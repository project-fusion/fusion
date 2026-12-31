import { describe, expect, test } from 'bun:test'
import { grade, judge, matches, transcriptOf } from './skill-grades.mjs'

/** A stream-json transcript: each call, its result, and the last message. */
const stream = (steps, reply = 'Done.') =>
  [
    ...steps.flatMap(([tool, input, error = false], at) => [
      JSON.stringify({
        message: { content: [{ id: `t${at}`, input, name: tool, type: 'tool_use' }] },
        type: 'assistant',
      }),
      JSON.stringify({
        message: { content: [{ is_error: error, tool_use_id: `t${at}`, type: 'tool_result' }] },
        type: 'user',
      }),
    ]),
    JSON.stringify({ num_turns: steps.length, result: reply, total_cost_usd: 0.5, type: 'result' }),
  ].join('\n')

const lookup = { input: 'helix(-cli)? api (find|family)', tool: 'Bash' }
const write = { input: 'index\\.html|main\\.ts', tool: 'Write|Edit' }
const verify = { input: 'verify\\.mjs|helix(-cli)? scan', tool: 'Bash' }

describe('a transcript', () => {
  test('lists each call in order, with whether its result was an error', () => {
    const { calls, cost, reply, turns } = transcriptOf(
      stream([
        ['Bash', { command: 'npx @fusion.dev/helix-cli api find select' }],
        ['Write', { file_path: 'index.html' }, false],
        ['Bash', { command: 'npx @fusion.dev/helix-cli scan' }, true],
      ]),
    )
    expect(calls.map((call) => [call.tool, call.error])).toEqual([
      ['Bash', false],
      ['Write', false],
      ['Bash', true],
    ])
    expect([cost, reply, turns]).toEqual([0.5, 'Done.', 3])
  })

  test('skips a line that is not JSON', () => {
    expect(transcriptOf(`not json\n${stream([])}`).calls).toEqual([])
  })
})

describe('a matcher', () => {
  test('reads the tool by its whole name and the input anywhere in it', () => {
    const call = { input: { command: 'npx @fusion.dev/helix-cli api family select' }, tool: 'Bash' }
    expect(matches(call, lookup)).toBe(true)
    expect(matches(call, { tool: 'Bas' })).toBe(false)
    expect(matches({ input: {}, tool: 'mcp__helix__helix_find' }, { tool: 'mcp__helix__.*' })).toBe(
      true,
    )
  })
})

describe('the order checks', () => {
  const calls = transcriptOf(
    stream([
      ['Bash', { command: 'npx @fusion.dev/helix-cli api find select' }],
      ['Write', { file_path: 'index.html' }],
      ['Bash', { command: 'node verify.mjs' }, true],
      ['Edit', { file_path: 'main.ts' }],
      ['Bash', { command: 'node verify.mjs' }],
    ]),
  ).calls

  test('a lookup before the first write passes, and one after it fails', () => {
    expect(judge({ first: lookup, kind: 'before', next: write }, { calls }).passed).toBe(true)
    expect(judge({ first: write, kind: 'before', next: lookup }, { calls }).passed).toBe(false)
  })

  test('a run that never writes fails a before check', () => {
    expect(judge({ first: lookup, kind: 'before', next: write }, { calls: [] })).toEqual({
      evidence: 'no call matches `next`',
      passed: false,
    })
  })

  test('only a passing check after the last write counts', () => {
    expect(judge({ call: verify, kind: 'after', last: write }, { calls }).passed).toBe(true)
    const failed = calls.slice(0, 4).concat([{ ...calls[4], error: true }])
    expect(judge({ call: verify, kind: 'after', last: write }, { calls: failed }).passed).toBe(
      false,
    )
  })

  test('called counts the matching calls against min and max', () => {
    expect(judge({ call: verify, kind: 'called', min: 2 }, { calls }).passed).toBe(true)
    expect(judge({ call: verify, kind: 'called', max: 1 }, { calls }).passed).toBe(false)
  })
})

describe('the checks on what a run left', () => {
  const files = new Map([
    ['index.html', '<helix-select></helix-select>'],
    ['main.ts', "import '@fusion.dev/helix/select'"],
    ['.helix/skill/baselines/index.wide.png', ''],
  ])

  test('a pattern present, or absent everywhere', () => {
    expect(
      judge({ glob: '*.html', kind: 'file', pattern: '<helix-select' }, { files }).passed,
    ).toBe(true)
    expect(
      judge({ glob: '**/*', kind: 'file', pattern: '--_helix-', present: false }, { files }).passed,
    ).toBe(true)
    expect(judge({ glob: '*.ts', kind: 'file', pattern: 'helix/option' }, { files }).passed).toBe(
      false,
    )
  })

  test('a count of files by glob, through folders', () => {
    expect(judge({ glob: '.helix/**/*.png', kind: 'files', min: 1 }, { files }).passed).toBe(true)
    expect(judge({ glob: '**/*.png', kind: 'files', min: 4 }, { files }).passed).toBe(false)
  })

  test('the reply, and a command the grader ran', () => {
    expect(
      judge({ kind: 'reply', pattern: '^Review:' }, { reply: 'Plan: x\nReview: none' }).passed,
    ).toBe(true)
    expect(judge({ kind: 'command', run: 'gate' }, { commands: { gate: 1 } }).passed).toBe(false)
    expect(judge({ kind: 'command', run: 'gate' }, { commands: {} }).evidence).toBe('not run')
  })

  test('an unknown kind throws, so a typo in a case fails loudly', () => {
    expect(() => judge({ kind: 'nope' }, {})).toThrow('no check kind')
  })
})

describe('a grade', () => {
  test('counts each phase apart', () => {
    const graded = grade(
      [
        { kind: 'reply', name: 'plan', pattern: 'Plan', phase: 'plan' },
        { kind: 'reply', name: 'review', pattern: 'Review', phase: 'review' },
        { kind: 'reply', name: 'verify', pattern: 'Verify', phase: 'verify' },
      ],
      { calls: [], reply: 'Plan and Verify' },
    )
    expect(graded.phases).toEqual({
      plan: { passed: 1, total: 1 },
      review: { passed: 0, total: 1 },
      verify: { passed: 1, total: 1 },
    })
    expect([graded.passed, graded.total]).toEqual([2, 3])
  })
})
