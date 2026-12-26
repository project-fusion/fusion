import './one-line.css'

export function Example() {
  return (
    <helix-toolbar
      className="narrow"
      label="Text formatting"
      scrollable
    >
      <helix-icon-button label="Bold">
        <helix-icon name="text-b"></helix-icon>
      </helix-icon-button>
      <helix-icon-button label="Italic">
        <helix-icon name="text-italic"></helix-icon>
      </helix-icon-button>
      <helix-icon-button label="Link">
        <helix-icon name="link"></helix-icon>
      </helix-icon-button>
      <helix-icon-button label="Copy">
        <helix-icon name="copy"></helix-icon>
      </helix-icon-button>
      <helix-icon-button label="Search">
        <helix-icon name="magnifying-glass"></helix-icon>
      </helix-icon-button>
      <helix-icon-button label="Settings">
        <helix-icon name="gear"></helix-icon>
      </helix-icon-button>
    </helix-toolbar>
  )
}
