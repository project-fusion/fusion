const GROUPS = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'sent', label: 'Sent' },
  { key: 'paid', label: 'Paid' },
]

const INVOICES = [
  { amount: 4200, client: 'Northwind', hours: 28, id: 'I-31', status: 'sent' },
  { amount: 1875.5, client: 'Contoso', hours: 12.5, id: 'I-30', status: 'overdue' },
  { amount: 9600, client: 'Fabrikam', hours: 64, id: 'I-29', status: 'paid' },
  { amount: 640, client: 'Tailspin', hours: 4, id: 'I-28', status: 'sent' },
  { amount: 3150, client: 'Litware', hours: 21, id: 'I-27', status: 'paid' },
  { amount: 720.25, client: 'Adatum', hours: 5.25, id: 'I-26', status: 'overdue' },
]

const money = new Intl.NumberFormat('en-US', { currency: 'USD', style: 'currency' })

export function Example() {
  return (
    <helix-data-table
      group-by="status"
      groups={GROUPS}
      label="Invoices"
      row-key="id"
      rows={INVOICES}
    >
      <helix-table-column
        field="client"
        sortable
        width="minmax(8rem, 1fr)"
      >
        Client
      </helix-table-column>
      <helix-table-column
        field="hours"
        min-table-width="28rem"
        sortable
        summary="sum"
        text-align="end"
      >
        Hours
      </helix-table-column>
      <helix-table-column
        cell={(row) => money.format(row.amount as number)}
        field="amount"
        sortable
        summary={({ sum }) => money.format(sum ?? 0)}
        text-align="end"
      >
        Amount
      </helix-table-column>
    </helix-data-table>
  )
}
