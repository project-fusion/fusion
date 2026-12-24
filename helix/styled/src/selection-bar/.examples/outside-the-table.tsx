const rows = [
  { amount: '$12,400.00', customer: 'Acme Corporation', id: 'INV-2041' },
  { amount: '$8,250.00', customer: 'Acme Logistics', id: 'INV-2047' },
  { amount: '$6,980.00', customer: 'Acme Robotics', id: 'INV-2052' },
]

export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <helix-data-table
        default-selected="INV-2047"
        id="invoices"
        label="Invoices"
        row-key="id"
        rows={rows}
        selectable
      >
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
      <helix-selection-bar for="invoices">
        <helix-button>Archive</helix-button>
        <helix-button>Export</helix-button>
      </helix-selection-bar>
    </helix-flex>
  )
}
