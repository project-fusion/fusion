#!/usr/bin/env node
/**
 * `helix` for a caller that reaches it through npm rather than through cargo.
 *
 * **A near-copy of `fusion/cli/npm/bin.mjs`, deliberately.** Sharing it would
 * put a file in the fusion domain on the publish path of a helix package, and
 * per-domain lockstep exists so a release of either does not wait on the other.
 * It is the same trade the two `Rule` types make, for the same reason.
 *
 * **The binary is Rust and half this repository is not**, so the checks that
 * call it are `bun run` lines in a manifest and the people running them have
 * node on their path and may not have cargo. This resolves a built binary,
 * builds one if it can, and says exactly what is missing if it cannot.
 *
 * **Resolution order, and each step is there for a reason.** `HELIX_BIN` first,
 * because a caller that knows better should not have to argue. Then, in a
 * checkout, the cargo target directory, release before debug, honoring
 * `CARGO_TARGET_DIR` because a shared target is common and guessing `./target`
 * would miss it. Then the binary npm installed beside this, which is what a
 * consumer has: after the target, so a checkout runs what it built rather than
 * a binary a release once placed. A consumer's target is never read: a `helix`
 * there is another program or an old build of ours, and the installed one is
 * the release they asked for. Then whatever is on `PATH` that says it is this
 * command line, named out loud in a checkout, because a binary from somewhere
 * else is about to answer questions about this tree. Only then a build, and
 * only in this repository, the one place there is a crate to build.
 *
 * **A build is a fallback and not the plan.** It happens once, prints that it
 * is happening, and a CI pipeline that has already run `cargo build` never
 * reaches it. What it replaces is the failure this shim exists to prevent: a
 * check that dies with `spawn fusion ENOENT` and tells a reader nothing about
 * which of the four possible causes they have.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CRATE = resolve(HERE, '..')
const WORKSPACE = resolve(CRATE, '../..')
const NAME = process.platform === 'win32' ? 'helix.exe' : 'helix'

const target = process.env.CARGO_TARGET_DIR
  ? resolve(process.env.CARGO_TARGET_DIR)
  : join(WORKSPACE, 'target')

/**
 * The most recently built binary, or undefined.
 *
 * **By modification time, not by profile.** Preferring release outright is the
 * obvious rule and it is a trap on a development machine: one `cargo build
 * --release` leaves an artifact that shadows every `cargo build` after it, so a
 * rule added an hour ago is not there and the command reports a smaller, older
 * truth without saying anything is wrong. Measured: a release binary two commits
 * behind reported nine rules against the debug build's twelve, and one of them
 * as counting nothing. On a CI runner only one profile exists and this is the
 * same answer either way.
 */
const built = () =>
  [join(target, 'release', NAME), join(target, 'debug', NAME)]
    .filter((path) => existsSync(path))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    .at(0)

/**
 * The platform package npm installed for this machine, named as they are
 * published: `@fusion.dev/helix-cli-darwin-arm64` and the rest.
 */
const PLATFORM = `@fusion.dev/helix-cli-${process.platform}-${process.arch}`

/**
 * The binary in this machine's platform package, or undefined.
 *
 * **One of several optional dependencies, and npm installs only the one whose
 * `os` and `cpu` match**, which is how Biome and esbuild ship a native binary
 * without a download of their own. Resolved as a module, so it is found
 * wherever the package manager put it, hoisted or not.
 */
const packaged = () => {
  let manifest
  try {
    manifest = createRequire(import.meta.url).resolve(`${PLATFORM}/package.json`)
  } catch {
    return undefined
  }
  const binary = join(dirname(manifest), NAME)
  return existsSync(binary) ? binary : undefined
}

/** Whether this is the repository's own copy, where there is a crate to build. */
const checkout = existsSync(join(CRATE, 'Cargo.toml'))

/** Whether cargo is on the path, asked once and cheaply. */
const hasCargo = () => spawnSync('cargo', ['--version'], { stdio: 'ignore' }).status === 0

/**
 * What a build here runs in place of `cargo`, where `FUSION_CARGO` names a
 * command, such as a wrapper that queues builds.
 *
 * **Several checkouts on one machine each build the whole workspace**, and run
 * together they filled a disk and the swap (December 8, 2026). A wrapper that
 * lets two run at once and holds the rest is how a machine like that keeps
 * them in line, and this build has to go through it as well. Unset, it is
 * `cargo`. Read by `fusion/cli/npm/bin.mjs` and `helix/cli/npm/bin.mjs` alike.
 */
const CARGO = process.env.FUSION_CARGO || 'cargo'

/**
 * Says so before a build with nothing to start from.
 *
 * **A checkout's first build is the whole workspace**: about 4 GB under
 * `target/` and several minutes, which a reader who ran one check did not
 * expect and a full disk does not forgive. After the first, a build is
 * incremental and quick, and this stays quiet.
 */
const sayIfCold = () => {
  if (!existsSync(join(target, 'debug', NAME))) {
    console.error(
      `helix: nothing is built in this checkout yet, so this builds the whole workspace first,\n` +
        '  about 4 GB and several minutes. Point `HELIX_BIN` at a built binary to skip it, or set\n' +
        '  `FUSION_CARGO` to a command that queues builds.',
    )
  }
}

/** This file, resolved, which is what the `PATH` entry has to not be. */
const SELF = realpathSync(fileURLToPath(import.meta.url))

/**
 * Each `helix` on `PATH`, in order, resolved through its symlinks.
 *
 * **Walked rather than spawned, because the spawn is the bug.** Probing with
 * `spawnSync('helix', ['--version'])` asks `PATH` to answer, and under
 * `bun run` the first answer is `node_modules/.bin/helix`, which is a symlink
 * to this file: the probe ran this shim, which had no built binary either, so
 * it probed `PATH` again. Nothing returns and nothing errors, because every
 * level is waiting on the level below it. Measured on a checkout with no
 * `target/`: 4,871 node processes before the machine stopped forking.
 *
 * `built()` answering first is why this was never seen. Any tree that has run
 * `cargo build` once takes the branch above and never reaches here, so the
 * trap is set for a fresh clone, which is what CI and a new contributor both
 * are.
 */
function* onPath() {
  const extensions = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  const seen = new Set()
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (directory === '') {
      continue
    }
    for (const extension of extensions) {
      const candidate = join(directory, NAME + extension)
      if (!existsSync(candidate)) {
        continue
      }
      /* Through the symlink, so `node_modules/.bin/helix` is recognized as
         this file rather than as an installed binary that happens to share a
         name. A path that cannot be resolved is not one to hand to `spawn`. */
      let real
      try {
        real = realpathSync(candidate)
      } catch {
        continue
      }
      /* Skipped and not given up on: an entry earlier in `PATH` being this file
         says nothing about a real one later in it, and returning here would
         make an installed binary invisible whenever a checkout was in front of
         it. */
      if (real === SELF || seen.has(real)) {
        continue
      }
      seen.add(real)
      yield real
    }
  }
}

/**
 * Set while this shim runs a `PATH` entry with `--version --json`, so a copy
 * of this shim run that way uses only the binary it has installed and never
 * searches `PATH` itself: two copies with no binary between them would
 * otherwise run each other without end.
 */
const PROBE = 'HELIX_SHIM_PROBE'

/**
 * Whether `binary` is this command line, read from what it prints for
 * `--version --json`.
 *
 * **The name proves nothing.** On Arch Linux `helix` is the Helix text editor,
 * and an old `cargo install` of this command line has none of the commands a
 * project runs now, such as `scan`. This command line prints its package's
 * name for `--version --json`. The editor exits with an error on `--json`, and
 * an older build prints its plain version line. Measured 10 Oct 2026 on an
 * Apple silicon laptop: 4 ms for this command line, and 2 ms for an old build.
 * The timeout ends a program that never exits.
 */
const ours = (binary) => {
  const asked = spawnSync(binary, ['--version', '--json'], {
    encoding: 'utf8',
    env: { ...process.env, [PROBE]: '1' },
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 2_000,
  })
  try {
    return JSON.parse(asked.stdout ?? '').package === '@fusion.dev/helix-cli'
  } catch {
    return false
  }
}

/**
 * What `helix visual` needs to start its capture driver: the runtime that ran
 * this shim, and the driver beside it. Set only where the caller has not set
 * them, so `HELIX_VISUAL_RUNTIME=node bun run helix visual test` still means
 * node.
 */
const DRIVER_ENV = {
  ...process.env,
  HELIX_VISUAL_DRIVER: process.env.HELIX_VISUAL_DRIVER ?? join(HERE, 'visual', 'driver.mjs'),
  HELIX_VISUAL_RUNTIME: process.env.HELIX_VISUAL_RUNTIME ?? process.execPath,
}

/**
 * What `helix new` reads: the `@fusion.dev/helix-templates` this package
 * depends on, at this package's version, named in `HELIX_TEMPLATES` where the
 * caller has not named another.
 *
 * **Resolved here, because node resolves a dependency the way it was
 * installed.** The binary walks up from where it runs for a `node_modules`
 * holding the templates, and `npx @fusion.dev/helix-cli new` runs from a
 * directory with none: npm installed the command and its dependencies in its
 * own cache. Under pnpm, or beside another version of the templates in a
 * project, that walk misses this package's copy as well.
 */
try {
  DRIVER_ENV.HELIX_TEMPLATES ??= dirname(
    createRequire(import.meta.url).resolve('@fusion.dev/helix-templates/templates.json'),
  )
} catch {
  /* Not installed, so the binary walks up for the templates and names the
     package when nothing has it. */
}

const run = (binary) => {
  const { status, error } = spawnSync(binary, process.argv.slice(2), {
    env: DRIVER_ENV,
    stdio: 'inherit',
  })
  /* A status means it ran. Bun sets `error` on any exit but zero, to a
     `SystemError` reading "null", so asking `error` alone reported every failed
     check as a binary that would not start, and exited 70 for its 1. */
  if (error && status === null) {
    console.error(`helix: could not run \`${binary}\`: ${error.message}`)
    process.exit(70)
  }
  process.exit(status ?? 70)
}

/**
 * What a build here asks cargo for: the selection `rs:build` and CI build, the
 * whole workspace. Kept in one place, so the build this runs and the build
 * `rs:build` runs unify the same features and neither undoes the other's work.
 */
const SELECTION = ['--workspace']

/* **In this repository, cargo is asked first, and asking is cheap.** A binary
   under `target/` is whatever the last build left, so after an edit to a rule,
   or a branch switch, this ran the old rules against the new tree: measured on
   14 Sep 2026, a checkout judged by a prose rule the branch did not have. So
   where there is a crate and a cargo, the build comes first and the debug
   binary it leaves is the one that runs.

   **`SELECTION`, the one `rs:build` and CI build.** Cargo unifies
   features per selection, so alternating `-p fusion-helix-cli` with the workspace
   recompiled on every switch, about a second each, where asking for the same
   selection twice is 0.14s. `HELIX_BIN` still outranks everything, and a checkout
   with no cargo falls through to whatever is already built, as a probe from
   another copy of this shim does: it waits two seconds for an answer. */
if (
  process.env.HELIX_BIN === undefined &&
  process.env[PROBE] === undefined &&
  checkout &&
  hasCargo()
) {
  sayIfCold()
  const fresh = spawnSync(CARGO, ['build', ...SELECTION, '--quiet'], {
    cwd: WORKSPACE,
    stdio: 'inherit',
  })
  if (fresh.status !== 0) {
    console.error('helix: the build failed, so there is nothing current to run.')
    process.exit(fresh.status ?? 70)
  }
  const current = join(target, 'debug', NAME)
  if (existsSync(current)) {
    run(current)
  }
}

const found = process.env.HELIX_BIN ?? (checkout ? built() : undefined) ?? packaged()
if (found && existsSync(found)) {
  run(found)
}

/* `PATH`, which is what an installed binary looks like, walked rather than
   searched by a spawn: see `onPath`, where a spawn of `helix` recursed. Each
   one found runs only once `ours` says it is this command line, and the
   others are named below, where the run gives up. */
const skipped = []
let installed
for (const candidate of process.env[PROBE] === undefined ? onPath() : []) {
  if (ours(candidate)) {
    installed = candidate
    break
  }
  skipped.push(candidate)
}
if (installed) {
  /* **In a checkout, say which binary this is before running it.** Getting here
     means no `target/`, no platform package and no cargo, so what runs is
     whatever some earlier install left on the path, and it answers about this
     tree while knowing nothing about it. Measured 14 Sep 2026 in a fresh clone:
     a `~/.cargo/bin/helix` from August read the configuration file under its
     previous name and reported "no configuration", which reads as a fault in
     the checkout and is a fault in the binary that was asked.

     It still runs, because an installed binary is the only one there is and
     refusing would leave a machine with no Rust unable to run any check at all.
     What changes is that the answer is attributed. Only in a checkout: for a
     consumer, a binary on `PATH` is the ordinary way to have one. */
  if (checkout) {
    console.error(
      `helix: nothing built here, so running \`${installed}\` from PATH.\n` +
        '  It was not built from this checkout and need not agree with it.\n' +
        '  Install a Rust toolchain to build the one this tree defines, or point\n' +
        '  `HELIX_BIN` at the binary to run.',
    )
  }
  run(installed)
}

/** The `helix` binaries on `PATH` that are some other program, named. */
const foreign = () => {
  if (skipped.length === 0) {
    return ''
  }
  const one = skipped.length === 1
  return (
    `\n\n  Not run, from PATH: ${skipped.map((path) => `\`${path}\``).join(', ')}.\n` +
    `  ${one ? 'Its output' : 'The output of each'} for \`--version --json\` does not name\n` +
    `  \`@fusion.dev/helix-cli\`, so ${one ? 'it is' : 'each is'} another program named helix, such\n` +
    '  as the Helix text editor, or a build of this command line from before that\n' +
    '  output.'
  )
}

/* Installed from the registry, with no platform package for this machine. A
   build would be `cargo build` in somebody else's project, for a crate that is
   not in it. */
if (!checkout) {
  console.error(
    `helix: no binary for ${process.platform} ${process.arch}.\n\n` +
      `  It comes in \`${PLATFORM}\`, an optional dependency of\n` +
      '  `@fusion.dev/helix-cli`, and it is not installed. Either this machine is not\n' +
      '  one there is a build for, or the install skipped optional dependencies\n' +
      '  (`--omit=optional`, `--no-optional`), in which case install again without it.\n' +
      `  \`HELIX_BIN\` names a binary to run instead.${foreign()}`,
  )
  process.exit(69)
}

if (!hasCargo()) {
  console.error(
    'helix: no binary and no cargo.\n\n' +
      `  Looked at: $HELIX_BIN, ${join(target, 'release', NAME)},\n` +
      `             ${join(target, 'debug', NAME)}, and \`${NAME}\` on PATH.\n\n` +
      '  Either install the binary, point `HELIX_BIN` at one, or install a Rust\n' +
      `  toolchain so this can build it.${foreign()}`,
  )
  process.exit(69)
}

console.error(`helix: no binary yet, building it once (cargo build ${SELECTION.join(' ')})`)
sayIfCold()
const build = spawnSync(CARGO, ['build', ...SELECTION], {
  cwd: WORKSPACE,
  stdio: 'inherit',
})
if (build.status !== 0) {
  console.error('helix: the build failed, so there is nothing to run.')
  process.exit(build.status ?? 70)
}

const after = built()
if (!after) {
  console.error(
    `helix: cargo reported success and produced no \`${NAME}\` under ${target}.\n` +
      '  That usually means a different target directory. Try `CARGO_TARGET_DIR`.',
  )
  process.exit(70)
}
run(after)
