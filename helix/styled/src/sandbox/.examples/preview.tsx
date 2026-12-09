import type { SandboxToken } from '@fusion.dev/helix'

// A small highlighter for HTML: tags, attribute names and quoted values.
// One built on Lezer, Prism or Shiki returns runs of the same shape.
const PIECES = /(<\/?[\w-]+|[\w-]+(?==)|"[^"]*"|\/?>)/

const kindOf = (text: string): string | undefined => {
  if (text.startsWith('<')) {
    return 'tag'
  }
  if (text.startsWith('"')) {
    return 'string'
  }
  return text.endsWith('>') ? undefined : 'name'
}

// `split` puts each captured piece at an odd index, between the plain text.
const tokenize = (source: string): SandboxToken[] =>
  source
    .split(PIECES)
    .map((text, at) => ({ kind: at % 2 ? kindOf(text) : undefined, text }))
    .filter((run) => run.text)

export function Example() {
  return (
    <helix-sandbox>
      <helix-sandbox-toolbar slot="toolbar">
        <helix-tag>index.html</helix-tag>
        <helix-button
          emphasis="ghost"
          slot="end"
        >
          Reset code
        </helix-button>
      </helix-sandbox-toolbar>

      <helix-sandbox-source
        name="html"
        slot="source"
        tokenize={tokenize}
        value="&lt;helix-button emphasis=&quot;solid&quot; tone=&quot;primary&quot;&gt;Save&lt;/helix-button&gt;"
      ></helix-sandbox-source>

      {/* The preview here is a plain element. `Sandbox.Preview` renders an
          iframe, which needs a document to load. */}
      <div slot="preview">
        <helix-button
          emphasis="solid"
          tone="primary"
        >
          Save
        </helix-button>
      </div>

      <helix-sandbox-status-bar slot="status">
        <helix-text scale="caption">HTML</helix-text>
      </helix-sandbox-status-bar>
    </helix-sandbox>
  )
}
