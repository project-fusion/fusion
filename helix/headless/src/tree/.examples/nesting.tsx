import './nesting.css'

export function Example() {
  return (
    <div className="stack">
      <helix-headless-tree label="Project files">
        <helix-headless-tree-item
          default-open
          value="helix"
        >
          src
          <helix-headless-tree-item
            slot="children"
            value="headless"
          >
            components
          </helix-headless-tree-item>
          <helix-headless-tree-item
            slot="children"
            value="styled"
          >
            styles
          </helix-headless-tree-item>
        </helix-headless-tree-item>
        <helix-headless-tree-item value="readme">README.md</helix-headless-tree-item>
      </helix-headless-tree>

      <helix-headless-tree
        label="Filters"
        nesting="subordinate"
      >
        <helix-headless-tree-item
          default-open
          value="status"
        >
          Status
          <helix-headless-tree-item
            slot="children"
            value="open"
          >
            Open
          </helix-headless-tree-item>
          <helix-headless-tree-item
            slot="children"
            value="merged"
          >
            Merged
          </helix-headless-tree-item>
        </helix-headless-tree-item>
        <helix-headless-tree-item value="mine">Assigned to me</helix-headless-tree-item>
      </helix-headless-tree>

      <helix-headless-tree
        label="Documentation"
        nesting="heading"
      >
        <helix-headless-tree-item
          default-open
          value="install"
        >
          Installation
          <helix-headless-tree-item
            slot="children"
            value="windows"
          >
            Windows
          </helix-headless-tree-item>
          <helix-headless-tree-item
            slot="children"
            value="macos"
          >
            macOS
          </helix-headless-tree-item>
        </helix-headless-tree-item>
        <helix-headless-tree-item
          default-open
          value="reference"
        >
          Reference
          <helix-headless-tree-item
            slot="children"
            value="commands"
          >
            Commands
          </helix-headless-tree-item>
          <helix-headless-tree-item
            slot="children"
            value="configuration"
          >
            Configuration
          </helix-headless-tree-item>
        </helix-headless-tree-item>
      </helix-headless-tree>
    </div>
  )
}
