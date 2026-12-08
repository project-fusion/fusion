# helix/plugin

Helix's plugin for coding agents: the `helix` skill, which plans, writes,
reviews, and verifies pages built with Helix, and the Helix MCP server.

```sh
claude plugin marketplace add project-fusion/fusion
claude plugin install helix@fusion
```

| Here | What it is |
|---|---|
| `.claude-plugin/plugin.json` | Claude Code's manifest. A release stamps its `version` with Helix's |
| `.cursor-plugin/plugin.json` | Cursor's manifest |
| `.mcp.json` | Claude Code's MCP file: `npx @fusion.dev/helix-cli mcp`, the command line the project installs |
| `mcp.json` | The portable MCP file, which every other one runs the same server as |
| `plugin.json` | The portable manifest, which every other one agrees with |
| `skills/helix/` | The skill: `SKILL.md`, `guide.md`, `visual.md`, and `scripts/verify.mjs` |

`skills/helix/` is written by `fusion/scripts/build-plugin.mjs` from the skill
`@fusion.dev/helix` ships, whose source is `helix/docs/skill/` and the guide
page `helix/docs/content/using-helix-with-an-agent.mdx`. `check:gen:eval` holds
the copy to the package's, and the manifests to each other.

The marketplaces that list it are `.claude-plugin/marketplace.json` and
`.cursor-plugin/marketplace.json` at the repository root.
