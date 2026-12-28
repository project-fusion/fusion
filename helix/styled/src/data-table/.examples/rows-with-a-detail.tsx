const ORDERS = [
  { customer: 'Ada Park', id: '1042', items: ['Desk lamp', 'Bulb, pack of 4'], total: 86 },
  { customer: 'Noor Haddad', id: '1041', items: ['Standing desk'], total: 540 },
  { customer: 'Luis Ortega', id: '1040', items: [], total: 0 },
  { customer: 'Mei Tanaka', id: '1039', items: ['Chair', 'Foot rest', 'Mat'], total: 312 },
]

const money = new Intl.NumberFormat('en-US', { currency: 'USD', style: 'currency' })

export function Example() {
  return (
    /* `rowDetail` returns what a row opens to, or nothing for a row with no
       more to show, which draws no button. */
    <helix-data-table
      default-expanded="1042"
      label="Orders"
      row-key="id"
      rowDetail={(row) => (row.items as string[]).join(', ')}
      rows={ORDERS}
    >
      <helix-table-column
        field="customer"
        sortable
      >
        Customer
      </helix-table-column>
      <helix-table-column
        field="id"
        sortable
      >
        Order
      </helix-table-column>
      <helix-table-column
        cell={(row) => money.format(row.total as number)}
        field="total"
        sortable
        text-align="end"
      >
        Total
      </helix-table-column>
    </helix-data-table>
  )
}
