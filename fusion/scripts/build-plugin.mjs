#!/usr/bin/env node
/**
 * Writes the Claude Code plugin's skill from the one `@fusion.dev/helix`
 * ships, every file of its folder, so the two say the same thing.
 *
 * **Committed, unlike the package's copy**, because a plugin is installed from
 * this repository as it stands and nothing builds it on the way. So it is
 * written here and held by `--check`, the way every committed generated file
 * is.
 *
 * **Without a version.** The package's copy names the release it shipped in,
 * and the plugin's follows the repository: it says where the copy matching a
 * project's own install is, and a release changes it only when the guide
 * changes.
 *
 * **And holds the plugin's files to each other.** Each harness reads one
 * manifest and one MCP file of its own: the portable `plugin.json` and
 * `mcp.json`, Claude Code's `.claude-plugin/plugin.json` and `.mcp.json`, and
 * Cursor's `.cursor-plugin/plugin.json`. They describe one plugin, so `--check`
 * fails where any of them disagrees with the portable pair.
 *
 * **The whole folder, and nothing left over.** The skill is `SKILL.md` with its
 * references and scripts, and a file the package no longer ships is a stale
 * file in the plugin, so `--check` fails on one as it does on a changed one.
 *
 *   bun fusion/scripts/build-plugin.mjs          # write it
 *   bun fusion/scripts/build-plugin.mjs --check  # fail where it is stale
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { root } from '@fusion.dev/scripts/workspace'

const source = join(root, 'helix/styled/skills/helix')
const target = join(root, 'helix/plugin/skills/helix')

if (!existsSync(join(source, 'SKILL.md'))) {
  console.error(
    'build-plugin: no packaged skill. Run `turbo run analyze --filter=@fusion.dev/helix` first.',
  )
  process.exit(1)
}

/** Every file under a folder, by its path inside it, with what it holds. */
const filesOf = (folder) =>
  existsSync(folder)
    ? new Map(
        readdirSync(folder, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => {
            const path = join(entry.parentPath, entry.name)
            return [relative(folder, path), readFileSync(path, 'utf8')]
          }),
      )
    : new Map()

const packaged = filesOf(source)
const card = packaged.get('SKILL.md')
const rewritten = card
  .replace(/^metadata:\n {2}version: "[^"]*"\n/m, '')
  .replace(
    /^This skill is for @fusion\.dev\/helix [^,]+, the version installed beside it\.$/m,
    'This skill follows the latest release of Helix. A project that installed Helix has the copy for its own version at `node_modules/@fusion.dev/helix/skills/helix/`, and where the two differ, that copy is right.',
  )
if (rewritten === card) {
  console.error(
    'build-plugin: the packaged skill no longer has the lines this rewrites. Update this script.',
  )
  process.exit(1)
}
const written = new Map([...packaged, ['SKILL.md', rewritten]])

/** What every manifest says the same way, and what every MCP file runs. */
const read = (path) => JSON.parse(readFileSync(join(root, 'helix/plugin', path), 'utf8'))
const shared = ({ $schema, ...rest }) => JSON.stringify(rest)
const servers = (file) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(file.mcpServers).map(([name, { args, command }]) => [name, { args, command }]),
    ),
  )
const disagreeing = [
  ...['.claude-plugin/plugin.json', '.cursor-plugin/plugin.json']
    .filter((path) => shared(read(path)) !== shared(read('plugin.json')))
    .map((path) => `helix/plugin/${path} says something helix/plugin/plugin.json does not`),
  ...(servers(read('.mcp.json')) === servers(read('mcp.json'))
    ? []
    : ['helix/plugin/.mcp.json runs a server helix/plugin/mcp.json does not']),
]

if (process.argv.includes('--check')) {
  if (disagreeing.length > 0) {
    console.error(`build-plugin: ${disagreeing.join('; ')}.`)
    process.exit(1)
  }
  const committed = filesOf(target)
  const stale = [...new Set([...committed.keys(), ...written.keys()])]
    .filter((file) => committed.get(file) !== written.get(file))
    .sort()
  if (stale.length > 0) {
    console.error(
      `build-plugin: helix/plugin/skills/helix is stale in ${stale.join(', ')}. Run \`bun fusion/scripts/build-plugin.mjs\`.`,
    )
    process.exit(1)
  }
} else {
  rmSync(target, { force: true, recursive: true })
  for (const [file, text] of written) {
    mkdirSync(dirname(join(target, file)), { recursive: true })
    writeFileSync(join(target, file), text)
  }
}
