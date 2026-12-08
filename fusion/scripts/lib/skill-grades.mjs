/**
 * Grades one agent run against a skill case, with no model in the loop.
 *
 * **What a skill changes is how the agent works, so the transcript is graded
 * as well as the files.** `run-tasks.mjs` grades the page, and an agent with
 * no skill already passes most of its tasks. A skill earns its place by making
 * the agent look the family up before it writes, review what it wrote, and run
 * the checks after its last edit, and only the order of its tool calls shows
 * that. So each check reads either the calls, in order, or what the run left
 * on disk, or the exit code of a command the grader runs itself.
 *
 * **Every check passes or fails.** A check that needs judgment is not here; the
 * pictures a run takes are listed for a person to look at, and whether the
 * agent opened them is a check.
 *
 * Check kinds, as a case writes them in `case.json`:
 *
 * - `before`: the first call matching `first` comes before the first matching
 *   `next`. A run with no `next` call fails, since nothing was done.
 * - `after`: a call matching `call`, whose result was not an error, comes after
 *   the last call matching `last`.
 * - `called`: at least `min` calls match `call` (1 when not given), and at most
 *   `max` where given.
 * - `file`: a file matching `glob` holds `pattern`, or holds it nowhere when
 *   `present` is false.
 * - `files`: at least `min` files match `glob` (1 when not given), and at most
 *   `max` where given.
 * - `reply`: the run's last message matches `pattern`.
 * - `command`: `run`, run by the grader in the run's folder, exits `exit`
 *   (0 when not given).
 *
 * A matcher is `{ tool, input }`: `tool` a pattern over the tool's name and
 * `input` one over its input as JSON, each matched case-insensitively.
 */

/** Each line of stream-json output that parses. */
const parsed = (text) =>
  text
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })

/**
 * The tool calls of a Claude Code stream-json transcript, in order, each with
 * whether its result was an error, and the run's last message.
 */
export const transcriptOf = (text) => {
  const lines = parsed(text)
  const calls = []
  const byId = new Map()
  for (const line of lines) {
    for (const part of line.message?.content ?? []) {
      if (line.type === 'assistant' && part.type === 'tool_use') {
        const call = { error: undefined, id: part.id, input: part.input ?? {}, tool: part.name }
        calls.push(call)
        byId.set(part.id, call)
      }
      if (line.type === 'user' && part.type === 'tool_result' && byId.has(part.tool_use_id)) {
        byId.get(part.tool_use_id).error = part.is_error === true
      }
    }
  }
  const result = lines.findLast((line) => line.type === 'result')
  return {
    calls,
    cost: result?.total_cost_usd ?? null,
    reply: typeof result?.result === 'string' ? result.result : '',
    turns: result?.num_turns ?? null,
  }
}

/** Whether a call answers a matcher. */
export const matches = (call, matcher) =>
  new RegExp(`^(?:${matcher.tool ?? '.*'})$`, 'i').test(call.tool) &&
  (matcher.input === undefined || new RegExp(matcher.input, 'i').test(JSON.stringify(call.input)))

/** A glob as a pattern over a path relative to the run's folder, read a token at a time. */
const globPattern = (glob) => {
  let pattern = ''
  for (let at = 0; at < glob.length; at += 1) {
    if (glob.startsWith('**/', at)) {
      pattern += '(?:.*/)?'
      at += 2
    } else if (glob.startsWith('**', at)) {
      pattern += '.*'
      at += 1
    } else if (glob[at] === '*') {
      pattern += '[^/]*'
    } else {
      pattern += glob[at].replace(/[.+^${}()|[\]\\?]/, '\\$&')
    }
  }
  return new RegExp(`^${pattern}$`)
}

/**
 * One check's verdict, with the evidence a reader needs to trust it.
 *
 * `files` is every file the run's folder holds, by relative path, with its
 * text; `commands` the exit codes of the grader's own commands, by `run`.
 */
export const judge = (check, { calls, commands = {}, files = new Map(), reply = '' }) => {
  switch (check.kind) {
    case 'before': {
      const first = calls.findIndex((call) => matches(call, check.first))
      const next = calls.findIndex((call) => matches(call, check.next))
      if (next === -1) {
        return { evidence: 'no call matches `next`', passed: false }
      }
      return first !== -1 && first < next
        ? { evidence: `call ${first + 1} before call ${next + 1}`, passed: true }
        : {
            evidence:
              first === -1
                ? 'no call matches `first`'
                : `call ${first + 1} came after call ${next + 1}`,
            passed: false,
          }
    }
    case 'after': {
      const last = calls.findLastIndex((call) => matches(call, check.last))
      const found = calls.findIndex(
        (call, at) => at > last && matches(call, check.call) && call.error !== true,
      )
      return found === -1
        ? { evidence: `no passing call after call ${last + 1}`, passed: false }
        : { evidence: `call ${found + 1} passed after call ${last + 1}`, passed: true }
    }
    case 'called': {
      const count = calls.filter((call) => matches(call, check.call)).length
      const passed = count >= (check.min ?? 1) && (check.max === undefined || count <= check.max)
      return { evidence: `${count} calls`, passed }
    }
    case 'file': {
      const pattern = new RegExp(check.pattern, check.flags ?? 'i')
      const glob = globPattern(check.glob)
      const holding = [...files].filter(([path, text]) => glob.test(path) && pattern.test(text))
      const present = check.present ?? true
      return {
        evidence:
          holding.length === 0 ? 'in no file' : `in ${holding.map(([path]) => path).join(', ')}`,
        passed: present ? holding.length > 0 : holding.length === 0,
      }
    }
    case 'files': {
      const glob = globPattern(check.glob)
      const count = [...files.keys()].filter((path) => glob.test(path)).length
      return {
        evidence: `${count} files`,
        passed: count >= (check.min ?? 1) && (check.max === undefined || count <= check.max),
      }
    }
    case 'reply': {
      const passed = new RegExp(check.pattern, check.flags ?? 'im').test(reply)
      return { evidence: passed ? 'the reply matches' : 'the reply does not match', passed }
    }
    case 'command': {
      const code = commands[check.run]
      return {
        evidence: code === undefined ? 'not run' : `exited ${code}`,
        passed: code === (check.exit ?? 0),
      }
    }
    default:
      throw new Error(`skill-grades: no check kind called \`${check.kind}\``)
  }
}

/** Every check of a case, judged, and the share passed in each phase. */
export const grade = (checks, facts) => {
  const verdicts = checks.map((check) => ({
    name: check.name,
    phase: check.phase,
    ...judge(check, facts),
  }))
  const phases = {}
  for (const one of verdicts) {
    phases[one.phase] ??= { passed: 0, total: 0 }
    phases[one.phase].total += 1
    phases[one.phase].passed += one.passed ? 1 : 0
  }
  return {
    passed: verdicts.filter((one) => one.passed).length,
    phases,
    total: verdicts.length,
    verdicts,
  }
}
