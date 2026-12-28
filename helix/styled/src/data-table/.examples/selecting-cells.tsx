const SIGNUPS = [
  { feb: 212, jan: 184, mar: 240, plan: 'Free' },
  { feb: 61, jan: 48, mar: 73, plan: 'Team' },
  { feb: 18, jan: 15, mar: 22, plan: 'Business' },
  { feb: 4, jan: 2, mar: 5, plan: 'Enterprise' },
]

export function Example() {
  return (
    <helix-data-table
      label="Signups"
      row-key="plan"
      rows={SIGNUPS}
      selectable-cells
    >
      <helix-table-column field="plan">Plan</helix-table-column>
      <helix-table-column
        field="jan"
        text-align="end"
      >
        January
      </helix-table-column>
      <helix-table-column
        field="feb"
        text-align="end"
      >
        February
      </helix-table-column>
      <helix-table-column
        field="mar"
        text-align="end"
      >
        March
      </helix-table-column>
    </helix-data-table>
  )
}
