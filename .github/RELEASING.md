# How a release happens

The workflows in `workflows/` implement this; the reasoning is here so a
contributor reads it once rather than in five headers.

## The model

**Staging is a dist-tag, not a version string.** Packages publish at their real
version under `next`; the template tests then install *that*, from the registry,
from outside the workspace; and promotion is `npm dist-tag add pkg@1.4.0 latest`,
which moves a pointer and builds nothing.

The alternative keeps being proposed and is refused: publish `0.0.1-staging`,
test it, then publish `0.0.1`. That second publish is a second build, so the
bytes users install are bytes no smoke test ever ran, and it cannot be undone,
because a version is permanent while a tag moves back.

**The tag is the record and the npm manifests carry a copy.** The number is
computed from the tag, stamped seconds before packing, and pushed back to `main`
by a GitHub App, which is the one thing in the pipeline that writes to a branch.
The crates rest at `0.0.0-dev` and nothing stamps them: a binary reports the
release it shipped in by reading the manifest npm installed beside it, which is
the same copy. The stamp-back writes the npm manifests and nothing else.

**Two tag prefixes, and they mean different things.** `helix-attempt-v1.4.0` is
pushed before publishing and says a number was spent. `helix-v1.4.0` is pushed
after promotion and says a release happened. Version computation reads both, so a
number is never handed out twice; everything else reads only the second.

Domains release independently, which is what per-domain lockstep means: a Cortex
fix must not bump the Helix docs to a version in which nothing about Helix
changed.

## The switch

`vars.PUBLISHING` is a repository variable with four states, ordered by how much
they permit:

| State | Effect |
|---|---|
| unset | Publishes nothing. Also means "nobody has set this yet" |
| `off` | Publishes nothing, and says a person decided |
| `experimental` | Previews and staging publish; nothing is promoted, so `latest` does not move |
| `on` | The whole pipeline runs and `latest` follows `main` |

A single ordered variable rather than one flag per workflow, because two flags
can disagree and somebody has to remember which of the four combinations is
meant.

**What it does not gate is version allocation**, because nothing is allocated
until the job runs at all. A skipped job burns no number and pushes no tag.

Set it in Settings → Secrets and variables → Actions → Variables. Nothing else
has to change and no commit is needed to flip it back.

## Subjects decide the bump

`release-intent.yml` reports what merging would release and fails on a subject
that is not conventional. It writes no labels: a reviewer wanting a different
bump edits the commit.

**The pull request title is checked as a subject too, because a squash merge
makes it one.** GitHub squashes under the sole commit's subject when a branch
holds one commit and under the title when it holds more, so a prose title reaches
`main` and parses as nothing. #76 merged that way: two `fix(helix)` commits
collapsed under `Release on docs, style and chore`, and the release was skipped
in silence.

A conventional title does not make a squash safe, only quiet in one fewer way. A
squash keeps one subject, so a branch spanning both domains still loses whichever
the title does not name.

**Which is why the repository merges by rebase only**, squash and merge commits
both off. A rebase replays every subject onto `main` individually, so nothing is
collapsed and the history stays linear. The title check is then a guard against
squash being turned back on rather than a fix for it.

## Experimental builds

Label a pull request `release:experimental` and, if its author may write to this
repository, it publishes under `exp-<number>`.

**The author, and the owner's approval.** The label and the author check live in
this workflow, and a branch can edit its own copy of it, so they stop a mistake,
while a branch that means to publish can remove them. The `experimental`
environment therefore requires the owner to approve each publish: a setting,
which no branch reaches. This said for months that required reviewers needed
Enterprise, which held while the repository was private and no longer does.

**The label stays, because npm is permanent.** Every run publishes every package
in the domains the branch touches, and a published version can be deprecated but never withdrawn. Authorship answers
who may publish a preview; the label answers whether this branch wants one.

**The branch's dependencies never run beside the publish identity.** `pack`
installs, builds, tests, and packs with a token that reads the repository, and
`publish` hands those tarballs to npm: [which job holds
what](#which-job-holds-what). `publish` still runs the branch's own copy of
`publish.mjs` and of the workflow, so the owner's approval is a statement about
the diff, and that is the residual risk. `pull_request`, not
`pull_request_target`: a fork gets no secrets on this event, so a fork's build
cannot publish whatever it is labeled.

## The binary

`@fusion.dev/helix-cli` is a launcher, and the `helix` it runs is Rust, so it
ships the way Biome and esbuild ship theirs. There's one package per platform,
each declaring the `os` and `cpu` it runs on and carrying the binary, and all of
them are optional dependencies of the command. npm installs the one that matches
and skips the rest.

| Package | Built on | Target |
|---|---|---|
| `helix-cli-darwin-arm64` | `macos-15` | `aarch64-apple-darwin` |
| `helix-cli-darwin-x64` | `macos-15` | `x86_64-apple-darwin`, cross-compiled |
| `helix-cli-linux-arm64` | `ubuntu-26.04-arm` | `aarch64-unknown-linux-musl` |
| `helix-cli-linux-x64` | `ubuntu-26.04` | `x86_64-unknown-linux-musl` |
| `helix-cli-win32-x64` | `windows-latest` | `x86_64-pc-windows-msvc` |

**`@fusion.dev/cortex-cli` ships `cortex` the same way**, with a
`cortex-cli-<platform>` package for each row above, built on the same runner
for the same target. Its launcher is `cortex/cli/npm/bin.mjs`.

**`helix visual` ships inside it.** The visual tests are a library crate,
`fusion-helix-visual`, that `fusion-helix-cli` links, and their capture driver
ships in `@fusion.dev/helix-cli` beside the shim, so there is one binary and one
set of platform packages. `binaries.yml` takes the domain as an input and builds
the `fusion-<domain>-cli` crate.

**Built before the release computes its number, from the same tags.**
`binaries.yml` builds each platform, the release computes the number,
`place-binaries.sh` puts each binary in its package, and `publish.mjs` refuses a
platform package whose binary is missing, isn't executable, or reports another
version. The version is checked on the runner's own platform and, before upload,
on every platform that can run its build.

**A binary reports the version it is shipped as, and one build serves many
releases.** It reads the `package.json` npm installed beside it, falling back to
the `0.0.0-dev` it was compiled at where there is none, so the release number is
no longer inside the file. That is what lets `binaries.yml` cache the five
binaries on a hash of the Rust alone: the number used to be in the key because it
was in the binary, and a release is always at a new number, so every release
rebuilt all five however little Rust had moved. Measured over four releases in
September 2026, that was about 53 billed minutes a release, over 40 of them
macOS, for a build whose output was what the last one had already produced.

The proof moved with it. `binaries.yml` copies each binary next to a manifest at
the version being published and asks it there, because the bare file reports only
what it was compiled at; `publish.mjs` asks the real platform package, after the
release has stamped it, which is the arrangement a consumer installs.

**Each binary ships with the licenses of the crates in it.** Where it builds a
binary, `binaries.yml` runs `fusion/scripts/crate-licenses.mjs`, which lists every
crate linked for that target and writes the license text of each, with those of
the Rust standard library, to `THIRD-PARTY-NOTICES.txt`. The file is cached and
uploaded with the binary, and `place-binaries.sh` and `publish.mjs` refuse a
platform package without it. `@fusion.dev/helix-theme` ships one for its
WebAssembly, which `bun run gen:wasm` writes with the module.

A crate that carries no license text fails the build, on the pull request that
adds it. Copy the text from the crate's repository into `fusion/licenses`, and
name the crate in `fusion/scripts/lib/crate-notices.mjs`.

**A Linux binary is static**, linked against musl, so one file runs on a glibc
distribution and on Alpine alike, and the packages declare no `libc`.

**A release whose binaries did not build refuses in its first step**, before
a number is allocated. The other domain's release in the same run goes ahead.

**Nothing in a checkout needs them.** The files are gitignored, and the shim runs
the cargo target's build before a platform package's, so a checkout runs what it
built.

`npm create @fusion.dev/helix-app` is `@fusion.dev/create-helix-app`, which
depends on the command and the templates and runs `helix new` on them. It's
scoped because `create-helix-app` on npm belongs to an unrelated project.

## A new package

**Trusted publishing cannot publish a package the first time.** npm attaches a
publisher to a package rather than to a scope, and OIDC can't create one. A
release that reached a new package would publish every package before it and
stop, leaving the domain half out under `next` and a number spent. So the release
asks the registry first, before allocating anything, and refuses with the names.

The first publish is a person's, once, from a machine that is logged in:

```sh
bun run build
node fusion/scripts/publish.mjs --domain helix --bootstrap
bun run trust --apply
```

`--bootstrap` publishes only the packages the registry has never seen, at the
resting `0.0.0-dev` under `exp-0`. A pre-release spends no number and nothing
resolves to it by asking for a range, so a platform package can go out as a
placeholder without its binary. `trust --apply` then registers both release
workflows for every package. Then turn on "Allow npm dist-tag" for each new package
in its settings on npmjs.com, for `release.yml`. The command prints the addresses.
After that the release publishes them like any other.

An experimental release doesn't preflight. A new package stops it at that package,
which spends no number.

## A held domain

**A domain that is not on the registry yet is held, and the release leaves it
out.** `held` in `fusion.json` maps each such domain to the reason:

```json
"held": {
  "<domain>": "Not on the registry yet. ..."
}
```

`resolve-intent.sh` passes the names to `bump.mjs --held`, which drops them from
the intent, so `release.yml` gives a held domain no version job, no binaries and
no leg, and spends no number. `stamp-experimental.sh` does the same for a
preview, and `report-intent.sh` says on the pull request that the domain is
held. Everything else is unchanged: `verify` builds and tests the domain on
every push, and `binaries.yml` builds its binary on a pull request that could
break it.

**Its subjects stay in the window.** The range runs from the domain's last
release, so the first merge after the hold is lifted releases every commit that
merged while it was held, at the highest bump they ask for. A held domain with
no tag starts from `0.0.0`, so a `feat` makes its first release `0.1.0`.

`fusion x workspace`'s `publishable` fails on a name under `held` that is not in
`domains`, since a misspelled entry holds nothing back, and on an entry with no
reason. `bump.spec.mjs` asserts a held domain gets no leg and that each script
reads the list.

**Lifting the hold** is three steps, in order:

1. Publish the placeholders, once, from a machine that is logged in to npm:
   `bun run build`, then
   `node fusion/scripts/publish.mjs --domain <domain> --bootstrap`.
2. Register trusted publishing for them: `bun run trust --apply`. Turn on "Allow
   npm dist-tag" at each address it prints.
3. Delete the domain's entry under `held` in `fusion.json`. Merging that
   change releases the domain, because the intent reads `fusion.json` from the
   merged tree and the domain's earlier subjects are still in its window.

Holding a domain again is the reverse: add the entry back. Nothing published is
withdrawn, and the next releasing merge leaves the domain out.

## The scripts

Anything longer than a few lines lives in `scripts/` rather than inline, so it
can be read, and so its reasoning sits with the code rather than above the step.

| Script | What it does |
|---|---|
| `resolve-intent.sh` | What merging this commit releases, per domain |
| `report-intent.sh` | Checks every subject on a pull request and reports the bump |
| `record-release.sh` | Tags the release and builds its notes |
| `stamp-manifests.sh` | Writes the published version back into the manifests |
| `stamp-experimental.sh` | Stamps a preview version into every domain a branch touches |
| `comment-install.sh` | Comments on the pull request with how to install it |
| `place-binaries.sh` | Puts each built `helix` or `cortex` in its platform package, executable, with its licenses |
| `touched.sh` | Whether a push can reach the browser, so `verify` can skip |

## Why the range runs from the tag

`release.yml`'s `intent` job reads what a merge releases from the subjects it
brought, never from a label: a second machine-readable channel for one fact is a
second place for it to be wrong, and the copy that is not in the commit is the
one that drifts.

**The range runs from the domain's last release, not from this merge.** A
merge-shaped range reads only what one merge carried, so a release that skips or
fails orphans those commits: nothing later looks at them again and the work ships
in no version. Two `feat(helix)` subjects, the templates package and `helix new`,
sat on `main` unreleased behind `helix-v0.0.10` for exactly that reason.

From the tag, the window is whatever has not shipped yet, so a skipped release is
picked up by the next push and a release that succeeds closes the window behind
it. `fetch-depth: 0` and the tags, because the range is the point: a shallow
clone reports no tags and every domain looks like its first release.

## A burst of merges ships as one release

Releases run one at a time, in one `concurrency` group with
`cancel-in-progress: false`. GitHub keeps at most one run waiting in a group: a
newer push cancels the run already waiting, before any of its jobs start, and
takes its place. So a release in progress is never canceled, and of a burst of
merges behind it only the newest runs. The range above is what makes that safe:
the newest run reads everything since the last release tag, the canceled run's
commits included, and spends one number for all of them.

Measured December 17, 2026: run 49997949324, for `289da34f`, was canceled with
no job started when `ca85daf3` was pushed, and run 49999142286 released Helix
and Cortex with that commit in both ranges.

## The App that writes to `main`

**A GitHub App, because the push has to be allowed and has to be seen.**
`GITHUB_TOKEN` cannot do this twice over: `main` requires a pull request, so a
direct push from it is declined before any check is consulted, and a branch it
pushes does not trigger workflows.

**What makes the App's push land is the ruleset, not the App.** Under classic
branch protection with the App in `bypass_pull_request_allowances` it was
rejected by two rules rather than one: *"Changes must be made through a pull
request"* and *"Required status check `verify` is expected"*. That list exempts
an actor from the pull request requirement and from nothing else, so `[skip ci]`
made the rejection certain. `main` is governed by a ruleset now, where a bypass
actor skips every rule in it, so moving `main` back to classic protection would
break the stamp step without touching any file here.

**The bypass is the cost and it is worth naming.** `version.mjs` refused to write
the version back precisely to avoid standing write access that outranks branch
protection. This is that access, narrowed as far as it goes: one App,
`contents: write` and nothing else, used by one step that runs only after a
version published, installed from the registry and promoted.

**Its key is a secret of `production` alone.** Only `allocate`, `publish`, and
`promote` in `release.yml` run in that environment, and `production` admits `main` alone, so no branch can mint the
token that bypasses `main`'s ruleset. The token is narrowed again where it is
minted, to `contents: write`. Visual baselines push onto branches with their own
App, `BASELINES_APP_ID` and `BASELINES_APP_PRIVATE_KEY`, which no ruleset lets
past: that workflow runs on any branch, so its key is within any branch's reach.

**`[skip ci]` because there is nothing here for CI to learn.** The push would
otherwise start `verify` on a commit whose entire content is version
fields and a lockfile the runner just produced. This is the one commit on `main`
that `verify` does not judge.

**The same marker on a pull request is a hazard, and `release-intent` now fails
on it.** The difference is who is writing and what is being suppressed: here it
is one bot push whose content is known, and there it is a contributor's head
commit suppressing the checks that were going to judge their own diff. GitHub
honors the markers anywhere in the head commit's message, body included, so on
September 2, 2026 a commit whose body *explained* the hazard suppressed every `verify`
run on its own pull request: no run, no error, a required check that never
reported, and BLOCKED. Four re-triggers carried the same message and failed the
same way, which reads as broken infrastructure rather than as the diff.

The check has to live in `release-intent` and can live nowhere else: that
workflow runs on `pull_request_target`, which the markers do not suppress, so it
is the only one that survives the thing it detects. Writing about the marker is
writing the marker, which is how this happened the first time, so describe it
rather than quoting it.

## Which job holds what

**A job that installs or builds holds no right to publish.** Any package in the
dependency tree can run code while it installs or builds, and `id-token: write`
is the right to publish every package that trusts the workflow. So the release is
five jobs, and the two sets do not meet:

| Job | Runs dependencies | Holds |
|---|---|---|
| `allocate` | No | npm identity, `contents: write` for the attempt tag |
| `pack` | Yes: installs, builds, and packs | `contents: read` |
| `publish` | No | npm identity |
| `prove` | Yes: installs what was published | `contents: read` |
| `promote` | No | npm identity, `contents: write` for the release, and the App's key |

The jobs without dependencies run Bun, Node, npm at a pinned version, and the
scripts in this repository, which import nothing from the registry. `promote`
rewrites `bun.lock` with `--lockfile-only --ignore-scripts`, which installs
nothing.

**What passes between them is checked, since `pack` and `prove` can say
anything.**

- The version comes from `allocate`, as a job output named for the domain. It is
  never read from an artifact, which any job in the run can write.
- `publish` reads each tarball itself, with `read-tarball.mjs`. It refuses one
  whose entries are not plain files under `package/`, or whose `package.json` is
  not this checkout's with the release's version. It then publishes a new tarball
  written from what it read.
- `prove` installs the version it was given by number, so a proof that runs again
  later cannot test a newer release.
- `promote` moves `latest` where `prove` finished with the version `allocate`
  gave.
- Jobs without dependencies download Bun each time. The other jobs keep it in
  the Actions cache, which any job on the branch can write.

**What this leaves.** A hostile dependency in `pack` can still change what goes
into a tarball, since it builds the tarball. It cannot publish another version or
reach a package outside the release. One that also runs in `prove` can say a
release is proved when it is not, so the proof finds mistakes and is no defense
against an attack.

**A failed job can be run again from GitHub.** `allocate` takes another number.
`publish` stops at the first package that is already on the registry, so choose
"Re-run all jobs", which allocates a new one. `prove` and `promote` go on with the
number they had, and `promote` refuses a version older than the domain's last
release.

## What packing needs

**`analyze` is on the critical path of packing**, and only since the manifests
stopped being tracked. `files` names `custom-elements.json` and the three
framework typings, and `build` does not produce them: turbo has `analyze`
depending on `build`, so a build alone leaves them absent and the tarball ships
without files its own manifest promises.

## How promotion authenticates

**The release holds no npm token.** Publishing and promotion both authenticate by
trusted publishing, and every package is public, so the preflight and the install
proof read without a credential.

**Promotion needs a permission that publishing does not.** Each package's trusted
publisher for `release.yml` needs "Allow npm dist-tag", which is off by default.
`npm trust github` has no flag for it, so a person turns it on in the package's
settings on npmjs.com. `bun run trust` prints the address of every package.

**A release checks that permission before it spends a number.** At the preflight,
`publish.mjs` adds and removes a `promote-check` tag on every package and refuses
with the name of each package that declines.

**The publish and the promotion have to find no credential.** A token in the
environment or in an `.npmrc` makes npm read itself as configured and skip the
exchange.

**Promotion runs only at `on`.** At `experimental` the version is published,
proved, and left at `next`: it exists, a consumer can install it by name, and
`latest` still points where it did. The number is already burnt by the attempt
tag, so stopping there costs nothing and repeats nothing.

**A failed promotion can leave some packages moved.** The step tries every
package, names each one that refused, and fails. The others stay on the new
version.

## Two traps in the runner setup

**Never add `registry-url` to `setup-node`.** Given one it writes an `.npmrc`
carrying `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}`. Nothing sets that
variable, so npm reads itself
as configured with a credential, stops before the OIDC exchange, publishes as
nobody, and the registry refuses the write. **A refused write is reported as a
404**, naming the package as if it did not exist, so it does not look like an
auth failure. The default registry is already npmjs.org, so the line buys nothing.

**npm has to be installed over the one Node ships.** `setup-node` installs
whatever npm comes with the Node it pins, and 22.20.0 ships npm 10.9.x, which
predates trusted publishing. `npm dist-tag` makes the exchange from 11.21.0, and
npm 12 needs Node 22.22.2. Without the explicit install the run reports an
authentication failure rather than naming a version, so it reads as a registry
problem and is a runner one.
