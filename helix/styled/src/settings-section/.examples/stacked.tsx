export function Example() {
  return (
    <helix-settings-section
      description="Everyone who can open the workspace."
      heading="Members"
      stacked
    >
      <helix-table label="Members">
        <helix-table-column>Name</helix-table-column>
        <helix-table-column>Role</helix-table-column>
        <helix-table-column>Last active</helix-table-column>

        <helix-table-row>
          <helix-table-cell header>Ada</helix-table-cell>
          <helix-table-cell>Owner</helix-table-cell>
          <helix-table-cell>Today</helix-table-cell>
        </helix-table-row>
        <helix-table-row>
          <helix-table-cell header>Grace</helix-table-cell>
          <helix-table-cell>Editor</helix-table-cell>
          <helix-table-cell>Yesterday</helix-table-cell>
        </helix-table-row>
        <helix-table-row>
          <helix-table-cell header>Linus</helix-table-cell>
          <helix-table-cell>Viewer</helix-table-cell>
          <helix-table-cell>May 4</helix-table-cell>
        </helix-table-row>
      </helix-table>
    </helix-settings-section>
  )
}
