export function Example() {
  return (
    <helix-table label="Checks">
      <helix-table-column>Check</helix-table-column>
      <helix-table-column>Result</helix-table-column>
      <helix-table-row>
        <helix-table-cell header>Tests</helix-table-cell>
        <helix-table-cell>
          <helix-icon
            label="Passed"
            name="check-circle"
          ></helix-icon>
        </helix-table-cell>
      </helix-table-row>
      <helix-table-row>
        <helix-table-cell header>Spelling</helix-table-cell>
        <helix-table-cell>
          <helix-icon
            label="Needs attention"
            name="warning"
          ></helix-icon>
        </helix-table-cell>
      </helix-table-row>
    </helix-table>
  )
}
