#!/usr/bin/env node
/**
 * `fusion` for a caller that reaches it through npm rather than through cargo.
 *
 * **The binary is Rust and half this repository is not**, so the checks that
 * call it are `bun run` lines in a manifest and the people running them have
 * node on their path and may not have cargo. This resolves a built binary,
 * builds one if it can, and says exactly what is missing if it cannot.
 *
 * **Resolution order, and each step is there for a reason.** `FUSION_BIN` first,
 * because a caller that knows better should not have to argue. Then the cargo
 * target directory, release before debug, honoring `CARGO_TARGET_DIR` because a
 * shared target is common and guessing `./target` would miss it. Then whatever
 * is on `PATH`, which is what an installed binary looks like, named out loud
 * because it is about to answer questions about a tree it was not built from.
 * Only then a build, and only when cargo is present.
 *
 * **A build is a fallback and not the plan.** It happens once, prints that it
 * is happening, and a CI pipeline that has already run `cargo build` never
 * reaches it. What it replaces is the failure this shim exists to prevent: a
 * check that dies with `spawn fusion ENOENT` and tells a reader nothing about
 * which of the four possible causes they have.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CRATE = resolve(HERE, '..')
const WORKSPACE = resolve(CRATE, '../..')
const NAME = process.platform === 'win32' ? 'fusion.exe' : 'fusion'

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
      `fusion: nothing is built in this checkout yet, so this builds the whole workspace first,\n` +
        '  about 4 GB and several minutes. Point `FUSION_BIN` at a built binary to skip it, or set\n' +
        '  `FUSION_CARGO` to a command that queues builds.',
    )
  }
}

/** This file, resolved, which is what the `PATH` entry has to not be. */
const SELF = realpathSync(fileURLToPath(import.meta.url))

/**
 * The first `fusion` on `PATH`, resolved through its symlinks, or undefined.
 *
 * **Walked rather than spawned, because the spawn is the bug.** Probing with
 * `spawnSync('fusion', ['--version'])` asks `PATH` to answer, and under
 * `bun run` the first answer is `node_modules/.bin/fusion`, which is a symlink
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
const onPath = () => {
  const extensions = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (directory === '') {
      continue
    }
    for (const extension of extensions) {
      const candidate = join(directory, NAME + extension)
      if (!existsSync(candidate)) {
        continue
      }
      /* Through the symlink, so `node_modules/.bin/fusion` is recognized as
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
      if (real === SELF) {
        continue
      }
      return real
    }
  }
  return undefined
}

const run = (binary) => {
  const { status, error } = spawnSync(binary, process.argv.slice(2), { stdio: 'inherit' })
  /* A status means it ran. Bun sets `error` on any exit but zero, to a
     `SystemError` reading "null", so asking `error` alone reported every failed
     check as a binary that would not start, and exited 70 for its 1. */
  if (error && status === null) {
    console.error(`fusion: could not run \`${binary}\`: ${error.message}`)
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
   features per selection, so alternating `-p fusion-cli` with the workspace
   recompiled on every switch, about a second each, where asking for the same
   selection twice is 0.14s. `FUSION_BIN` still outranks everything, and a checkout
   with no cargo falls through to whatever is already built. */
if (process.env.FUSION_BIN === undefined && hasCargo()) {
  sayIfCold()
  const fresh = spawnSync(CARGO, ['build', ...SELECTION, '--quiet'], {
    cwd: WORKSPACE,
    stdio: 'inherit',
  })
  if (fresh.status !== 0) {
    console.error('fusion: the build failed, so there is nothing current to run.')
    process.exit(fresh.status ?? 70)
  }
  const current = join(target, 'debug', NAME)
  if (existsSync(current)) {
    run(current)
  }
}

const found = process.env.FUSION_BIN ?? built()
if (found && existsSync(found)) {
  run(found)
}

/* `PATH`, which is what an installed binary looks like. Resolved rather than
   probed: see `onPath`, where the probe this used to do is what recursed. */
const installed = onPath()
if (installed) {
  /* **Say which binary this is before running it.** Getting here means no
     `target/` and no cargo, so what runs is whatever some earlier install left
     on the path, and it answers about this tree while knowing nothing about it.
     Measured 14 Sep 2026 in a fresh clone: a `~/.cargo/bin/fusion` from August
     read the configuration file under its previous name and reported "no
     configuration", which reads as a fault in the checkout and is a fault in
     the binary that was asked.

     It still runs, because an installed binary is the only one there is and
     refusing would leave a machine with no Rust unable to run any check at all.
     What changes is that the answer is attributed. */
  console.error(
    `fusion: nothing built here, so running \`${installed}\` from PATH.\n` +
      '  It was not built from this checkout and need not agree with it.\n' +
      '  Install a Rust toolchain to build the one this tree defines, or point\n' +
      '  `FUSION_BIN` at the binary to run.',
  )
  run(installed)
}

if (!hasCargo()) {
  console.error(
    'fusion: no binary and no cargo.\n\n' +
      `  Looked at: $FUSION_BIN, ${join(target, 'release', NAME)},\n` +
      `             ${join(target, 'debug', NAME)}, and \`${NAME}\` on PATH.\n\n` +
      '  Either install the binary, point `FUSION_BIN` at one, or install a Rust\n' +
      '  toolchain so this can build it.',
  )
  process.exit(69)
}

console.error(`fusion: no binary yet, building it once (cargo build ${SELECTION.join(' ')})`)
sayIfCold()
const build = spawnSync(CARGO, ['build', ...SELECTION], {
  cwd: WORKSPACE,
  stdio: 'inherit',
})
if (build.status !== 0) {
  console.error('fusion: the build failed, so there is nothing to run.')
  process.exit(build.status ?? 70)
}

const after = built()
if (!after) {
  console.error(
    `fusion: cargo reported success and produced no \`${NAME}\` under ${target}.\n` +
      '  That usually means a different target directory. Try `CARGO_TARGET_DIR`.',
  )
  process.exit(70)
}
run(after)
