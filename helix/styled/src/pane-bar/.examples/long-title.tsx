import './long-title.css'

export function Example() {
  return (
    <div className="pane">
      <helix-pane-bar>
        <span title="Notes from the planning meeting about the move to the new ledger">
          Notes from the planning meeting about the move to the new ledger
        </span>
        <helix-icon-button
          emphasis="ghost"
          label="Share"
          slot="end"
        >
          <helix-icon name="share-network"></helix-icon>
        </helix-icon-button>
        <helix-icon-button
          emphasis="ghost"
          label="More"
          slot="end"
        >
          <helix-icon name="dots-three"></helix-icon>
        </helix-icon-button>
      </helix-pane-bar>
    </div>
  )
}
