const rows = [
  { amount: '$12,400.00', customer: 'Acme Corporation', id: 'INV-2041' },
  { amount: '$8,250.00', customer: 'Acme Logistics', id: 'INV-2047' },
  { amount: '$6,980.00', customer: 'Acme Robotics', id: 'INV-2052' },
]

export function Example() {
  return (
    <helix-data-table
      id="invoices"
      label="Invoices"
      row-key="id"
      rows={rows}
    >
      {/* The popover starts open, so the preview shows it. */}
      <helix-popover
        label="Columns"
        open
        slot="toolbar"
      >
        <helix-button slot="trigger">Columns</helix-button>
        <helix-column-manager for="invoices"></helix-column-manager>
      </helix-popover>
      <helix-table-column
        field="id"
        row-header
      >
        Invoice
      </helix-table-column>
      <helix-table-column field="customer">Customer</helix-table-column>
      <helix-table-column
        field="amount"
        text-align="end"
      >
        Amount
      </helix-table-column>
    </helix-data-table>
  )
}
