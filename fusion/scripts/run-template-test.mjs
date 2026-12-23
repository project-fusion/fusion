#!/usr/bin/env node
/**
 * Installs the packages the way a consumer would, from outside the workspace.
 *
 * Every other check in this repository runs *inside* it, where bun links each
 * package from disk and every import resolves whatever the manifest says. That
 * is the one condition under which packaging faults cannot be seen. A missing
 * `files` entry, a subpath declared in `exports` that points at a file the build
 * does not emit, a `types` written after `default`, a `workspace:*` that was
 * never rewritten: all of them work here, all of them are a broken install
 * somewhere else, and the first report is from whoever tried to use it.
 *
 * So this packs what would be published, installs the tarballs into a scratch
 * project **outside the repository**, and asks the questions a consumer's build
 * asks:
 *
 * - **Does every declared export resolve to a file that exists?** Wildcards are
 *   expanded against what actually shipped rather than assumed, because `./*`
 *   claiming every subdirectory of `dist` is exactly the claim that goes stale.
 * - **Does TypeScript see types, from outside?** Run against the installed
 *   packages under `bundler` resolution, which is what a consumer's build uses.
 *
 *   Measured, so that it is not claimed to catch more than it does: reversing
 *   `types` and `default` in an `exports` condition does *not* fail here. When
 *   no `types` condition matches, TypeScript falls back to a declaration file
 *   sitting beside the JavaScript it resolved, and `tsc` emits `index.d.ts`
 *   next to `index.js` for every package in this repo. The ordering rule is
 *   still right and is still
 *   enforced by `fusion x workspace`'s `publishable`, but it is fatal only where declarations do
 *   not sit beside their runtime files, which is a build layout we do not have.
 *   What this catches is a subpath that resolves to nothing at all.
 * - **Do those types hold up in an app that checks library types?** The same
 *   imports again with `skipLibCheck` off, on two TypeScript versions, with
 *   every optional peer installed. An app that sets it there fails on any
 *   declaration of ours that contradicts itself, and the pass above cannot see
 *   one.
 * - **Did anything unpublished come along?** A published package depending on an
 *   internal one 404s here rather than in someone's CI.
 *
 * Outside the repository matters and is not incidental. A scratch directory
 * inside it is matched by the root `workspaces` globs, so bun would link the
 * source packages straight back in and every one of these questions would be
 * answered by the thing being tested.
 *
 * The browser smoke (`bun run smoke:examples`) is the other half and is not replaced:
 * it renders every example and can say a component throws on upgrade. It runs
 * against source. This runs against the tarball.
 *
 * **Two sources, same questions.** By default it packs the working tree, which
 * is the pre-flight: a version cannot be unpublished, so the tarball is
 * interrogated before it leaves. Given `--registry-tag next` it installs the
 * published packages instead, which is the staging test proper: whatever
 * promotion is about to point `latest` at, asked from the outside, over the
 * network, exactly as a consumer would get it.
 *
 *   bun run smoke:template
 *   bun run smoke:template --domain helix --registry-tag next
 *   bun run smoke:template --domain helix --registry-tag next --version 1.4.0
 */
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { argument } from '@fusion.dev/scripts/argv'
import { domainOf, manifests, publishes, root } from '@fusion.dev/scripts/workspace'

const run = (command, args, cwd) =>
  execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const only = argument('domain')
const registryTag = argument('registry-tag')
const expected = argument('version')

if (expected !== undefined && (only === undefined || registryTag === undefined)) {
  console.error("--version names one domain's release, so it needs --domain and --registry-tag.")
  process.exit(1)
}

const published = [...manifests()].filter(
  ([name, { manifest }]) =>
    domainOf(name) !== undefined &&
    publishes(manifest) &&
    (only === undefined || domainOf(name) === only),
)

/** Whether a package carries a binary for one platform, which is what `os` says. */
const platformed = (manifest) => manifest.os !== undefined

/** Whether that platform is this machine. */
const forHere = (manifest) =>
  manifest.os.includes(process.platform) && (manifest.cpu ?? [process.arch]).includes(process.arch)

/* Packed first, into the scratch tree, so nothing is written into the repo. */
const scratch = mkdtempSync(join(tmpdir(), 'helix-template-'))
const tarballs = join(scratch, 'tarballs')
mkdirSync(tarballs)

const problems = []
const packed = []
const dependencies = {}

/* One directory per package, so the tarball is found rather than named. `bun pm
   pack` derives the filename from the scope, the name and the version, and a
   guess at it would be a second copy of that rule. */
for (const [name, { directory }] of registryTag === undefined ? published : []) {
  /* **"Nothing to pack" is a build that did not run, so it can only be asked of
     a package that builds.** `@fusion.dev/helix-cli` ships a checked-in
     `bin.mjs` and declares no `build` script, so `dist` is not missing: it was
     never going to exist, and the guard rejected the package before anything
     could look at it. */
  const own = JSON.parse(readFileSync(join(root, directory, 'package.json'), 'utf8'))
  if (
    own.scripts?.build !== undefined &&
    !existsSync(join(root, directory, 'dist')) &&
    !existsSync(join(root, directory, 'src'))
  ) {
    problems.push(`${directory}: nothing to pack. Run \`bun run build\` first.`)
    continue
  }
  const into = join(tarballs, name.replace('@', '').replace('/', '-'))
  mkdirSync(into, { recursive: true })
  try {
    run('bun', ['pm', 'pack', '--destination', into], join(root, directory))
  } catch (error) {
    problems.push(`${directory}: \`bun pm pack\` failed.\n${error.stderr ?? error.message}`)
    continue
  }
  const [file] = readdirSync(into)
  if (file === undefined) {
    problems.push(`${directory}: packed nothing.`)
    continue
  }
  dependencies[name] = `file:${join(into, file)}`
  packed.push(name)
}

if (problems.length > 0) {
  console.error(`Could not pack (${problems.length}):\n`)
  for (const problem of problems) {
    console.error(`  ${problem}\n`)
  }
  process.exit(1)
}

/* The consumer. Nothing in it is a workspace of anything. */
/* From the registry the dependency is the published range, and the tarballs are
   not built at all: the point is to ask for exactly what a consumer would get. */
if (registryTag !== undefined) {
  for (const [name, { manifest }] of published) {
    /* **Not asked for, which is the test.** A consumer installs the command
       and the package manager picks the platform package matching their `os`
       and `cpu` from its optional dependencies. So this one is checked once
       installed, and the others, which a consumer never gets, not at all. */
    if (platformed(manifest)) {
      if (forHere(manifest)) {
        packed.push(name)
      }
      continue
    }
    /* The version where one is given: `next` can have moved to a later release
       by the time a proof runs again, and that is not the one it answers for. */
    dependencies[name] = expected ?? registryTag
    packed.push(name)
  }
}

const project = join(scratch, 'project')
mkdirSync(project)

/** The version of a package the workspace has installed, so a probe pinned to it moves when the repository does. */
const installedVersion = (name) =>
  JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version

/* What the strict type pass below installs beside the packages: the two
   TypeScript versions it runs, React's types, which `types/jsx.d.ts` reads
   where a consumer has them, and every optional peer a published package
   declares. An entry such as `@fusion.dev/helix-graph/sigma` is typed against
   its peer, and an app that imports it has installed that peer, so checking it
   without one reports a fault no consumer meets. Beside `dependencies` and
   never in `overrides`, since nothing published depends on them. */
const optionalPeers = Object.fromEntries(
  published.flatMap(([, { manifest }]) =>
    Object.entries(manifest.peerDependencies ?? {}).filter(
      ([peer]) =>
        manifest.peerDependenciesMeta?.[peer]?.optional === true &&
        !peer.startsWith('@fusion.dev/'),
    ),
  ),
)
const typeTools = {
  ...optionalPeers,
  '@types/react': installedVersion('@types/react'),
  typescript: installedVersion('typescript'),
  'typescript-5': 'npm:typescript@5.9.3',
}

writeFileSync(
  join(project, 'package.json'),
  `${JSON.stringify(
    {
      dependencies: { ...dependencies, ...typeTools },
      name: 'template',
      ...(registryTag === undefined ? { overrides: dependencies } : {}),
      private: true,
      type: 'module',
      version: '0.0.0',
    },
    null,
    2,
  )}\n`,
)

/* **A public package reaches readers minutes after its publish.** Measured
   October 31, 2026, the first release after the packages went public: every
   package published, the install two seconds later found no `0.225.0` of
   `helix-cli`, and that version answered within four minutes. Cortex's platform
   packages arrived one at a time. So an install that names a version or tag the
   registry does not show yet is asked again, and one still missing at the deadline
   fails below as a package that did not ship. Only this: any other install error
   is real on its first answer.

   `--no-cache` on the retries, because bun keeps the packument it just read.

   **An optional dependency that is not there yet gives no error.** On October
   31, 2026, `cortex-cli@next` answered, its `linux-x64` package did not, and bun
   dropped that package and reported success. So `--version` waits for every
   package of the domain first, at that version and with the header bun sends,
   because the registry serves that shorter document separately. The last platform
   package of Cortex 0.4.0 took about eight minutes to show.

   **A tarball can lag its own listing.** On December 8, 2026, every package of
   Helix 0.262.0 showed in the registry's listing, and the install then got 404
   for the `helix-styles` and `helix-docs` tarballs, which answered 200 a few
   minutes later. The release stopped with the packages published under `next`
   and spent the number. So a 404 on a tarball is asked again too, within the
   same deadline.

   **Thirty minutes, from fifteen.** The next release, 0.263.0, failed the same
   way, and its `helix-cli-win32-x64` tarball took about 20 minutes to answer.
   The release job's `timeout-minutes` leaves room for the whole wait. */
const NOT_VISIBLE_YET = /No version matching|with tag "[^"]+" not found|\.tgz - 404/
const VISIBLE_WITHIN_MS = 30 * 60 * 1000
const installStarted = Date.now()

/* **The wait is almost all of this proof.** Measured over the releases of
   December 17, 2026: once every package shows, the install and the three type
   passes take 22 to 30 seconds, and the wait before it took 3 to 15 minutes, for
   whichever package the registry listed last, a different one each time. So the
   names are asked all at once, a name once shown is not asked again, and the
   question is repeated every five seconds rather than twenty. */
const notVisible = async (names) => {
  const shown = await Promise.all(
    names.map(async (name) => {
      const answer = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
        headers: { accept: 'application/vnd.npm.install-v1+json' },
        signal: AbortSignal.timeout(15_000),
      }).catch(() => undefined)
      const versions = answer?.ok ? (await answer.json()).versions : {}
      return versions?.[expected] !== undefined
    }),
  )
  return names.filter((_, index) => !shown[index])
}

if (expected !== undefined) {
  let missing = await notVisible(published.map(([name]) => name))
  let said = ''
  while (missing.length > 0) {
    if (Date.now() - installStarted > VISIBLE_WITHIN_MS) {
      console.error(
        `The registry did not show ${missing.length} packages within ${VISIBLE_WITHIN_MS / 60_000} ` +
          `minutes of asking:\n\n  ${missing.map((name) => `${name}@${expected}`).join('\n  ')}`,
      )
      process.exit(1)
    }
    /* Said when it changes, so a ten-minute wait is a few lines rather than a hundred. */
    const now = missing.map((name) => `${name}@${expected}`).join(', ')
    if (now !== said) {
      const waited = Math.round((Date.now() - installStarted) / 1000)
      console.log(`Waiting for the registry to show (${waited}s): ${now}`)
      said = now
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000))
    missing = await notVisible(missing)
  }
  console.log(
    `The registry shows all ${published.length} packages at ${expected}, ` +
      `${Math.round((Date.now() - installStarted) / 1000)}s after asking.`,
  )
}

const installFromRegistry = (again = false) => {
  try {
    run('bun', again ? ['install', '--no-cache'] : ['install'], project)
  } catch (error) {
    const missing = NOT_VISIBLE_YET.test(`${error.stdout ?? ''}${error.stderr ?? ''}`)
    if (registryTag === undefined || !missing || Date.now() - installStarted > VISIBLE_WITHIN_MS) {
      throw error
    }
    console.log('The registry does not show every package yet. Asking again in 20 seconds.')
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000)
    installFromRegistry(true)
    return
  }

  /* **An optional dependency whose tarball 404s gives no error either.** On
     December 18, 2026, Helix 0.309.0's `helix-cli-linux-x64` showed in the
     listing, the install three minutes after its publish got no tarball, and bun
     dropped the package and reported success. The tarball was whole when asked
     later, and the release stopped with the number spent. So a platform package
     for this machine that did not land is asked again, within the same deadline,
     from a clean install so the lockfile bun just wrote does not keep it out. */
  const absent = packed.filter((name) => !existsSync(join(project, 'node_modules', name)))
  if (registryTag === undefined || absent.length === 0) {
    return
  }
  if (Date.now() - installStarted > VISIBLE_WITHIN_MS) {
    return
  }
  console.log(
    `Installed without ${absent.join(', ')}, whose tarball may lag its listing. Asking again in 20 seconds.`,
  )
  rmSync(join(project, 'node_modules'), { force: true, recursive: true })
  rmSync(join(project, 'bun.lock'), { force: true })
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000)
  installFromRegistry(true)
}

try {
  installFromRegistry()
} catch (error) {
  console.error('The packages do not install together.\n')
  console.error(error.stdout ?? '')
  console.error(error.stderr ?? '')
  console.error(
    '\nA published package depending on one that is not published fails exactly here, ' +
      'which is the point: inside the workspace bun links it from disk and it resolves.',
  )
  process.exit(1)
}

/**
 * Every subpath a package publishes, resolved against what actually shipped.
 *
 * A wildcard is not enumerable from the pattern alone: `./*` mapping to
 * `./dist/*&#47;index.d.ts` claims a subpath per *directory* under `dist`, and
 * `./content/*` claims one per file. Guessing which from the shape of the entry
 * invents subpaths that were never exported, so each candidate is substituted
 * back into the target and kept only if the file it names is really there.
 */
function exported(installed, exports) {
  if (exports === undefined || typeof exports === 'string') {
    return [{ file: undefined, subpath: '.' }]
  }
  const keys = Object.keys(exports)
  if (keys.some((key) => !key.startsWith('.'))) {
    /* Conditions at the top level: the package exports its root and nothing else. */
    return [{ file: undefined, subpath: '.' }]
  }

  const found = []
  for (const key of keys) {
    const target = exports[key]
    const pattern = typeof target === 'string' ? target : (target?.types ?? target?.default)
    if (typeof pattern !== 'string') {
      continue
    }
    if (!key.includes('*')) {
      found.push({ file: pattern, subpath: key })
      /* **A condition set of its own names files too**, as a family's
         `react-native` set names its native entry, and each has to ship. */
      for (const [condition, nested] of Object.entries(
        typeof target === 'object' && target !== null ? target : {},
      )) {
        if (typeof nested === 'object' && nested !== null) {
          for (const file of Object.values(nested).filter((one) => typeof one === 'string')) {
            found.push({ condition, file, subpath: key })
          }
        }
      }
      continue
    }

    const prefix = pattern.split('*')[0]
    const base = join(installed, prefix.endsWith('/') ? prefix : dirname(prefix))
    if (!existsSync(base)) {
      continue
    }
    for (const entry of readdirSync(base)) {
      if (entry.startsWith('.')) {
        continue
      }
      const stems = [entry, entry.replace(/\.d\.ts$|\.[^.]+$/, '')]
      for (const stem of [...new Set(stems)]) {
        const file = pattern.replaceAll('*', stem)
        if (existsSync(join(installed, file))) {
          found.push({ file, subpath: key.replaceAll('*', stem) })
          break
        }
      }
    }
  }
  return found
}

const imports = []
/* The subpaths with a `react-native` set of their own, which a React Native
   project's TypeScript resolves under that condition. */
const native = []
/* Platform packages packed from a tree the release has not placed binaries in,
   which is every tree but a release's. Named in the result rather than passed
   over, and refused by `publish.mjs` if they ever reach it like this. */
const unplaced = []
for (const name of packed) {
  const installed = join(project, 'node_modules', name)
  if (!existsSync(installed)) {
    problems.push(
      registryTag === undefined
        ? `${name}: installed nothing. The tarball is not what the manifest describes.`
        : `${name}: installed nothing from the registry, within ${VISIBLE_WITHIN_MS / 60_000} minutes of asking. ` +
            'A platform package is optional, so bun skips one whose tarball does not answer.',
    )
    continue
  }
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
  if (expected !== undefined && manifest.version !== expected) {
    problems.push(`${name}: installed ${manifest.version}, and this proof is of ${expected}.`)
    continue
  }

  for (const field of ['dependencies', 'peerDependencies']) {
    for (const [dependency, range] of Object.entries(manifest[field] ?? {})) {
      if (String(range).startsWith('workspace:')) {
        problems.push(
          `${name}: ships \`${dependency}: ${range}\` in ${field}. The workspace protocol was ` +
            'never rewritten, so this cannot install anywhere but here.',
        )
        continue
      }
      /* `bun pm pack` reads a sibling's version from `bun.lock`, not from that
         sibling's manifest, so a release that stamps the manifests and packs
         without reinstalling pins every sibling at the previous version. It is
         silent, it is a broken install for everyone, and it looks exactly like
         a correct tarball from the inside. Lockstep is what makes it checkable:
         within a domain the two versions are one number, or the release is wrong. */
      if (domainOf(dependency) === domainOf(name) && range !== manifest.version) {
        problems.push(
          `${name}@${manifest.version} pins \`${dependency}@${range}\`, which is not the version ` +
            'being published. Lockstep says these are one number. `bun pm pack` takes it from ' +
            '`bun.lock`, so the release stamped the manifests and packed without running ' +
            '`bun install` in between.',
        )
      }
    }
  }

  /* **A platform package promises a file**, and neither a module nor a command:
     the command is the package that depends on it. So what is checked is the
     file, and that it runs and says this version where this machine can run it. */
  if (platformed(manifest)) {
    const [file] = manifest.files ?? []
    const binary = file === undefined ? undefined : join(installed, file)
    if (binary === undefined || !existsSync(binary)) {
      if (registryTag === undefined) {
        unplaced.push(name)
      } else {
        problems.push(`${name}: installed from the registry with no \`${file}\` in it.`)
      }
      continue
    }
    if (forHere(manifest)) {
      let said = ''
      try {
        said = run(binary, ['--version'], project).trim()
      } catch (error) {
        said = String(error.stderr ?? error.message).trim()
      }
      if (!said.endsWith(` ${manifest.version}`)) {
        problems.push(`${name}: \`${file} --version\` says \`${said}\`, not ${manifest.version}.`)
      }
    }
    continue
  }

  /* **A binary is not a module, and probing it as one invents a promise the
     package never made.** `@fusion.dev/helix-cli` once shipped `bin.mjs` and
     nothing else (no `exports`, no `main`, no `types`), so the probe wrote
     `import * as m from '@fusion.dev/helix-cli'` and TypeScript answered
     TS2307. That read as a packaging fault and was the manifest being correct.
     What a package with a `bin` promises is the file, so that is what is
     checked, whatever else it exports. */
  const binaries = new Set(
    Object.values(manifest.bin ?? {}).map((file) => file.replace(/^\.\//, '')),
  )
  for (const [command, file] of Object.entries(manifest.bin ?? {})) {
    if (!existsSync(join(installed, file))) {
      problems.push(
        `${name}: declares the \`${command}\` binary as \`${file}\`, which did not ship. ` +
          'Named in `bin` and missing from `files`, most likely.',
      )
    }
  }
  const importable = ['exports', 'main', 'module', 'types'].some(
    (field) => manifest[field] !== undefined,
  )
  if (!importable) {
    if (manifest.bin === undefined) {
      problems.push(
        `${name}: publishes no module surface and no binary, so nothing in it is reachable.`,
      )
    }
    continue
  }

  for (const { condition, file, subpath } of exported(installed, manifest.exports)) {
    if (file !== undefined && !existsSync(join(installed, file))) {
      problems.push(
        `${name}: exports \`${subpath}\`${condition ? ` under \`${condition}\`` : ''} as ` +
          `\`${file}\`, which did not ship. Declared in \`exports\` and missing from \`files\`, ` +
          'most likely.',
      )
      continue
    }
    /* Resolved under its own condition by the probe below, once per subpath. */
    if (condition !== undefined) {
      const specifier = `${name}/${subpath.slice(2)}`
      if (condition === 'react-native' && !native.includes(specifier)) {
        native.push(specifier)
      }
      continue
    }
    /* Only what TypeScript can be asked about. Content and stylesheets are
       resolved by a bundler, and their existence above is the whole check. A
       subpath that is the package's own binary is exported so a script can
       find the file, and is no module to import. */
    if (file !== undefined && binaries.has(file.replace(/^\.\//, ''))) {
      continue
    }
    if (file === undefined || /\.(m?js|m?ts|d\.ts)$/.test(file)) {
      imports.push(subpath === '.' ? name : `${name}/${subpath.slice(2)}`)
    }
  }
}

/* TypeScript is what reads `exports` conditions in order, so it is what fails
   on a `types` written after `default`. Nothing else in CI asks from outside. */
writeFileSync(
  join(project, 'probe.ts'),
  `${imports.map((specifier, index) => `import * as m${index} from '${specifier}'`).join('\n')}\n` +
    `export const loaded = [${imports.map((_, index) => `m${index}`).join(', ')}]\n`,
)
writeFileSync(
  join(project, 'tsconfig.json'),
  `${JSON.stringify(
    {
      compilerOptions: {
        module: 'esnext',
        moduleResolution: 'bundler',
        noEmit: true,
        skipLibCheck: true,
        strict: true,
        target: 'es2022',
        types: [],
      },
      include: ['probe.ts'],
    },
    null,
    2,
  )}\n`,
)

try {
  run('bunx', ['--bun', 'tsc', '-p', 'tsconfig.json'], project)
} catch (error) {
  problems.push(
    'TypeScript cannot resolve the installed packages the way a consumer would:\n' +
      `${(error.stdout ?? error.message).trim().split('\n').join('\n    ')}`,
  )
}

/* **The same imports with `skipLibCheck` off, as an app that checks library
   types compiles them.** The pass above asks only whether types resolve, so a
   declaration that contradicts itself, such as an accessor overriding a field,
   passes it and fails every such app. Run on the workspace's TypeScript and on
   the last 5.x, the two lines a consumer is likely to be on, with the optional
   peers installed above. The `/vue` and `/svelte` entries are left out: they
   are typed against frameworks no package declares as a peer, which only their
   apps install, and the templates type-check them there. */
const strict = imports.filter((specifier) => !/\/(vue|svelte)$/.test(specifier))
writeFileSync(
  join(project, 'strict.ts'),
  `${strict.map((specifier, index) => `import * as m${index} from '${specifier}'`).join('\n')}\n` +
    `export const loaded = [${strict.map((_, index) => `m${index}`).join(', ')}]\n`,
)
writeFileSync(
  join(project, 'tsconfig.strict.json'),
  `${JSON.stringify(
    {
      compilerOptions: {
        module: 'esnext',
        moduleResolution: 'bundler',
        noEmit: true,
        skipLibCheck: false,
        strict: true,
        target: 'es2022',
        types: [],
      },
      include: ['strict.ts'],
    },
    null,
    2,
  )}\n`,
)
/**
 * The errors `tsc` reports in Helix's own declarations or in the probe, each
 * with the lines that continue it.
 *
 * **A peer's own declarations are its own.** Playwright's types need Node's,
 * and sigma's name an `events` module with no types, so a strict pass with the
 * peers installed reports both, and an app with `@types/node` meets neither.
 * They are not faults this repository can fix, and reporting them would make
 * the pass fail on every run until someone learned to ignore it.
 */
const ownErrors = (output) => {
  const errors = []
  for (const line of output.trim().split('\n')) {
    if (/^\S.*\(\d+,\d+\): error TS\d+/.test(line)) {
      errors.push([line])
    } else if (errors.length > 0 && /^\s/.test(line)) {
      errors.at(-1).push(line)
    }
  }
  return errors
    .filter(
      ([first]) =>
        !first.startsWith('node_modules/') || first.startsWith('node_modules/@fusion.dev/'),
    )
    .map((lines) => lines.join('\n'))
}

for (const [label, command, args] of [
  [`TypeScript ${typeTools.typescript}`, join(project, 'node_modules', '.bin', 'tsc'), []],
  ['TypeScript 5.9.3', 'node', [join(project, 'node_modules', 'typescript-5', 'bin', 'tsc')]],
]) {
  try {
    run(command, [...args, '-p', 'tsconfig.strict.json'], project)
  } catch (error) {
    const ours = ownErrors(error.stdout ?? error.message)
    if (ours.length > 0) {
      problems.push(
        `${label} finds errors in the installed packages' own types, with \`skipLibCheck\` off:\n` +
          `    ${ours.join('\n').split('\n').join('\n    ')}`,
      )
    }
  }
}

/* **The same subpaths as a React Native project asks for them**, under the
   `react-native` condition Expo's `tsconfig.base` sets, so each resolves to its
   native declarations rather than to the web's. */
if (native.length > 0) {
  writeFileSync(
    join(project, 'probe-native.ts'),
    `${native.map((specifier, index) => `import * as n${index} from '${specifier}'`).join('\n')}\n` +
      `export const loaded = [${native.map((_, index) => `n${index}`).join(', ')}]\n`,
  )
  writeFileSync(
    join(project, 'tsconfig.native.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          customConditions: ['react-native'],
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          skipLibCheck: true,
          strict: true,
          target: 'es2022',
          types: [],
        },
        include: ['probe-native.ts'],
      },
      null,
      2,
    )}\n`,
  )
  try {
    run('bunx', ['--bun', 'tsc', '-p', 'tsconfig.native.json'], project)
  } catch (error) {
    problems.push(
      'TypeScript cannot resolve the native entries the way a React Native project would:\n' +
        `${(error.stdout ?? error.message).trim().split('\n').join('\n    ')}`,
    )
  }
}

if (problems.length > 0) {
  console.error(`The published packages do not work when installed (${problems.length}):\n`)
  for (const problem of problems) {
    console.error(`  ${problem}\n`)
  }
  console.error(`  Scratch project left at ${project}\n`)
  process.exit(1)
}
console.log(
  `template: ${packed.length} packages installed from ` +
    (registryTag === undefined ? 'freshly packed tarballs' : `the registry at \`${registryTag}\``) +
    `, outside the workspace, ${imports.length} exported subpaths resolve with types` +
    (native.length === 0 ? '' : `, ${native.length} of them under \`react-native\` too`) +
    `, and ${strict.length} type-check with \`skipLibCheck\` off on TypeScript ${typeTools.typescript} and 5.9.3` +
    (unplaced.length === 0
      ? ''
      : `. ${unplaced.length} platform packages hold no binary, which a release places: ` +
        unplaced.join(', ')),
)
