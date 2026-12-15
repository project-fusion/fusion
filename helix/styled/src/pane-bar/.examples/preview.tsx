export function Example() {
  return (
    <helix-pane-bar>
      Inbox
      <helix-icon-button
        emphasis="ghost"
        label="Filter"
        slot="end"
      >
        <helix-icon name="sliders-horizontal" />
      </helix-icon-button>
      <helix-icon-button
        emphasis="ghost"
        label="More"
        slot="end"
      >
        <helix-icon name="dots-three" />
      </helix-icon-button>
    </helix-pane-bar>
  )
}
