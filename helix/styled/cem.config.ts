import type { HelixCemOptions } from '@fusion.dev/helix-cem'

const config: HelixCemOptions = {
  frameworkTypes: true,
  native: '../neutral',
  packageName: '@fusion.dev/helix',
  skill: {
    folder: '../docs/skill',
    pages: { 'guide.md': '../docs/content/using-helix-with-an-agent.mdx' },
  },
  tier: 'styled',
}

export default config
