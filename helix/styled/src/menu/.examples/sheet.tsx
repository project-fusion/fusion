export function Example() {
  return (
    <helix-menu
      label="Document"
      presentation="sheet"
    >
      <helix-button slot="trigger">Document</helix-button>

      <helix-menu-section label="Share">
        <helix-menu-item value="copy-link">Copy link</helix-menu-item>
        <helix-menu-item value="email">Email</helix-menu-item>
      </helix-menu-section>

      <helix-divider></helix-divider>

      <helix-menu-item value="rename">Rename</helix-menu-item>
      <helix-menu-item value="duplicate">Duplicate</helix-menu-item>
      <helix-menu-item value="move">
        Move to
        <helix-menu-item
          slot="submenu"
          value="inbox"
        >
          Inbox
        </helix-menu-item>
        <helix-menu-item
          slot="submenu"
          value="archive"
        >
          Archive
        </helix-menu-item>
      </helix-menu-item>
      <helix-menu-item
        tone="danger"
        value="delete"
      >
        Delete
      </helix-menu-item>
    </helix-menu>
  )
}
