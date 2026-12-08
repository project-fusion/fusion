import type { HelixCemOptions } from '@fusion.dev/helix-cem'

const config: HelixCemOptions = {
  frameworkTypes: true,
  packageName: '@fusion.dev/helix',
  skill: {
    folder: '../docs/skill',
    pages: { 'references/guide.md': '../docs/content/using-helix-with-an-agent.mdx' },
  },
  tier: 'styled',
}

export default config
