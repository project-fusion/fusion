import './sheet.css'

export function Example() {
  return (
    <>
      <helix-headless-button
        command="--show"
        commandfor="sheet"
      >
        Open filters
      </helix-headless-button>

      <helix-headless-drawer
        id="sheet"
        label="Filters"
        placement="bottom"
        snap-points="0.5 1"
      >
        <span slot="header">Filters</span>
        <div className="stack">
          <p>Show projects by owner, status, and the date they last changed.</p>
          <helix-headless-button
            command="--close"
            commandfor="sheet"
          >
            Apply
          </helix-headless-button>
        </div>
      </helix-headless-drawer>
    </>
  )
}
