#!/usr/bin/env node
/**
 * Publishes a domain, from tarballs, under a tag that is never `latest`.
 *
 * **What is packed is what is published.** Each package is packed once and that
 * exact file is handed to `npm publish`, rather than letting publish do its own
 * pack. It is the same tarball `bun run smoke:template` installed, byte for byte
 * and integrity hash for integrity hash, so "the tests passed" is a statement
 * about the artifact rather than about a build that preceded another build.
 *
 * With `--from`, each tarball is compressed again from what was checked, so its
 * contents are the packed ones and its hash can differ.
 *
 * **Promotion moves a tag, it does not republish.** Staging publishes at the
 * real version under `next`; promotion is `npm dist-tag add pkg@version latest`
 * and nothing is rebuilt. The obvious alternative, a `0.0.1-staging` version
 * promoted by publishing `0.0.1`, ships bytes to users that no smoke test ever
 * ran, because the second publish is a second build. It also cannot be undone:
 * promotion here is moving the tag back.
 *
 * **`bun install` must have run since the version was stamped.** `bun pm pack`
 * reads a sibling's version from `bun.lock` rather than from that sibling's
 * manifest, so packing straight after stamping pins every sibling at the
 * previous release. Measured, silent, and a broken install for everyone who
 * takes it. This refuses to publish when it sees it, and `test:template` says
 * the same thing from the consumer's side.
 *
 * **Promotion authenticates the way publishing does, by trusted publishing.**
 * `npm dist-tag` performs the OIDC exchange from npm 11.21.0 and 12.2.0, and each
 * package's trusted publisher needs "Allow npm dist-tag" turned on, which is off
 * by default and has no `npm trust` flag. `trust.mjs` prints where to turn it on.
 * `--preflight` proves it for every package before the release spends a number.
 *
 * **CI packs in one job and publishes from another.** `--pack <directory>` leaves
 * the tarballs and a list of them, `packed.json`, and `--from <directory>`
 * publishes exactly those files. The job that packs has installed and built with
 * every dependency, so it holds no publish identity, and the job that holds one
 * installs nothing. Without either, one command does both, for a laptop.
 *
 * Related and worth reading before building around this: npm now has
 * `npm stage publish`, a first-class staged release that may express exactly
 * the publish-then-promote shape this file implements by hand.
 *
 *   node fusion/scripts/publish.mjs --domain helix --tag next
 *   node fusion/scripts/publish.mjs --domain helix --tag next --dry-run
 *   node fusion/scripts/publish.mjs --domain helix --pack /tmp/packed
 *   node fusion/scripts/publish.mjs --domain helix --tag next --from /tmp/packed --version 1.4.0
 *   node fusion/scripts/publish.mjs --domain helix --tag exp-0 --otp 123456
 *   node fusion/scripts/publish.mjs --domain helix --promote latest --version 1.4.0
 *   node fusion/scripts/publish.mjs --domain helix --preflight
 *   node fusion/scripts/publish.mjs --domain helix --bootstrap
 */
import { execFile, execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { argument, flag } from '@fusion.dev/scripts/argv'
import { NOTICES } from '@fusion.dev/scripts/crate-notices'
import { minifyJson } from '@fusion.dev/scripts/minify-json'
import { changedFields, readTarball } from '@fusion.dev/scripts/read-tarball'
import { holdsMapComment, stripMapComment } from '@fusion.dev/scripts/strip-map-comment'
import { DOMAINS, domainOf, manifests, publishes, root } from '@fusion.dev/scripts/workspace'

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const domain = argument('domain')
const tag = argument('tag')
const promote = argument('promote')
const pinned = argument('version')
const dry = flag('dry-run')
const otp = argument('otp')
const preflight = flag('preflight')
const bootstrap = flag('bootstrap')
const packInto = argument('pack')
const from = argument('from')

if (!Object.keys(DOMAINS).includes(domain)) {
  fail(`--domain must be one of ${Object.keys(DOMAINS).join(', ')}, not \`${domain}\`.`)
}
if (
  promote === undefined &&
  tag === undefined &&
  !preflight &&
  !bootstrap &&
  packInto === undefined
) {
  fail('--tag is required when publishing. `latest` is reached by --promote, never directly.')
}
if (packInto !== undefined && (tag !== undefined || from !== undefined)) {
  fail('--pack packs and publishes nothing, so it takes neither --tag nor --from.')
}
if (from !== undefined && pinned === undefined) {
  fail('--from needs --version, so a tarball of another release is refused.')
}
if (tag === 'latest') {
  fail(
    'Refusing to publish straight to `latest`. Publish under `next`, let the template tests run ' +
      'against what was published, then `--promote latest`, which moves the tag rather than ' +
      'building a second artifact nobody tested.',
  )
}

/* The domain's shipping members. A private package versions and is stamped with
   its siblings and still never publishes. */
const packages = [...manifests()].filter(
  ([name, { manifest }]) => domainOf(name) === domain && publishes(manifest),
)
if (packages.length === 0) {
  fail(`No published packages in \`${domain}\`.`)
}

const run = (command, args, cwd) =>
  execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

/** `run`, for the steps that go through the packages a few at a time. */
const runLater = (command, args, cwd) =>
  new Promise((resolve, reject) => {
    /* No stdin, so an npm that stops to ask fails instead of waiting for the job's
       timeout, and room for a publish's file listing, which for `helix` runs to
       1,400 lines: past the default buffer the child is killed after its upload. */
    const options = { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    const child = execFile(command, args, options, (error, stdout, stderr) => {
      if (error) {
        reject(Object.assign(error, { stderr, stdout }))
      } else {
        resolve(stdout)
      }
    })
    child.stdin?.end()
  })

/**
 * Whether this job authenticates by OIDC, where nothing stops to ask a person.
 * Only there do tags move several at a time: a logged-in machine answers a
 * browser challenge for each package, one after another.
 */
const canExchange = Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)

/**
 * `work` for each package, six at a time.
 *
 * Tags, and under OIDC the publishes too. A tag moves in about two seconds, and
 * a publish in about five, so most of the time a release spent on either was
 * waiting for the one before. **Once `work` throws, no further package starts**,
 * and the ones already running finish, so a publish that stops partway stops as
 * soon as it can.
 */
const eachOfThem = async (work, list = packages) => {
  const waiting = [...list]
  let stopped = false
  const worker = async () => {
    while (waiting.length > 0 && !stopped) {
      try {
        await work(waiting.shift())
      } catch (error) {
        stopped = true
        throw error
      }
    }
  }
  const settled = await Promise.allSettled(
    Array.from({ length: Math.min(6, waiting.length) }, worker),
  )
  const failed = settled.find(({ status }) => status === 'rejected')
  if (failed !== undefined) {
    throw failed.reason
  }
}

/**
 * npm, with its own error message kept.
 *
 * `execFileSync` pipes stderr and throws an Error whose message is only
 * `Command failed: npm publish ...`, so an uncaught throw reports that a publish
 * failed and nothing whatsoever about why. "You cannot publish over the
 * previously published versions", "payment required", and "you must be logged
 * in" all arrive looking identical, and the second of those is exactly what a
 * free organization says.
 *
 * Two of these are common enough to be worth naming outright, because the npm
 * text is accurate and still does not say what to do next.
 */
function npm(args, doing) {
  try {
    return run('npm', args, root)
  } catch (first) {
    let error = first
    /* **A passkey is answered in a browser, and a pipe shows no browser.** The
       call above pipes stdio to keep npm's message, so the challenge npm offers
       on `EOTP` had nowhere to appear and a person at the keyboard could not
       satisfy it: measured 13 Sep 2026, the first bootstrap stopped at its first
       package. So it is asked once more on the terminal, which prints the link
       and waits, as `trust.mjs` does. CI never gets here: OIDC is exempt. */
    if (/EOTP|one-time password/i.test(`${first.stderr ?? ''}${first.stdout ?? ''}`)) {
      console.error(`\nnpm wants a one-time password to ${doing}. Answer it here:\n`)
      try {
        execFileSync('npm', args, { cwd: root, stdio: 'inherit' })
        return ''
      } catch (again) {
        error = again
      }
    }
    explain(error, args, doing, error !== first)
    process.exit(1)
  }
}

/** Why npm refused, in its own words and then in ours. */
function explain(error, args, doing, printed = false) {
  const output = `${error.stderr ?? ''}${error.stdout ?? ''}`.trim()
  console.error(`\nnpm could not ${doing}.\n`)
  const empty = printed ? '  (npm printed its reason above)' : '  (npm said nothing)'
  console.error(output === '' ? empty : `  ${output.split('\n').join('\n  ')}`)

  if (/cannot publish over|EPUBLISHCONFLICT|previously published/i.test(output)) {
    console.error(
      '\n  That version is already on the registry, which means a previous run published it ' +
        'and did not finish. The release should have allocated a new number instead: check ' +
        `that the \`${domain}-attempt-v*\` tag was pushed before publishing, because that is ` +
        'what stops a number being handed out twice.',
    )
  }
  /* `EOTP` and the sentence npm prints beside it, and nothing looser. A
     pattern matching `bypass 2fa` catches the deprecation notice npm prints
     on every token-authenticated command, so every failure under a token
     arrives wearing two-factor advice whatever its cause. */
  if (/EOTP|one-time password/i.test(output)) {
    console.error(
      '\n  npm wants a one-time password, which means two-factor is set to "authorization and ' +
        'writes". Two-factor is already on: this is not a prompt to enable it.\n\n' +
        '  Run it from a terminal, where npm prints a link and waits for the passkey. With an ' +
        'authenticator app, pass `--otp 123456`. A token is not a way past it: the packages ' +
        'refuse tokens, and nothing here holds one.\n\n' +
        '  CI meets none of this. Trusted publishing authenticates by OIDC and is exempt, which ' +
        'is the whole reason it is worth having.',
    )
  }
  if (promote !== undefined && /\b40[13]\b|ENEEDAUTH|dist-tag/i.test(output)) {
    const name = args[2].slice(0, args[2].lastIndexOf('@'))
    console.error(`\n  The trusted publisher may not allow moving tags.\n\n${allowDistTag([name])}`)
  }
  if (/payment required|402|paid|private packages/i.test(output)) {
    console.error(
      '\n  Restricted packages need a paid organization. Either upgrade the org, or set ' +
        '`publishConfig.access` to `public` across every published package at once.',
    )
  }
}

/**
 * The domain's packages the registry has never seen.
 *
 * **Trusted publishing cannot publish a package for the first time**, npm
 * attaching a publisher to a package rather than to a scope. A release that
 * reaches a new one has published every package before it, and stops: the
 * domain half out under `next` and a number spent. So it is asked before the
 * number is allocated.
 */
const unpublished = () => {
  const absent = []
  for (const [name] of packages) {
    try {
      run('npm', ['view', name, 'name'], root)
    } catch (error) {
      const said = `${error.stderr ?? ''}${error.stdout ?? ''}`.trim()
      if (!/E404|404 Not Found/.test(said)) {
        fail(`Could not ask the registry about ${name}:\n\n  ${said.split('\n').join('\n  ')}`)
      }
      absent.push(name)
    }
  }
  return absent
}

/** The steps that let a trusted publisher move a package's tags, for a person to follow. */
const allowDistTag = (names) =>
  `  On npmjs.com, open each package's settings and edit the trusted publisher for ` +
  `\`.github/workflows/release.yml\` in the \`production\` environment. Turn on "Allow npm ` +
  `dist-tag" and save.\n\n${names.map((name) => `    https://www.npmjs.com/package/${name}/access`).join('\n')}\n`

/**
 * The domain's packages whose trusted publisher cannot move a tag.
 *
 * **"Allow npm dist-tag" is set per package and is off by default**, and a new
 * package starts without it. A release that reached such a package would publish
 * the domain, prove it, and move `latest` on the packages before that one, with a
 * number spent. So this moves a tag on every package, before the number is
 * allocated, and names every package that refuses.
 *
 * **Only where the job can make the exchange.** On a laptop this would ask for a
 * one-time password per package and prove nothing about the workflow.
 *
 * The tag points at the version `latest` already names, and is removed at once.
 * A package without the permission answers `403`, "This trusted publisher cannot
 * manage dist-tags", measured November 1, 2026, on npm 11.21.1.
 */
const CHECK_TAG = 'promote-check'

/**
 * Takes the tag off again. A tag left behind is untidy and changes nothing a
 * consumer installs, so a removal that keeps failing warns and the release goes on.
 * The add has already proved the permission.
 */
const removeCheckTag = async (name) => {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      await runLater('npm', ['dist-tag', 'rm', name, CHECK_TAG], root)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
    }
  }
  console.error(`::warning::${name} still carries the \`${CHECK_TAG}\` tag. Remove it by hand.`)
}

const cannotPromote = async () => {
  if (!canExchange) {
    return []
  }
  const refused = []
  await eachOfThem(async ([name]) => {
    try {
      const version = (await runLater('npm', ['view', name, 'version'], root)).trim()
      await runLater('npm', ['dist-tag', 'add', `${name}@${version}`, CHECK_TAG], root)
    } catch (error) {
      const said = `${error.stderr ?? ''}${error.stdout ?? ''}`.split('\n')
      console.error(`  ${name}: ${said.find((line) => /npm error 4\d\d/.test(line)) ?? said[0]}`)
      refused.push(name)
      return
    }
    await removeCheckTag(name)
  })
  return refused
}

if (preflight) {
  const absent = unpublished()
  if (absent.length > 0) {
    fail(
      `${domain}: never published, and trusted publishing cannot publish a package the first ` +
        `time:\n\n${absent.map((name) => `  ${name}`).join('\n')}\n\n` +
        '  Once, from a machine that is logged in, publish the placeholder and register the ' +
        `workflows:\n\n    bun run build\n    node fusion/scripts/publish.mjs --domain ${domain} ` +
        '--bootstrap\n    bun run trust --apply\n',
    )
  }
  const refused = await cannotPromote()
  if (refused.length > 0) {
    fail(
      `${domain}: trusted publishing cannot move a tag on ${refused.length} of ${packages.length} ` +
        `packages, so the release would stop after staging.\n\n${allowDistTag(refused)}`,
    )
  }
  console.log(`${domain}: every one of ${packages.length} packages is on the registry`)
  process.exit(0)
}

/**
 * Publishes each package the registry has never seen, once, at `0.0.0-dev`
 * under `exp-0`, so it exists for `bun run trust --apply` to register.
 *
 * The resting version `trust.mjs` describes: a pre-release sorts below every
 * real version and version allocation ignores it, so it spends no number. It
 * is a placeholder and ships as one, a platform package without its binary
 * included, since nothing resolves to `0.0.0-dev` by asking for a range.
 *
 * Written into the manifest for the pack and put back after it, the manifests
 * carrying the last release.
 */
if (bootstrap) {
  const absent = new Set(unpublished())
  const staging = mkdtempSync(join(tmpdir(), `${domain}-bootstrap-`))
  const placeholder = tag ?? 'exp-0'
  for (const [name, { directory, file, manifest }] of packages) {
    if (!absent.has(name)) {
      continue
    }
    const original = readFileSync(file, 'utf8')
    const into = join(staging, name.replace('@', '').replace('/', '-'))
    mkdirSync(into, { recursive: true })
    try {
      writeFileSync(
        file,
        `${JSON.stringify({ ...JSON.parse(original), version: '0.0.0-dev' }, null, 2)}\n`,
      )
      run('bun', ['pm', 'pack', '--destination', into], join(root, directory))
    } finally {
      writeFileSync(file, original)
    }
    const [tarball] = readdirSync(into)
    console.log(`  ${name}@0.0.0-dev under \`${placeholder}\``)
    if (!dry) {
      npm(
        [
          'publish',
          join(into, tarball),
          '--tag',
          placeholder,
          '--access',
          manifest.publishConfig.access,
          ...(otp === undefined ? [] : ['--otp', otp]),
        ],
        `publish the placeholder for ${name}`,
      )
    }
  }
  console.log(
    absent.size === 0
      ? `${domain}: nothing to bootstrap, every package is on the registry`
      : `${domain}: ${absent.size} placeholders ${dry ? 'packed (dry run)' : 'published'}. ` +
          'Now `bun run trust --apply`, which registers the workflows for each.',
  )
  process.exit(0)
}

/* Promotion: no build, no pack, no publish. A pointer moves. */
if (promote !== undefined) {
  if (pinned === undefined) {
    fail('--promote needs --version, so the tag is moved onto a release rather than onto "newest".')
  }
  /* **Trusted publishing moves the tag**, so this finds no credential in CI and
     npm makes the exchange per package. It came back `401` on the dist-tags
     endpoint on August 31, 2026, before npm 11.21.0 and the "Allow npm dist-tag"
     permission. On a machine that is logged in, it uses that session. */
  const failed = []
  await eachOfThem(async ([name]) => {
    const target = `${name}@${pinned}`
    console.log(`  ${target} -> ${promote}`)
    if (dry) {
      return
    }
    const args = ['dist-tag', 'add', target, promote, ...(otp === undefined ? [] : ['--otp', otp])]
    if (!canExchange) {
      npm(args, `move \`${promote}\` onto ${target}`)
      return
    }
    try {
      await runLater('npm', args, root)
    } catch (error) {
      console.error(`\nnpm could not move \`${promote}\` onto ${target}.\n`)
      console.error(
        `  ${`${error.stderr ?? ''}${error.stdout ?? ''}`.trim().split('\n').join('\n  ')}`,
      )
      failed.push(name)
    }
  })
  if (failed.length > 0) {
    fail(
      `${domain} ${pinned}: \`${promote}\` did not move on ${failed.length} of ${packages.length} packages.`,
    )
  }
  console.log(`${domain} ${pinned}: ${packages.length} packages now ${promote}`)
  process.exit(0)
}

/**
 * Removes the source maps from a packed tarball, and their references with them.
 *
 * **Every map we ship is inert, measured rather than assumed.** Packed for real:
 * 1,158 maps across `@fusion.dev/helix-core`, `@fusion.dev/helix-headless` and `@fusion.dev/helix`,
 * **none with `sourcesContent`, and all 1,158 naming a `sources` path that is
 * not in the tarball**. `files` is `custom-elements.json` plus `dist`, so
 * `package/src/` has no entries at all. The trade this was meant to buy, a
 * consumer stepping into `HelixHeadlessButton` and getting our TypeScript, was
 * never on offer: it is cost with nothing bought.
 *
 * **Four peers, unpacked the same day.** MUI, Base UI and Web Awesome ship zero
 * maps and, sampled at 400 code files each, zero `sourceMappingURL` comments:
 * stripped, not merely omitted. React Spectrum is the one that publishes them
 * and does it thoroughly, 47 percent of a 13MB tarball with every source
 * inlined and no declaration maps at all. Nobody ships the state we were in.
 *
 * **Stripping the files alone would be worse than shipping them.** Every emitted
 * file ends in `//# sourceMappingURL=…`, so dropping the maps and leaving the
 * comments points every published file at something that is not there. Zero
 * dangling references is the one thing all six peer packages have in common, so
 * the comment goes with the file.
 *
 * **Here rather than in `tsconfig`**, because the maps work in this repository
 * and only stop working once packed: `dist/tag/root/tag-root.js.map` resolves to
 * `helix/styled/src/tag/root/tag-root.ts`, which is there, and `declarationMap` is
 * what lands go-to-definition on the source for `fusion/site` and every
 * cross-package import. Turning the compiler options off would strip the tarball
 * and take that with it.
 *
 * Payoff, unpacked: 596K off headless, 261K off web, 135K off core and 47K off
 * theme in a consumer's `node_modules`.
 */
const strip = (directory) => {
  const dist = join(root, directory, 'dist')
  const maps = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      if (statSync(path).isDirectory()) {
        walk(path)
      } else if (path.endsWith('.map')) {
        maps.push(path)
      } else if (/\.(js|cjs|mjs|d\.ts|d\.cts|d\.mts)$/.test(path)) {
        const code = readFileSync(path, 'utf8')
        const clean = stripMapComment(code)
        if (clean !== code) {
          writeFileSync(path, clean.endsWith('\n') ? clean : `${clean}\n`)
        }
      }
    }
  }
  try {
    walk(dist)
  } catch {
    return 0
  }
  for (const path of maps) {
    rmSync(path)
  }
  return maps.length
}

/**
 * Packs each JSON file `files` names without its whitespace, and hands back
 * the bytes that saves and what writes the files back as they were.
 *
 * **Every reader parses them, so the whitespace is for a person reading the
 * repository.** `helix api`, `helix component`, `helix diagnostics`, `helix
 * manifest diff`, `helix mcp` and `helix scan` read them with a JSON parser,
 * the diagnostics fetch `lint.json` from a CDN and parse the response, and
 * editor tooling reads a custom elements manifest the same way. No reader
 * compares their bytes or reports a line in them.
 *
 * **The manifests are what this is for.** `api.json`, `examples.json` and
 * `lint.json` are written compact already. Measured October 10, 2026, on
 * 0.205.2: `@fusion.dev/helix`'s manifest goes from 13,524,637 bytes to
 * 9,226,244, headless's from 11,238,177 to 7,811,736 and core's from 1,439,085
 * to 939,801. That is 8.2 MB off what an install of `@fusion.dev/helix`
 * unpacks, and 0.8 MB off the three tarballs.
 *
 * **Written back after the pack**, as `--bootstrap` does with the version.
 * `helix manifest build` writes the pretty form on purpose, for `manifest
 * diff` and for a person reading what a layer produced, and a check that
 * compares a generated file with its generator reads the working tree. Only a
 * file that parses is touched, so the result parses to the same value.
 */
const squeeze = (directory, manifest) => {
  const kept = []
  let saved = 0
  for (const entry of manifest.files ?? []) {
    const path = join(root, directory, entry)
    if (!entry.endsWith('.json') || !existsSync(path)) {
      continue
    }
    const text = readFileSync(path, 'utf8')
    try {
      JSON.parse(text)
    } catch {
      continue
    }
    const small = minifyJson(text)
    if (small === text) {
      continue
    }
    kept.push([path, text])
    saved += Buffer.byteLength(text) - Buffer.byteLength(small)
    writeFileSync(path, small)
  }
  return {
    restore: () => {
      for (const [path, text] of kept) {
        writeFileSync(path, text)
      }
    },
    saved,
  }
}

/** The files in a package's `dist` that hold a source map comment inside their code. */
const mapCommentsIn = (directory) => {
  const dist = join(root, directory, 'dist')
  return existsSync(dist)
    ? readdirSync(dist, { recursive: true })
        .filter((file) => /\.[cm]?js$/.test(file))
        .filter((file) => holdsMapComment(readFileSync(join(dist, file), 'utf8')))
    : []
}

/**
 * Refuses a package whose `files` names something absent, before any of the
 * domain is published.
 *
 * **npm packs what is there and says nothing about what is not**, so a missing
 * entry publishes a package without it. For most packages the build is what
 * makes the file and the build has run. For a platform package it is the
 * release placing a binary built on another runner, and one that did not
 * arrive published an empty package that installs cleanly and runs nothing.
 *
 * **A binary is also held to what it has to be to run**: executable, since an
 * artifact download drops the mode, and reporting this release's version where
 * this machine can run it.
 *
 * **The version is asked from inside the package, which is where the answer
 * is.** The binary reads it at run time from the `package.json` beside it, so
 * one build serves every release and this is the step that proves the pair
 * agree: it runs the file that is about to be packed, from the directory it is
 * about to be packed from, which is exactly the arrangement a consumer
 * installs. A binary compiled before that change, or one built from another
 * tree, answers with something else and is refused here.
 *
 * **And its licenses are beside it**, in the file `crate-licenses.mjs` wrote
 * where the binary was built.
 *
 * **Every built file is also held to what a CDN can bundle**: a source map
 * comment inside its code is cut there, and the file no longer parses.
 */
const incomplete = (directory, manifest) => {
  const problems = []
  for (const entry of manifest.files ?? []) {
    if (!entry.includes('*') && !existsSync(join(root, directory, entry))) {
      problems.push(`\`files\` names \`${entry}\` and there is none`)
    }
  }
  for (const file of mapCommentsIn(directory)) {
    problems.push(
      `\`dist/${file}\` holds a source map comment inside its code, which jsDelivr cuts to the ` +
        "end of its line. Join its name as the code runs: `['source', 'MappingURL'].join('')`",
    )
  }
  const rust = manifest.os !== undefined || manifest.files?.includes('wasm')
  if (!rust || problems.length > 0) {
    return problems
  }
  if (!manifest.files?.includes(NOTICES)) {
    problems.push(
      `\`files\` leaves out \`${NOTICES}\`, the licenses of the crates in what it ships`,
    )
  } else if (
    !readFileSync(join(root, directory, NOTICES), 'utf8').startsWith('Third-party notices for ')
  ) {
    problems.push(`\`${NOTICES}\` is not the list \`crate-licenses.mjs\` writes`)
  }
  if (manifest.os === undefined) {
    return problems
  }
  for (const entry of manifest.files ?? []) {
    if (entry === NOTICES) {
      continue
    }
    const binary = join(root, directory, entry)
    if (!manifest.os.includes('win32') && (statSync(binary).mode & 0o111) === 0) {
      problems.push(`\`${entry}\` is not executable`)
      continue
    }
    if (!manifest.os.includes(process.platform) || !manifest.cpu?.includes(process.arch)) {
      continue
    }
    const said = run(binary, ['--version'], root).trim()
    if (!said.endsWith(` ${manifest.version}`)) {
      problems.push(`\`${entry} --version\` says \`${said}\`, not ${manifest.version}`)
    }
  }
  return problems
}

/** The list `--pack` leaves beside the tarballs, and `--from` reads. */
const PACKED = 'packed.json'

/** The manifest npm will read from a tarball and the tarball to publish, or a refusal of it. */
const contentsOf = (tarball) => {
  try {
    return readTarball(readFileSync(tarball))
  } catch (error) {
    return fail(`${tarball}: ${error.message}.`)
  }
}

/**
 * Refuses a tarball that pins a sibling at another version: the stale-lockfile
 * fault, caught before it reaches the registry rather than after, because a
 * published version cannot be taken back.
 */
const refuseStaleSiblings = (name, packed, version) => {
  for (const [dependency, range] of Object.entries({
    ...packed.dependencies,
    ...packed.optionalDependencies,
  })) {
    if (domainOf(dependency) === domain && range !== version) {
      fail(
        `${name}@${version} would ship a dependency on \`${dependency}@${range}\`. Run ` +
          '`bun install` after stamping the version: `bun pm pack` reads the sibling version ' +
          'from `bun.lock`, not from the manifest.',
      )
    }
  }
}

/** Packs every package of the domain under `staging`, and returns each name with its tarball. */
const pack = (staging) => {
  const refusals = packages.flatMap(([, { directory, manifest }]) =>
    incomplete(directory, manifest).map((problem) => `  ${directory}: ${problem}`),
  )
  if (refusals.length > 0) {
    fail(
      `Refusing to publish ${domain}, since npm would pack what is there:\n\n${refusals.join('\n')}`,
    )
  }

  const version = packages[0][1].manifest.version
  const tarballs = []
  for (const [name, { directory, manifest }] of packages) {
    if (manifest.version !== version) {
      fail(
        `${directory}: \`${name}\` is ${manifest.version} while the domain is ${version}. Lockstep ` +
          'is one version per domain, and half a release is worse than none.',
      )
    }

    const into = join(staging, name.replace('@', '').replace('/', '-'))
    mkdirSync(into, { recursive: true })
    /* **Stripped before the pack, never by reopening the tarball.** Unpacking,
       deleting the maps and re-tarring breaks the archive: BSD tar writes an
       entry for `package/` and the registry answers `415 invalid path: package/`,
       and it writes AppleDouble `._name` companions for files carrying macOS
       xattrs. Stripping `dist` first means bun packs a tree that is already
       correct and nothing touches the archive afterwards, which is what makes the
       file's own promise true: what is packed is what is published. */
    const dropped = strip(directory)
    const squeezed = squeeze(directory, manifest)
    try {
      run('bun', ['pm', 'pack', '--destination', into], join(root, directory))
    } finally {
      squeezed.restore()
    }
    const [file] = readdirSync(into)
    if (file === undefined) {
      fail(`${directory}: packed nothing.`)
    }
    const tarball = join(into, file)
    refuseStaleSiblings(name, contentsOf(tarball).manifest, version)

    console.log(
      `  ${name}@${version} (${file}, ${dropped} source maps stripped, ` +
        `${squeezed.saved.toLocaleString('en-US')} bytes of JSON whitespace removed)`,
    )
    tarballs.push([name, tarball])
  }
  return { tarballs, version }
}

/**
 * What `--pack` left in `directory`, held to this release: the domain's packages
 * and no others, each with this checkout's manifest at `--version`. The manifests
 * here carry the last release's number, so the version comes from the command.
 *
 * Returns tarballs of its own, written from what was checked.
 */
const unpackedFrom = (directory) => {
  const listed = JSON.parse(readFileSync(join(directory, PACKED), 'utf8'))
  const names = packages.map(([name]) => name).sort()
  if (JSON.stringify(Object.keys(listed).sort()) !== JSON.stringify(names)) {
    fail(
      `${directory} holds ${Object.keys(listed).length} packages, and they are not the ` +
        `${names.length} that ${domain} publishes.`,
    )
  }
  const versions = new Map([...manifests()].map(([name, { manifest }]) => [name, manifest.version]))
  const checked = mkdtempSync(join(tmpdir(), `${domain}-checked-`))
  const tarballs = packages.map(([name, { manifest }]) => {
    const file = resolve(directory, name.replace('@', '').replace('/', '-'), basename(listed[name]))
    const { manifest: packed, tarball } = contentsOf(file)
    refuseStaleSiblings(name, packed, pinned)
    const changed = changedFields(packed, manifest, pinned, (dependency) =>
      domainOf(dependency) === domain ? pinned : versions.get(dependency),
    )
    if (changed.length > 0) {
      fail(
        `${file} is not ${name}@${pinned} as this checkout has it. Its \`package.json\` differs ` +
          `in: ${changed.join(', ')}.`,
      )
    }
    const into = join(checked, `${name.replace('@', '').replace('/', '-')}.tgz`)
    writeFileSync(into, tarball)
    return [name, into]
  })
  return { tarballs, version: pinned }
}

if (packInto !== undefined) {
  const directory = resolve(packInto)
  mkdirSync(directory, { recursive: true })
  const { tarballs, version } = pack(directory)
  const listed = Object.fromEntries(tarballs.map(([name, tarball]) => [name, basename(tarball)]))
  writeFileSync(join(directory, PACKED), `${JSON.stringify(listed, null, 2)}\n`)
  console.log(`${domain} ${version}: ${tarballs.length} packages packed in ${directory}`)
  process.exit(0)
}

/* **Every package is packed and checked before the first one publishes.** A
   refusal then stops the release with nothing on the registry, where it used to
   stop after the packages ahead of it in the list had gone. */
const { tarballs, version } =
  from === undefined
    ? pack(mkdtempSync(join(tmpdir(), `${domain}-publish-`)))
    : unpackedFrom(resolve(from))
const accessOf = new Map(
  packages.map(([name, { manifest }]) => [name, manifest.publishConfig.access]),
)
/* `--ignore-scripts`: the tarball is finished, so nothing of its own runs beside
   the publish identity. */
const ready = tarballs.map(([name, tarball]) => [
  name,
  [
    'publish',
    tarball,
    '--ignore-scripts',
    '--registry',
    'https://registry.npmjs.org/',
    '--tag',
    tag,
    '--access',
    accessOf.get(name),
    ...(otp === undefined ? [] : ['--otp', otp]),
  ],
])

/* **Under OIDC, six at a time.** Each publish is about five seconds of upload and
   exchange, and in a row they took two minutes of a Helix release. It also starts
   the registry's own clock sooner: a version is listed minutes after it is
   accepted (two to eleven, measured December 17, 2026), and the proof waits for
   the last of them. Order buys no safety. A publish that stops partway has spent
   the number either way, since the attempt tag was pushed first, and `next` is
   all it touched. On a laptop npm may stop to ask for a one-time password, which
   only one package at a time can answer, so there it stays in a row. */
const published = []
if (dry) {
  published.push(...ready.map(([name]) => name))
} else if (canExchange) {
  const refused = []
  await eachOfThem(async ([name, args]) => {
    try {
      await runLater('npm', args, root)
      published.push(name)
    } catch (error) {
      refused.push([name, args, error])
      throw error
    }
  }, ready).catch(() => {})
  if (refused.length > 0) {
    for (const [name, args, error] of refused) {
      explain(error, args, `publish ${name}@${version}`)
    }
    console.error(
      `\nPublished under \`${tag}\` before stopping (${published.length}): ` +
        `${published.join(', ') || 'none'}`,
    )
    process.exit(1)
  }
} else {
  for (const [name, args] of ready) {
    npm(args, `publish ${name}@${version}`)
    published.push(name)
  }
}

console.log(
  `${domain} ${version}: ${published.length} packages published under \`${tag}\`` +
    `${dry ? ' (dry run, nothing left this machine)' : ''}`,
)
