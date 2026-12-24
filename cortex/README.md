# cortex/

**Cortex** records your notes, distills them into facts, answers questions from
the facts, and traces each answer to the notes it came from. The memory is a file
on your machine, and you can share facts with your team.

```bash
npm install --global @fusion.dev/cortex-cli
cortex ingest notes/monday.md
cortex consolidate
cortex ask "When does the release ship?"
```

The [quickstart](docs/content/quickstart.mdx) sets up the two local models these
use, and [Sharing Memory with Your Team](docs/content/team-memory.mdx) covers
`cortex login`.

Packages are flat inside this folder, one directory each, the same arrangement
`helix/` uses.

| Package | Publishes as | What it is |
|---|---|---|
| `cli` | `cortex-cli` | the `cortex` command |
| `core` | none | the substrate itself |
| `defense` | none | the memory defense test set, which `cortex defense` runs |
| `docs` | `cortex-docs` | the documentation as content, versioned with Cortex |
| `engram` | none | the memory store |
| `extract` | none | typed extraction |
| `provider` | none | the model clients, one per API |
| `recall` | none | context assembly |
| `server` | none | the HTTP service behind Cortex for Teams, over shared Postgres stores |
| `trace` | none | provenance capture |

`cli` and `docs` publish today, and the release stamps their numbers into the
manifests. The crates are not on the registry yet and rest at `0.0.0-dev`,
because nothing stamps them.

**Versioning is per domain, not per repository.** `cortex-v*` tags allocate
Cortex's versions and `helix-v*` allocate Helix's, so a release of either does
not wait on the other. That is why a documentation package carries the version of
the thing it documents.

Conventions for this folder are in [CONVENTIONS.md](CONVENTIONS.md), and they load
automatically for work under `cortex/**`.
