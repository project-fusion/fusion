import type { HelixViewChangeEvent } from '@fusion.dev/helix'
import { useState } from 'react'
import './server-mode.css'

/* Stands in for your server, which filters every invoice and answers with the
   first page. */
const invoices = [
  { customer: 'Acme Corporation', id: 'INV-2041', status: 'Overdue' },
  { customer: 'Acme Logistics', id: 'INV-2047', status: 'Paid' },
  { customer: 'Acme Robotics', id: 'INV-2052', status: 'Overdue' },
  { customer: 'Acme Foods', id: 'INV-2063', status: 'Paid' },
  { customer: 'Acme Textiles', id: 'INV-2068', status: 'Overdue' },
  { customer: 'Acme Marine', id: 'INV-2071', status: 'Paid' },
]
const totals: Record<string, number> = { Overdue: 12, Paid: 116 }
const page = (status = '') => ({
  rows: invoices.filter((one) => !status || one.status === status).slice(0, 3),
  total: totals[status] ?? 128,
})

const statusView = (value: string) =>
  JSON.stringify({ filters: [{ field: 'status', operator: 'any', values: [value] }] })

export function Example() {
  const [shown, setShown] = useState(() => page())

  return (
    <>
      <helix-quick-filters
        for="invoices"
        label="Invoice views"
      >
        <helix-quick-filter
          count={128}
          view={JSON.stringify({ filters: [] })}
        >
          All
        </helix-quick-filter>
        <helix-quick-filter
          count={12}
          view={statusView('Overdue')}
        >
          Overdue
        </helix-quick-filter>
        <helix-quick-filter
          count={116}
          view={statusView('Paid')}
        >
          Paid
        </helix-quick-filter>
      </helix-quick-filters>
      <helix-data-table
        id="invoices"
        label="Invoices"
        mode="server"
        onhelix-view-change={(event: HelixViewChangeEvent) =>
          setShown(page(event.detail.view.filters[0]?.values?.[0]))
        }
        row-key="id"
        rows={shown.rows}
        total={shown.total}
      >
        <helix-table-column
          field="id"
          row-header
        >
          Invoice
        </helix-table-column>
        <helix-table-column field="customer">Customer</helix-table-column>
        <helix-table-column
          field="status"
          type="enum"
        >
          Status
        </helix-table-column>
      </helix-data-table>
    </>
  )
}
