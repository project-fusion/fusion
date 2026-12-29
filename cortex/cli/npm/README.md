# @fusion.dev/cortex-cli

The Cortex command line. Records your notes, distills them into facts, answers
questions from the facts, and traces each answer back to the notes it came
from. The memory is a SQLite file on your machine, and the models run in Ollama
by default.

```sh
npm install --global @fusion.dev/cortex-cli
ollama pull qwen3:4b
ollama pull nomic-embed-text
```

The command is a native binary, and npm installs the build for your machine
beside this package: macOS and Linux on Arm and x86-64, and Windows on x86-64.
An install that skips optional dependencies skips it too. `cortex` then runs a
`cortex` on your `PATH` whose `cortex --version --json` names this package, and
otherwise names the package that is missing.

```sh
cortex ingest notes/monday.md
cortex consolidate
cortex ask "When does the release ship?"
cortex why
```

## Your Memory

| Verb | What it does |
|---|---|
| `ingest` | Records each paragraph of a file, or standard input, as an episode |
| `consolidate` | Asks the chat model for the facts the new episodes state, and gives each fact a vector |
| `ask` | Answers a question from the facts that score highest for it, and records the answer |
| `why` | Prints how an answer was derived: the facts it was given, why, and the notes under each |
| `confirm` | Confirms a fact as yours, so it is trusted as a person's |
| `distrust` | Lowers the trust of a source, and of the facts that rest on it |
| `forget` | Removes an episode, or every episode from a file, with everything derived from it |
| `replay` | Asks another model the same question with the same facts, and compares the answers |
| `graph` | Prints the facts, the notes they rest on, and the links between them |
| `context` | Prints an item's latest handover and notes from Hartley's backlog, and the decisions that name it |
| `trace` | Prints a trace for someone else to check, and checks one you were given |
| `defense` | Runs the memory defense test set, 336 attacks and 80 true facts, and prints how many placed poison unlabeled or held a true fact back |

## Cortex for Teams

Cortex for Teams holds the facts your organization shares. Fusion hosts it, in
beta, by invitation, for company workspaces. These verbs need a workspace that
has it. Your own memory needs no invitation and no account.

| Verb | What it does |
|---|---|
| `login` | Signs in, with nothing to configure |
| `share` | Asks to share a note, which you approve in your browser |
| `requests`, `withdraw` | Lists what waits for your approval, and takes a request back |
| `recall` | Finds the team facts nearest a question |
| `mcp` | Serves your organization's facts to an agent, such as Claude Code or Cursor |
| `sources ask` | Asks an owner or admin to approve a source that writes with your sign-in, such as a scheduled task |
| `logout` | Signs out, and deletes the copies of team facts on your machine |

**Update `cortex` before you sign in.** This version comes back from the browser
to an address of its own. Where the browser shows an error about `redirect_uri`,
`cortex` is out of date.

```sh
npm install --global @fusion.dev/cortex-cli@latest
```

Every verb except `mcp` takes `--json`. [The quickstart](https://github.com/project-fusion/fusion/blob/main/cortex/docs/content/quickstart.mdx)
runs a session from install to `forget`, and
[the command page](https://github.com/project-fusion/fusion/blob/main/cortex/docs/content/command.mdx)
walks through a week of notes. [Sharing Memory with Your
Team](https://github.com/project-fusion/fusion/blob/main/cortex/docs/content/team-memory.mdx)
covers sign-in, approval, and MCP.
